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
  isSeasonKind,
  isJoker,
  kindOf,
  type Action,
  type GameEvent,
  type PlayerView,
  type Seat,
  type TileId,
  type WinRecord,
} from '@mahjong/engine';
import type { GameUpdate } from '@mahjong/protocol';
import { realScheduler, type Scheduler } from '@mahjong/host';
import type { MatchTransport } from '../net/transport.ts';
import type { TutorialMatch } from '../tutorial/runner.ts';
import { advise, type Advice } from '../tutorial/coach.ts';
import { undealt } from '../scene/bare.ts';
import type { Stage } from '../scene/stage.ts';
import { sound } from '../audio/sfx.ts';
import { settings } from './settings.ts';
import { autoMove, NO_AUTOS, type Autos } from './auto.ts';
import { stakesOf } from './match.ts';
import { change, pointValueOf, sum } from './money.ts';
import { declaration } from './hints.ts';
import { both, listed, pack, para, t, tr } from '../i18n/index.ts';
import { nameOfSeat } from './people.ts';
import { callGlyph, callWord } from './words.ts';
import { kindNotation, tileInfo, tileWords as wordsFor } from '../tiles/names.ts';

export interface SeatDisplay {
  name: string;
  avatar: string;
  kind: 'human' | 'bot' | 'open';
  persona?: string;
  /** How hard a house player plays, by its id. */
  level?: string;
  connected: boolean;
  /** Round trip to the table in ms, for people once it is known. */
  rtt?: number;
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
  /** What it paid, where the table plays for money. */
  sum?: string;
  grade?: number;
}

export interface Countdown {
  base: number;
  bank: number;
  began: number;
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
type SessionStage = Pick<Stage, 'update' | 'setInteraction'>;
const asSnapshot = (u: GameUpdate): GameUpdate => ({ ...u, events: [], snapshot: true });
const startsHand = (u: GameUpdate) => u.events.some(e => e.type === 'handStart');

export class GameSession {
  readonly transport: MatchTransport;
  readonly seats = signal<SeatDisplay[]>([]);
  /** View shown by the HUD (lags the stage by the animation time). */
  readonly view = signal<PlayerView | null>(null);
  /** The tiles are still coming round. */
  readonly dealing = signal(false);
  readonly decisionId = signal<string | null>(null);
  /** Time for the pending decision, and when it began by this page's clock. */
  readonly deadline = signal<Countdown | null>(null);
  readonly hover = signal<Hover | null>(null);
  /** Tiles raised: exchange selection, or the first click with confirm-discard on. */
  readonly selected = signal<ReadonlySet<TileId>>(new Set());
  /** Pending declaration (riichi, or laying the hand open): the next discard click makes it. */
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

  private stage: SessionStage | null = null;
  private queue: GameUpdate[] = [];
  private animating = false;
  private timers = new Set<unknown>();
  private resultPending = false;
  private unsub: (() => void) | null = null;
  private latest: GameUpdate | null = null;
  /** When the latest decision began. The clock runs while tiles still fly, and the player should see that. */
  private began = 0;
  private closed = false;
  /** The last decision answered automatically: if the host refuses it, the player decides. */
  private autoTried: string | null = null;

  constructor(transport: MatchTransport, seats: SeatDisplay[], private clock: Scheduler = realScheduler) {
    this.transport = transport;
    this.seats.value = seats;
    this.unsub = transport.subscribe((u) => this.receive(u));
    // a lesson step, or the coach's suggestion, changes what the table points at
    const lesson = this.tutorial;
    this.unguide = effect(() => {
      if (settings.value.reducedMotion && (this.animating || this.resultPending) && this.latest) this.receive(asSnapshot(this.latest));
      void lesson?.guide.value;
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

  attach(stage: SessionStage): void {
    this.stage = stage;
    // Local games and lessons can deliver the deal before the first canvas mounts.
    if (this.latest) this.receive(startsHand(this.latest) ? this.latest : asSnapshot(this.latest));
  }

  detach(): void {
    this.stage = null;
    this.queue = [];
    this.cancelTimeline();
    this.decisionId.value = null;
    this.deadline.value = null;
    this.hover.value = null;
    if (this.latest) this.latest = asSnapshot(this.latest);
  }

  close(): void {
    this.closed = true;
    this.unguide?.();
    this.detach();
    this.unsub?.();
    this.transport.close();
  }

  // ───────────────────────────── update pipeline ─────────────────────────────

  /** Cues, prompts and automatic actions all belong to the same cancellable timeline. */
  private schedule(fn: () => void, ms = 0): void {
    const handle = this.clock.setTimeout(() => {
      if (this.timers.delete(handle) && !this.closed) fn();
    }, Math.ceil(ms));
    this.timers.add(handle);
  }

  private cancelTimeline(): void {
    for (const handle of this.timers) this.clock.clearTimeout(handle);
    this.timers.clear();
    this.animating = false;
    this.resultPending = false;
  }

  private receive(u: GameUpdate): void {
    if (this.closed) return;
    // A reconnect snapshot can restart the sequence. Lessons can redisplay the same step.
    if (!u.snapshot && this.latest && u.seq < this.latest.seq) return;
    // Several seats acknowledging the same phase need only one redraw. Keep
    // the preceding deal, win or exchange and its animation intact.
    if (!u.events.length && this.queue.at(-1)?.events.length === 0) this.queue.pop();
    // A snapshot or a backlog after a sleeping tab must supersede even the
    // update currently animating. Jump to the newest view in one step.
    if (this.queue.length >= 3) u = asSnapshot(u);
    if (u.deadline) {
      const began = this.clock.now() - u.deadline.used;
      this.began = u.decisionId === this.latest?.decisionId ? Math.min(this.began, began) : began;
    }
    this.latest = u;
    if (!this.stage) return;
    if (u.snapshot) {
      this.queue = [];
      this.cancelTimeline();
    }
    if (this.decisionId.value && this.decisionId.value !== u.decisionId) {
      batch(() => {
        this.decisionId.value = null;
        this.deadline.value = null;
        this.riichiMode.value = false;
        this.selected.value = new Set();
      });
    }
    this.queue.push(u);
    this.pump();
  }

  private pump(): void {
    if (!this.stage || this.animating || !this.queue.length) return;
    const u = this.queue.shift()!;
    const snapshot = !!u.snapshot;
    if (startsHand(u) || snapshot) {
      if (!snapshot) this.cancelTimeline();
      batch(() => {
        this.handWins.value = snapshot ? (u.view.lastResult?.wins ?? []) : [];
        this.showResult.value = false;
        this.selected.value = new Set();
        this.riichiMode.value = false;
        this.decisionId.value = null;
        this.deadline.value = null;
        this.hover.value = null;
        this.notices.value = [];
        this.stamps.value = [];
        this.announcement.value = '';
        // everybody is at the table while the tiles come round
        this.dealing.value = !snapshot;
        if (!snapshot) this.view.value = undealt(u.view);
        if (this.autos.value.discard && (!snapshot || u.view.handsPlayed !== this.view.value?.handsPlayed)) {
          this.autos.value = { ...this.autos.value, discard: false };
        }
      });
    }
    const { duration, cues } = this.stage.update(u.view, snapshot ? [] : u.events, snapshot);
    const instant = snapshot || settings.value.reducedMotion;
    if (!snapshot) for (const c of cues) {
      const fire = () => this.cue(c.event, u.view);
      if (!instant && c.at > 0) this.schedule(fire, c.at);
      else fire();
    }
    if (!instant && duration > 0) {
      this.animating = true;
      this.schedule(() => {
        this.animating = false;
        this.commit(u);
        this.pump();
      }, duration);
    } else {
      this.commit(u);
      this.pump();
    }
  }

  private commit(u: GameUpdate): void {
    const snapshot = !!u.snapshot;
    // A timer or lesson may have advanced the decision while the tile was flying.
    const id = this.latest === u ? u.decisionId : null;
    // a call passed on for you never shows its buttons
    const waved = id !== null && this.autoTried !== id && this.autoFor(u.view)?.type === 'pass';
    batch(() => {
      this.view.value = u.view;
      this.dealing.value = false;
      this.decisionId.value = waved ? null : id;
      this.deadline.value = id && u.deadline ? { base: u.deadline.base, bank: u.deadline.bank, began: this.began } : null;
      if (!id) this.riichiMode.value = false;
      if (u.view.phase === 'gameEnd' || (u.view.phase === 'handEnd' && snapshot)) this.showResult.value = true;
      if (u.view.options?.kind !== 'exchange' && !settings.value.confirmDiscard) this.selected.value = new Set();
    });
    this.syncInteraction();
    // the result sheet waits for the seal stamp and the revealed hands to be seen
    const lessonWin = this.tutorial?.complete.value && this.tutorial.win && u.view.players[this.tutorial.win.seat]?.won;
    if ((u.view.phase === 'handEnd' || lessonWin) && !this.showResult.value && !this.resultPending) {
      const grade = Math.max(-1, ...(u.view.lastResult?.wins ?? (lessonWin && this.tutorial?.win ? [this.tutorial.win] : [])).map((w) => w.evaluation.grade));
      const last = u.view.lastResult?.kind;
      const hold = lessonWin || last === 'win' ? WIN_HOLD[Math.max(0, grade) as 0 | 1 | 2 | 3] : DRAW_HOLD;
      if (snapshot || settings.value.reducedMotion) this.showResult.value = true;
      else {
        this.resultPending = true;
        this.schedule(() => {
          this.resultPending = false;
          if (this.view.value?.phase === 'handEnd' || lessonWin) this.showResult.value = true;
        }, hold / Math.min(1.6, Math.max(1, settings.value.speed)));
      }
    }
    if (!id) return;
    if (waved) {
      this.schedule(() => {
        if (this.latest !== u) return;
        this.autoTried = id;
        this.transport.submit(id, { type: 'pass' });
      });
      return;
    }
    if (this.playAuto()) return;
    if (u.view.options?.kind === 'turn' && !snapshot) sound.play('turn');
    if ((globalThis as { __autoplay?: boolean }).__autoplay) this.autoplay(u);
  }

  private cue(e: GameEvent, view: PlayerView): void {
    const variant = view.variant;
    const me = view.seat;
    switch (e.type) {
      case 'handStart':
        sound.play('shuffle');
        this.schedule(() => sound.play('dice'), 120 / settings.value.speed);
        this.say(e.dealer === me ? t('{hand}. You deal.', { hand: tr(view.handLabel) }) : t('{hand}. {name} deals.', { hand: tr(view.handLabel), name: seatName(this, e.dealer) }));
        break;
      case 'exchangeDone': {
        if (me === null) break;
        const got = e.received[me] ?? [];
        const to = ((me + e.direction) % 4) as Seat;
        const from = ((me - e.direction + 4) % 4) as Seat;
        if (got.length) {
          const tiles = got.map((x) => kindNotation(kindOf(x))).join(pack() ? '' : ' ');
          if (getVariant(variant).card) {
            this.say(t('You received {tiles}.', { tiles: listed(got.map(x => tileWords(x, view))) }));
            break;
          }
          const text = to === from
            ? t('You swapped three tiles with {name} and received {tiles}.', { name: seatName(this, to), tiles })
            : t('Your three tiles went to {to}. {from} passed you {tiles}.', { to: seatName(this, to), from: seatName(this, from), tiles });
          this.notify(text, 'info', 7000);
        }
        break;
      }
      case 'payment': {
        if (e.reason !== 'kan' || !e.transfers.length) break;
        const to = e.transfers[0]!.to;
        if (to === 'pot') break;
        const kong = callWord(variant, 'kan').toLowerCase();
        const payers = e.transfers.flatMap((x) => (x.from === 'pot' ? [] : [{ from: x.from, amount: x.amount }]));
        const first = payers[0];
        if (!first) break;
        const mine = payers.find((x) => x.from === me);
        const name = seatName(this, to), payer = seatName(this, first.from);
        const even = payers.every((x) => x.amount === first.amount);
        const all = { kong, sum: sum(view, payers.reduce((a, x) => a + x.amount, 0)) }, each = { kong, sum: sum(view, first.amount) };
        if (to === me) {
          this.notify(payers.length === 1 ? t('Your {kong} pays at once: you collect {sum} from {payer}.', { ...all, payer })
            : even ? t('Your {kong} pays at once: you collect {sum} from each player still in.', each)
            : t('Your {kong} pays at once: you collect {sum} in all.', all), 'gain');
          if (pointValueOf(view)) sound.play('cash', 250);
        }
        else if (mine) this.notify(t('{name}’s {kong} pays at once: you pay {sum}.', { name, kong, sum: sum(view, mine.amount) }), 'loss');
        else this.notify(payers.length === 1 ? t('{name}’s {kong} pays at once: {sum} from {payer}.', { ...all, name, payer })
          : even ? t('{name}’s {kong} pays at once: {sum} from each player still in.', { ...each, name })
          : t('{name}’s {kong} pays at once: {sum} in all.', { ...all, name }), 'info');
        break;
      }
      case 'draw':
        sound.play('draw', 0, { pan: this.pan(e.seat, me), soft: e.seat !== me });
        break;
      case 'discard': {
        sound.play('discard', 0, { pan: this.pan(e.seat, me), soft: e.seat !== me });
        if (e.riichi) {
          sound.play('riichi');
          this.stamp(e.seat, callGlyph(variant, 'riichi'), callWord(variant, 'riichi'), 'riichi');
        }
        const shown = e.reveal && view.players[e.seat]!.reveal;
        if (shown) {
          sound.play('riichi');
          sound.play('reveal', 260);
          this.stamp(e.seat, callGlyph(variant, 'reveal'), callWord(variant, 'reveal'), 'riichi');
          if (e.seat !== me) this.notify(t('{name} revealed a ready hand, waiting on {tiles}.', { name: seatName(this, e.seat), tiles: shown.waits.map(kindNotation).join(pack() ? '' : ' ') }), 'info');
        }
        const tile = tileWords(e.tile, view), name = seatName(this, e.seat), mine = e.seat === me;
        const waits = shown ? both(shown.waits.map((k) => tileInfo(k).name)) : '';
        this.say(shown ? (mine ? t('You discard {tile} and reveal your ready hand, waiting on {waits}.', { tile, waits }) : t('{name} discards {tile} and reveals a ready hand, waiting on {waits}.', { name, tile, waits }))
          : e.riichi ? (mine ? t('You discard {tile} and declare riichi.', { tile }) : t('{name} discards {tile} and declares riichi.', { name, tile }))
          : mine ? t('You discard {tile}.', { tile }) : t('{name} discards {tile}.', { name, tile }));
        break;
      }
      case 'call': {
        if (e.meld.type === 'expose') {
          sound.play('select');
          this.stamp(e.seat, String(e.meld.tiles.length), t('Expose'), 'call');
          this.say(t('{name} exposed a group of {count}.', { name: seatName(this, e.seat), count: e.meld.tiles.length }));
          break;
        }
        const kind = e.meld.type === 'chi' ? 'chi' : e.meld.type === 'pon' ? 'pon' : 'kan';
        sound.play('call');
        const call = callWord(variant, kind);
        this.stamp(e.seat, callGlyph(variant, kind), call, 'call');
        this.say(e.seat === me ? t('You call {call}.', { call }) : t('{name} calls {call}.', { name: seatName(this, e.seat), call }));
        break;
      }
      case 'redeem':
        sound.play('select');
        this.stamp(e.seat, t('J##stamp'), t('Joker exchange'), 'call');
        this.say(t('{name} exchanged {tile} for a joker.', { name: seatName(this, e.seat), tile: tileWords(e.tile, view) }));
        break;
      case 'kita':
        sound.play('select');
        if (getVariant(variant).coreRules(view.config.opts).soloKongs) {
          const tile = tileWords(e.tile, view), kong = callWord(variant, 'kan').toLowerCase();
          this.stamp(e.seat, callGlyph(variant, 'kan'), callWord(variant, 'kan'), 'call');
          this.say(e.seat === me ? t('You lay {tile} down as a {kong}.', { tile, kong }) : t('{name} lays {tile} down as a {kong}.', { name: seatName(this, e.seat), tile, kong }));
          break;
        }
        this.stamp(e.seat, '北', t('Kita'), 'flower');
        this.say(t('{name} set North aside for a replacement tile.', { name: seatName(this, e.seat) }));
        break;
      case 'kan':
        sound.play('call');
        this.stamp(e.seat, callGlyph(variant, 'kan'), callWord(variant, 'kan'), 'call');
        break;
      case 'flower': {
        const season = isSeasonKind(kindOf(e.tile));
        sound.play('clack');
        this.stamp(e.seat, season ? '季' : '花', season ? t('Season') : t('Flower'), 'flower');
        break;
      }
      case 'win': {
        const w = e.win;
        const money = pointValueOf(view) > 0;
        this.schedule(() => sound.play('slam', 0, { pan: this.pan(w.seat, me) }), 430 / settings.value.speed);
        this.schedule(() => sound.play(w.seat === me ? 'win' : 'lose', 0, { grade: w.evaluation.grade }), 200 / settings.value.speed);
        const word = w.tsumo ? callWord(variant, 'tsumo') : callWord(variant, 'ron');
        const glyph = pack() ? word : w.tsumo ? '自摸' : getVariant(variant).coreRules(view.config.opts).riichi ? '和' : '胡';
        const taken = w.transfers.filter((x) => x.to === w.seat).reduce((a, x) => a + x.amount, 0);
        this.stamp(w.seat, glyph, word, 'win', { detail: tr(w.evaluation.title), grade: w.evaluation.grade, ...(money ? { sum: change(view, taken) } : {}) });
        this.handWins.value = [...this.handWins.value, w];
        const notice = this.winNotice(w, view);
        if (money && notice[1] === 'gain') this.schedule(() => sound.play('cash', 0, { grade: w.evaluation.grade }), 900 / settings.value.speed);
        this.say(notice[0]);
        this.notify(...notice);
        break;
      }
      case 'handEnd':
        if (e.result.revealed.length) this.schedule(() => sound.play('reveal'), 160 / settings.value.speed);
        if (e.result.kind !== 'win') sound.play('end');
        break;
      case 'gameEnd':
        this.schedule(() => sound.play('end'), 400 / settings.value.speed);
        break;
      default:
        break;
    }
  }

  /** Where a seat's sounds come from, left to right. */
  private pan(seat: Seat, me: Seat | null): number {
    if (this.seats.value.length === 3) return [0, 0.45, -0.45][(seat - (me ?? 0) + 3) % 3]!;
    return [0, 0.45, 0, -0.45][(seat - (me ?? 0) + 4) % 4]!;
  }

  private stamp(seat: Seat, glyph: string, label: string, tone: Stamp['tone'], win?: Pick<Stamp, 'detail' | 'sum' | 'grade'>): void {
    const s: Stamp = { id: stampId++, seat, glyph, label, tone, ...win };
    // Replacements and a win can follow a kong before its stamp has faded.
    this.stamps.value = [...this.stamps.value.filter(x => x.seat !== seat), s];
    this.schedule(() => (this.stamps.value = this.stamps.value.filter((x) => x.id !== s.id)), tone === 'win' ? 2200 : 1500);
  }

  private say(text: string): void {
    this.announcement.value = text;
  }

  /** News from around the table: who came, who left, who lost the connection. */
  news(text: string): void {
    this.say(text);
    this.notify(text, 'info');
  }

  /** Show a line of news for a few seconds. */
  private notify(text: string, tone: Notice['tone'], ms = 5200): void {
    const n: Notice = { id: stampId++, text, tone };
    this.notices.value = [...this.notices.value.slice(-2), n];
    this.schedule(() => (this.notices.value = this.notices.value.filter((x) => x.id !== n.id)), ms);
  }

  /** Who won, off whom, and what it meant for the viewer's own points. */
  private winNotice(w: WinRecord, view: PlayerView): [string, Notice['tone'], number] {
    const me = view.seat;
    const handGoesOn = view.phase !== 'handEnd' && view.phase !== 'gameEnd';
    const mine = w.seat === me;
    const title = tr(w.evaluation.title), stakes = stakesOf(view);
    const hand = stakes > 1 ? t('{title}, ×{stakes} stakes', { title, stakes }) : title;
    // In Classical a player can pay the winner and collect score differences from others.
    const paid = w.transfers.filter((x) => x.from === me).reduce((a, x) => a + x.amount, 0);
    const got = w.transfers.filter((x) => x.to === me).reduce((a, x) => a + x.amount, 0);
    const net = got - paid;
    const amount = { sum: sum(view, Math.abs(net)) };
    const text = para(
      this.winLine(w, view, hand),
      got && paid
        ? net > 0 ? t('You gain {sum} overall.', amount) : net < 0 ? t('You lose {sum} overall.', amount)
          : pointValueOf(view) ? t('You break even.') : t('Your points stay the same.')
        : net > 0 ? t('You collect {sum}.', amount) : net < 0 ? t('You pay {sum}.', amount)
        : !mine && me !== null && t('It costs you nothing.'),
      handGoesOn && (mine ? t('The others play on.') : t('The hand plays on.')),
    );
    return [text, net > 0 ? 'gain' : net < 0 ? 'loss' : 'info', handGoesOn ? 6500 : 4000];
  }

  /** "Lady Crane wins on your discard (3 faan)." */
  private winLine(w: WinRecord, view: PlayerView, hand: string): string {
    const name = seatName(this, w.seat), kong = callWord(view.variant, 'kan').toLowerCase();
    if (w.seat === view.seat) {
      if (w.from === null) return t('You win by self-draw ({hand}).', { hand });
      const from = seatName(this, w.from);
      return w.robbedKita ? t('You win on {from}’s North extraction ({hand}).', { from, hand })
        : w.robbedKong ? t('You win by robbing {from}’s {kong} ({hand}).', { from, kong, hand })
        : t('You win on {from}’s discard ({hand}).', { from, hand });
    }
    if (w.from === null) return t('{name} wins by self-draw ({hand}).', { name, hand });
    if (w.from === view.seat) {
      return w.robbedKita ? t('{name} wins on your North extraction ({hand}).', { name, hand })
        : w.robbedKong ? t('{name} wins by robbing your {kong} ({hand}).', { name, kong, hand })
        : t('{name} wins on your discard ({hand}).', { name, hand });
    }
    const from = seatName(this, w.from);
    return w.robbedKita ? t('{name} wins on {from}’s North extraction ({hand}).', { name, from, hand })
      : w.robbedKong ? t('{name} wins by robbing {from}’s {kong} ({hand}).', { name, from, kong, hand })
      : t('{name} wins on {from}’s discard ({hand}).', { name, from, hand });
  }

  /** Debug / away mode: let the house AI decide for this seat. */
  private autoplay(u: GameUpdate): void {
    const id = u.decisionId;
    this.schedule(() => {
      if (this.decisionId.value !== id || !u.view.options) return;
      if (u.view.options.kind === 'continue' && (globalThis as { __autoplayHold?: boolean }).__autoplayHold) return;
      void import('@mahjong/ai').then(({ decide, persona }) => {
        if (this.closed || this.latest !== u || this.decisionId.value !== id) return;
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
    this.schedule(() => {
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
    if (this.closed || !id || this.latest?.decisionId !== id) return;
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
      if ((only && !only.includes(tile)) || isJoker(tile) || o.charleston?.stage === 'offer' || o.charleston?.stage === 'vote') {
        sound.play('deny');
        return;
      }
      const sel = new Set(this.selected.value);
      if (sel.has(tile)) sel.delete(tile);
      else {
        // all three must share a suit: start over when switching suits
        const suit = Math.floor(kindOf(tile) / 9);
        if (!o.charleston) for (const t of sel) if (Math.floor(kindOf(t) / 9) !== suit) sel.delete(t);
        if (sel.size >= o.count) sel.delete(sel.values().next().value!);
        sel.add(tile);
      }
      sound.play('select');
      this.selected.value = sel;
      this.syncInteraction();
      return;
    }
    if (o.kind !== 'turn') return;
    const declaring = this.riichiMode.value ? declaration(o) : null;
    const allowed = declaring?.tiles ?? o.discard;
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
    this.act({ type: 'discard', tile, ...declaring?.how });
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
      const allowed = new Set(this.riichiMode.value ? declaration(o).tiles : o.discard);
      clickable = allowed;
      // a tile with a button of its own is not out of play
      dimmed = new Set(mine.filter((t) => !allowed.has(t) && !o.kita?.includes(t)));
    } else if (o?.kind === 'exchange') {
      const only = this.tutorial?.guide.value.exchange;
      if (o.charleston?.stage !== 'vote' && o.charleston?.stage !== 'offer') {
        clickable = new Set(mine.filter((t) => (o.charleston ? !isJoker(t) : t < 108) && (!only || only.includes(t))));
        dimmed = new Set(mine.filter((t) => !clickable.has(t)));
      }
    }
    const h = this.hover.value;
    const emphasis = new Set<number>();
    if (view.phase === 'claim' && view.claimTile !== null && o?.kind === 'claim') emphasis.add(view.claimTile);
    for (const t of this.tutorial?.guide.value.pulse ?? []) emphasis.add(t);
    if (view.phase === 'handEnd') for (const w of view.lastResult?.wins ?? []) emphasis.add(w.tile);
    const tip = this.advice.value;
    if (tip?.tile !== undefined && o?.kind === 'turn') emphasis.add(tip.tile);
    if (o?.kind === 'exchange') for (const t of tip?.exchange ?? []) emphasis.add(t);
    stage.setInteraction({
      clickable,
      dimmed,
      selected: this.selected.value,
      highlightKinds: h && settings.value.hints ? new Set([kindOf(h.tile)]) : new Set(),
      wild: view.wild?.kind ?? null,
      emphasis,
    });
  }
}

export function seatName(s: GameSession, seat: Seat): string {
  return nameOfSeat(s.seats.value[seat], seat);
}

/** A tile in words, with red fives named under rules that use them. */
export function tileWords(id: TileId, view?: PlayerView | null): string {
  const red = view ? getVariant(view.variant).coreRules(view.config.opts).redFives : false;
  return wordsFor(id, red);
}

export function variantOf(view: PlayerView) {
  return getVariant(view.variant);
}
