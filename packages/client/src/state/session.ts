/**
 * GameSession: the bridge between a match transport, the 3D stage and the HUD.
 *
 * Updates are processed strictly in order. Each update is handed to the stage, which returns a
 * timeline of cues (sounds, call stamps); the HUD's view — and with it any decision prompt —
 * switches over once the tiles have landed, so a "Pon?" prompt never appears before the discard.
 */
import { batch, computed, effect, signal } from '@preact/signals';
import {
  getVariant,
  kindOf,
  type Action,
  type GameEvent,
  type PlayerView,
  type Seat,
  type TileId,
  type WinRecord,
} from '@mahjong/engine';
import type { DeadlineInfo, GameUpdate } from '@mahjong/protocol';
import type { MatchTransport } from '../net/transport.ts';
import type { TutorialMatch } from '../tutorial/runner.ts';
import { advise, type Advice } from '../tutorial/coach.ts';
import type { Stage } from '../scene/stage.ts';
import { sound } from '../audio/sfx.ts';
import { settings } from './settings.ts';
import { autoMove, NO_AUTOS, type Autos } from './auto.ts';
import { callWord } from './words.ts';
import { kindNotation, tileWords as wordsFor } from '../tiles/names.ts';

export interface SeatDisplay {
  name: string;
  avatar: string;
  kind: 'human' | 'bot' | 'open';
  persona?: string;
  connected: boolean;
  you?: boolean;
}

export interface Stamp {
  id: number;
  seat: Seat;
  glyph: string;
  label: string;
  tone: 'call' | 'win' | 'riichi' | 'flower';
  /** What a win came to, e.g. "Mangan", and how big that is. */
  detail?: string;
  grade?: number;
}

/** A line of news about the table, shown for a few seconds: who won, who paid whom, what you were passed. */
export interface Notice {
  id: number;
  /** May hold [notation] for tiles. */
  text: string;
  tone: 'info' | 'gain' | 'loss';
}

export interface Hover {
  tile: TileId;
  x: number;
  y: number;
  /** One of your own tiles (in hand) rather than a face on the table. */
  own: boolean;
}

let stampId = 1;

/** How long the table is left to a finished hand before the sheet covers it (ms), by grade of win. */
const WIN_HOLD = [1500, 1800, 2200, 2700] as const;
const DRAW_HOLD = 900;
/** A beat before the table makes a move for you, so you see the tile it is about (ms). */
const AUTO_BEAT = 420;

export class GameSession {
  readonly transport: MatchTransport;
  readonly seats = signal<SeatDisplay[]>([]);
  /** View shown by the HUD (lags the stage by the animation time). */
  readonly view = signal<PlayerView | null>(null);
  readonly decisionId = signal<string | null>(null);
  readonly deadline = signal<DeadlineInfo | null>(null);
  readonly hover = signal<Hover | null>(null);
  /** Tiles raised: exchange selection, or the first click with confirm-discard on. */
  readonly selected = signal<ReadonlySet<TileId>>(new Set());
  /** Pending riichi declaration: the next discard click declares. */
  readonly riichiMode = signal(false);
  /** Moves the table makes for you. The first two last for the match, auto-discard for one hand. */
  readonly autos = signal<Autos>(NO_AUTOS);
  readonly stamps = signal<Stamp[]>([]);
  readonly announcement = signal('');
  readonly notices = signal<Notice[]>([]);
  /** Wins of the current hand (bloody battle shows them as they happen). */
  readonly handWins = signal<WinRecord[]>([]);
  /** Result overlay visible. */
  readonly showResult = signal(false);
  readonly connection = signal<'ok' | 'reconnecting' | 'lost'>('ok');
  readonly options = computed(() => (this.decisionId.value ? (this.view.value?.options ?? null) : null));

  private stage: Stage | null = null;
  private queue: GameUpdate[] = [];
  private busyUntil = 0;
  private updateNumber = 0;
  /** Counts hands begun (and snapshots), so a late timer can tell its hand is over. */
  private handSerial = 0;
  private displayedUpdate = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private unsub: (() => void) | null = null;
  private latest: GameUpdate | null = null;
  private closed = false;
  /** The last decision answered automatically: if the host refuses it, the player decides. */
  private autoTried: string | null = null;

  constructor(transport: MatchTransport, seats: SeatDisplay[]) {
    this.transport = transport;
    this.seats.value = seats;
    this.unsub = transport.subscribe((u) => this.receive(u));
    // a lesson step, or the coach's suggestion, changes what the table points at
    const t = this.tutorial;
    this.unguide = effect(() => {
      void t?.guide.value;
      void this.advice.value;
      this.syncInteraction();
    });
  }

  /** The practice coach's suggestion for the pending decision (coach on, outside lessons). */
  readonly advice = computed<Advice | null>(() => {
    if (!settings.value.coach || this.transport.kind === 'tutorial') return null;
    const v = this.view.value;
    if (!v || !this.options.value) return null;
    return advise(v, (seat) => seatName(this, seat));
  });

  /** The lesson being played, if this is one. */
  get tutorial(): TutorialMatch | null {
    return this.transport.kind === 'tutorial' ? (this.transport as TutorialMatch) : null;
  }

  private unguide: (() => void) | null = null;

  attach(stage: Stage): void {
    this.stage = stage;
    // catch up instantly with the newest state
    if (this.latest) {
      this.queue = [];
      this.apply({ ...this.latest, snapshot: true, events: [] });
    }
  }

  detach(): void {
    this.stage = null;
  }

  close(): void {
    this.closed = true;
    this.unguide?.();
    if (this.timer) clearTimeout(this.timer);
    this.unsub?.();
    this.transport.close();
  }

  // ───────────────────────────── update pipeline ─────────────────────────────

  private receive(u: GameUpdate): void {
    if (this.closed) return;
    this.latest = u;
    if (u.snapshot) this.queue = [];
    this.queue.push(u);
    this.pump();
  }

  private pump(): void {
    if (this.timer || !this.queue.length) return;
    const wait = this.busyUntil - performance.now();
    if (wait > 0 && this.queue.length < 4) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.pump();
      }, wait);
      return;
    }
    const u = this.queue.shift()!;
    // fall behind (e.g. tab was hidden): skip animation
    this.apply(this.queue.length >= 4 ? { ...u, snapshot: true } : u);
    this.pump();
  }

  private apply(u: GameUpdate): void {
    const snapshot = !!u.snapshot;
    if (u.events.some((e) => e.type === 'handStart') || snapshot) {
      this.handWins.value = snapshot ? (u.view.phase === 'handEnd' ? (u.view.lastResult?.wins ?? []) : []) : [];
      this.showResult.value = false;
      this.selected.value = new Set();
      this.notices.value = [];
      this.handSerial++;
      if (!snapshot && this.autos.value.discard) this.autos.value = { ...this.autos.value, discard: false };
    }
    let duration = 0;
    if (this.stage) {
      const r = this.stage.update(u.view, snapshot ? [] : u.events, snapshot);
      duration = r.duration;
      if (!snapshot) for (const c of r.cues) this.cue(c.event, c.at, u.view);
    }
    // HUD follows once the important motion has landed (prompts wait for the tiles)
    const hudDelay = snapshot ? 0 : Math.min(duration, 1100);
    const update = ++this.updateNumber;
    const commit = () => {
      // The next lesson prompt can arrive before a delayed animation callback.
      // Never let that older callback erase a decision already on screen.
      if (this.closed || update <= this.displayedUpdate) return;
      this.displayedUpdate = update;
      // a call passed on for you never shows its buttons
      const waved = u.decisionId !== null && this.autoTried !== u.decisionId && this.autoFor(u.view)?.type === 'pass';
      batch(() => {
        this.view.value = u.view;
        this.decisionId.value = waved ? null : u.decisionId;
        this.deadline.value = u.deadline;
        if (!u.decisionId) this.riichiMode.value = false;
        if (u.view.phase === 'gameEnd' || (u.view.phase === 'handEnd' && snapshot)) this.showResult.value = true;
        if (u.view.options?.kind !== 'exchange' && !settings.value.confirmDiscard) this.selected.value = new Set();
      });
      this.syncInteraction();
      // the result sheet waits for the seal stamp and the revealed hands to be seen
      const lessonWin = this.tutorial?.complete.value && this.tutorial.win && u.view.players[this.tutorial.win.seat]?.won;
      if ((u.view.phase === 'handEnd' || lessonWin) && !this.showResult.value) {
        const hand = this.handSerial;
        const grade = Math.max(-1, ...(u.view.lastResult?.wins ?? (lessonWin && this.tutorial?.win ? [this.tutorial.win] : [])).map((w) => w.evaluation.grade));
        const last = u.view.lastResult?.kind;
        const hold = lessonWin || last === 'win' ? WIN_HOLD[Math.max(0, grade) as 0 | 1 | 2 | 3] : DRAW_HOLD;
        setTimeout(() => {
          // with quick play the next hand may already have begun
          if (this.handSerial !== hand) return;
          if (this.view.value?.phase === 'handEnd' || lessonWin) this.showResult.value = true;
        }, hold / Math.min(1.6, Math.max(1, settings.value.speed)));
      }
      if (waved) {
        this.autoTried = u.decisionId;
        setTimeout(() => {
          if (!this.closed) this.transport.submit(u.decisionId!, { type: 'pass' });
        });
        return;
      }
      if (this.playAuto()) return;
      if (u.decisionId && u.view.options?.kind === 'turn' && !snapshot) sound.play('turn');
      if (u.decisionId && (globalThis as { __autoplay?: boolean }).__autoplay) this.autoplay(u);
    };
    if (hudDelay > 0) setTimeout(commit, hudDelay);
    else commit();
    this.busyUntil = performance.now() + (snapshot ? 0 : Math.min(duration, 1400));
  }

  private cue(e: GameEvent, at: number, view: PlayerView): void {
    const variant = view.variant;
    const me = view.seat;
    const later = (fn: () => void) => (at > 0 ? setTimeout(fn, at) : fn());
    switch (e.type) {
      case 'handStart':
        sound.play('shuffle', at);
        sound.play('dice', at + 120 / settings.value.speed);
        later(() => this.say(`${view.handLabel}. ${seatName(this, e.dealer)} deals.`));
        break;
      case 'exchangeDone': {
        if (me === null) break;
        const got = e.received[me] ?? [];
        const to = ((me + e.direction) % 4) as Seat;
        const from = ((me - e.direction + 4) % 4) as Seat;
        if (got.length) {
          const tiles = got.map((t) => kindNotation(kindOf(t))).join(' ');
          const text = to === from
            ? `You swapped three tiles with ${seatName(this, to)} and received ${tiles}.`
            : `Your three tiles went to ${seatName(this, to)}. ${seatName(this, from)} passed you ${tiles}.`;
          later(() => this.notify(text, 'info', 7000));
        }
        break;
      }
      case 'payment': {
        if (e.reason !== 'kan' || !e.transfers.length) break;
        const to = e.transfers[0]!.to;
        if (to === 'pot') break;
        const kong = callWord(variant, 'kan').toLowerCase();
        const payers = e.transfers.filter((t) => t.from !== 'pot');
        const total = payers.reduce((a, t) => a + t.amount, 0);
        const mine = payers.find((t) => t.from === me);
        const each = payers.length > 1 ? `${payers[0]!.amount} from each player still in` : `${total} from ${payers[0] && payers[0].from !== 'pot' ? seatName(this, payers[0].from) : 'the pot'}`;
        later(() => {
          if (to === me) this.notify(`Your ${kong} pays at once: you collect ${each}.`, 'gain');
          else if (mine) this.notify(`${seatName(this, to)}’s ${kong} pays at once: you pay ${mine.amount}.`, 'loss');
          else this.notify(`${seatName(this, to)}’s ${kong} pays at once: ${each}.`, 'info');
        });
        break;
      }
      case 'draw':
        sound.play('draw', at, { pan: this.pan(e.seat, me), soft: e.seat !== me });
        break;
      case 'discard':
        sound.play('discard', at, { pan: this.pan(e.seat, me), soft: e.seat !== me });
        if (e.riichi) {
          sound.play('riichi', at);
          later(() => this.stamp(e.seat, '立直', callWord(variant, 'riichi'), 'riichi'));
        }
        later(() => this.say(`${seatName(this, e.seat)} discards ${tileWords(e.tile, this.view.value)}${e.riichi ? ' and declares riichi' : ''}.`));
        break;
      case 'call': {
        const kind = e.meld.type === 'chi' ? 'chi' : e.meld.type === 'pon' ? 'pon' : 'kan';
        sound.play('call', at);
        later(() => {
          this.stamp(e.seat, kind === 'chi' ? '吃' : kind === 'pon' ? '碰' : '槓', callWord(variant, kind), 'call');
          this.say(`${seatName(this, e.seat)} calls ${callWord(variant, kind)}.`);
        });
        break;
      }
      case 'kan':
        sound.play('call', at);
        later(() => this.stamp(e.seat, '槓', callWord(variant, 'kan'), 'call'));
        break;
      case 'flower':
        sound.play('clack', at);
        later(() => this.stamp(e.seat, '花', variant === 'riichi' ? 'Flower' : 'Flower', 'flower'));
        break;
      case 'win': {
        const w = e.win;
        sound.play('slam', at + 430 / settings.value.speed, { pan: this.pan(w.seat, me) });
        if (w.seat === me) sound.play('win', at + 200, { grade: w.evaluation.grade });
        else sound.play('lose', at + 200, { grade: w.evaluation.grade });
        later(() => {
          const word = w.tsumo ? callWord(variant, 'tsumo') : callWord(variant, 'ron');
          const glyph = variant === 'riichi' ? (w.tsumo ? '自摸' : '和') : w.tsumo ? '自摸' : '胡';
          this.stamp(w.seat, glyph, word, 'win', { detail: w.evaluation.title, grade: w.evaluation.grade });
          this.handWins.value = [...this.handWins.value, w];
          this.say(`${seatName(this, w.seat)} wins${w.from !== null ? ` on ${seatName(this, w.from)}'s discard` : ' by self-draw'}: ${w.evaluation.title}.`);
          this.notify(...this.winNotice(w, me, view.phase !== 'handEnd' && view.phase !== 'gameEnd'));
        });
        break;
      }
      case 'handEnd':
        if (e.result.revealed.length) sound.play('reveal', at + 160);
        later(() => {
          if (e.result.kind !== 'win') sound.play('end');
        });
        break;
      case 'gameEnd':
        sound.play('end', at + 400);
        break;
      default:
        break;
    }
  }

  /** Where a seat's sounds come from, left to right. */
  private pan(seat: Seat, me: Seat | null): number {
    return [0, 0.45, 0, -0.45][(seat - (me ?? 0) + 4) % 4]!;
  }

  private stamp(seat: Seat, glyph: string, label: string, tone: Stamp['tone'], win?: Pick<Stamp, 'detail' | 'grade'>): void {
    const s: Stamp = { id: stampId++, seat, glyph, label, tone, ...win };
    this.stamps.value = [...this.stamps.value, s];
    setTimeout(() => (this.stamps.value = this.stamps.value.filter((x) => x.id !== s.id)), tone === 'win' ? 2200 : 1500);
  }

  private say(text: string): void {
    this.announcement.value = text;
  }

  /** Show a line of news for a few seconds. */
  private notify(text: string, tone: Notice['tone'], ms = 5200): void {
    const n: Notice = { id: stampId++, text, tone };
    this.notices.value = [...this.notices.value.slice(-2), n];
    setTimeout(() => (this.notices.value = this.notices.value.filter((x) => x.id !== n.id)), ms);
  }

  /** Who won, off whom, and what it meant for the viewer's own points. */
  private winNotice(w: WinRecord, me: Seat | null, handGoesOn: boolean): [string, Notice['tone'], number] {
    const mine = w.seat === me;
    const how =
      w.from === null
        ? 'by self-draw'
        : w.from === me
          ? 'on your discard'
          : `on ${seatName(this, w.from)}’s discard`;
    const paid = w.transfers.filter((t) => t.from === me).reduce((a, t) => a + t.amount, 0);
    const got = w.transfers.filter((t) => t.to === me).reduce((a, t) => a + t.amount, 0);
    const n = (x: number) => x.toLocaleString('en-US');
    let text = mine ? `You win ${how}: ${w.evaluation.title}.` : `${seatName(this, w.seat)} wins ${how}: ${w.evaluation.title}.`;
    if (mine && got > 0) text += ` You collect ${n(got)}.`;
    else if (!mine && paid > 0) text += ` You pay ${n(paid)}.`;
    else if (!mine && me !== null) text += ' It costs you nothing.';
    if (handGoesOn) text += mine ? ' The others play on.' : ' The hand plays on.';
    return [text, mine ? 'gain' : paid > 0 ? 'loss' : 'info', handGoesOn ? 6500 : 4000];
  }

  /** Debug / away mode: let the house AI decide for this seat. */
  private autoplay(u: GameUpdate): void {
    const id = u.decisionId;
    setTimeout(() => {
      if (this.decisionId.value !== id || !u.view.options) return;
      if (u.view.options.kind === 'continue' && (globalThis as { __autoplayHold?: boolean }).__autoplayHold) return;
      void import('@mahjong/ai').then(({ decide, persona }) => {
        if (this.decisionId.value !== id) return;
        this.act(decide(u.view, persona('owl'), Math.random));
      });
    }, 350);
  }

  // ───────────────────────────── automatic moves ─────────────────────────────

  setAuto(key: keyof Autos, on: boolean): void {
    this.autos.value = { ...this.autos.value, [key]: on };
    sound.play('select');
    // it may settle the decision already on screen
    if (on) this.playAuto();
  }

  private autoFor(view: PlayerView): Action | null {
    return this.tutorial ? null : autoMove(view, this.autos.value);
  }

  /** Make the pending move if a switch or the rules leave nothing to decide. */
  private playAuto(): boolean {
    const id = this.decisionId.value;
    const view = this.view.value;
    if (!id || !view || this.autoTried === id || !this.autoFor(view)) return false;
    setTimeout(() => {
      // the player may have acted, or turned the switch off, in the meantime
      if (this.closed || this.decisionId.value !== id || this.autoTried === id) return;
      const move = this.autoFor(view);
      if (!move) return;
      this.autoTried = id;
      this.act(move);
    }, AUTO_BEAT / Math.max(1, settings.value.speed));
    return true;
  }

  // ───────────────────────────── actions ─────────────────────────────

  act(action: Action): void {
    const id = this.decisionId.value;
    if (!id) return;
    this.decisionId.value = null;
    this.riichiMode.value = false;
    this.selected.value = new Set();
    this.hover.value = null;
    this.syncInteraction();
    this.transport.submit(id, action);
  }

  /** A click on one of the viewer's tiles. */
  clickTile(tile: TileId): void {
    const o = this.options.value;
    if (!o) return;
    if (o.kind === 'exchange') {
      const only = this.tutorial?.guide.value.exchange;
      if (only && !only.includes(tile)) {
        sound.play('deny');
        return;
      }
      const sel = new Set(this.selected.value);
      if (sel.has(tile)) sel.delete(tile);
      else {
        // all three must share a suit: start over when switching suits
        const suit = Math.floor(kindOf(tile) / 9);
        for (const t of sel) if (Math.floor(kindOf(t) / 9) !== suit) sel.delete(t);
        if (sel.size >= 3) sel.delete(sel.values().next().value!);
        sel.add(tile);
      }
      sound.play('select');
      this.selected.value = sel;
      this.syncInteraction();
      return;
    }
    if (o.kind !== 'turn') return;
    const riichi = this.riichiMode.value;
    const allowed = riichi ? o.riichi : o.discard;
    if (!allowed.includes(tile)) {
      sound.play('deny');
      return;
    }
    if (settings.value.confirmDiscard && !this.selected.value.has(tile)) {
      this.selected.value = new Set([tile]);
      sound.play('select');
      this.syncInteraction();
      return;
    }
    this.act({ type: 'discard', tile, ...(riichi ? { riichi: true } : {}) });
  }

  setRiichiMode(on: boolean): void {
    this.riichiMode.value = on;
    this.selected.value = new Set();
    this.syncInteraction();
  }

  setHover(h: Hover | null): void {
    this.hover.value = h;
    this.syncInteraction();
  }

  /** Recompute what the stage highlights. */
  syncInteraction(): void {
    const stage = this.stage;
    const view = this.view.value;
    if (!stage || !view) return;
    const o = this.options.value;
    let clickable = new Set<number>();
    let dimmed = new Set<number>();
    const mine = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])];
    if (o?.kind === 'turn') {
      const allowed = new Set(this.riichiMode.value ? o.riichi : o.discard);
      clickable = allowed;
      dimmed = new Set(mine.filter((t) => !allowed.has(t)));
    } else if (o?.kind === 'exchange') {
      const only = this.tutorial?.guide.value.exchange;
      clickable = new Set(mine.filter((t) => t < 108 && (!only || only.includes(t))));
      if (only) dimmed = new Set(mine.filter((t) => !only.includes(t)));
    }
    const h = this.hover.value;
    const emphasis = new Set<number>();
    if (view.phase === 'claim' && view.claimTile !== null && o?.kind === 'claim') emphasis.add(view.claimTile);
    for (const t of this.tutorial?.guide.value.pulse ?? []) emphasis.add(t);
    if (view.phase === 'handEnd') for (const w of view.lastResult?.wins ?? []) emphasis.add(w.tile);
    const tip = this.advice.value;
    if (tip?.tile !== undefined && o?.kind === 'turn') emphasis.add(tip.tile);
    stage.setInteraction({
      clickable,
      dimmed,
      selected: this.selected.value,
      highlightKinds: h && settings.value.hints ? new Set([kindOf(h.tile)]) : new Set(),
      emphasis,
    });
  }
}

export function seatName(s: GameSession, seat: Seat): string {
  const d = s.seats.value[seat];
  if (!d) return `Seat ${seat + 1}`;
  return d.you ? 'You' : d.name;
}

/** A tile in words, with red fives named under rules that use them. */
export function tileWords(id: TileId, view?: PlayerView | null): string {
  const red = view ? getVariant(view.variant).coreRules(view.config.opts).redFives : false;
  return wordsFor(id, red);
}

export function variantOf(view: PlayerView) {
  return getVariant(view.variant);
}
