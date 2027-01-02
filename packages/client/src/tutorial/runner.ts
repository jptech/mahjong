/**
 * Runs a lesson: a MatchHost dealing a prepared wall, scripted opponents, and a sequence of
 * beats. It is a MatchTransport, so the game screen plays it like any other match; between the two
 * it narrows each decision to what the current beat asks for, passes claims the lesson is not
 * about, and holds the table still while the player reads.
 *
 * Nothing here touches the DOM, so lessons are tested headlessly (test/tutorial.test.ts).
 */
import { computed, signal } from '@preact/signals';
import { MatchHost, realScheduler, type Pacing, type Scheduler, type SeatSetup } from '@mahjong/host';
import { UNTIMED, type GameUpdate } from '@mahjong/protocol';
import {
  kindOf,
  parseTiles,
  seatCount,
  stackWall,
  type Action,
  type ClaimOptions,
  type Options,
  type PlayerView,
  type Seat,
  type Suit,
  type TileId,
  type TurnOptions,
  type VariantId,
  type WinRecord,
} from '@mahjong/engine';
import type { MatchTransport } from '../net/transport.ts';
import { pacingFor } from '../net/local.ts';
import { t } from '../i18n/index.ts';
import { callWord } from '../state/words.ts';
import { localLesson } from './local.ts';
import { judgeMove, type Verdict } from './judge.ts';
import type { Beat, Expect, Lesson, Point } from './types.ts';

/** Opponents in lessons: patient, and the same faces every time. */
export const TUTOR_BOTS = ['crane', 'tortoise', 'owl'] as const;

// ───────────────────────────── a clock that can stop ─────────────────────────────

interface Held {
  fn: () => void;
  cancelled: boolean;
  inner: unknown;
}

/** Wraps a scheduler so timers that come due while paused wait until resume(). */
export class PausableScheduler implements Scheduler {
  private paused = false;
  private held: Held[] = [];
  constructor(private base: Scheduler) {}
  now(): number {
    return this.base.now();
  }
  setTimeout(fn: () => void, ms: number): unknown {
    const h: Held = { fn, cancelled: false, inner: null };
    h.inner = this.base.setTimeout(() => this.fire(h), ms);
    return h;
  }
  clearTimeout(handle: unknown): void {
    const h = handle as Held | null;
    if (!h) return;
    h.cancelled = true;
    this.base.clearTimeout(h.inner);
  }
  get isPaused(): boolean {
    return this.paused;
  }
  pause(): void {
    this.paused = true;
  }
  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    const q = this.held;
    this.held = [];
    for (const h of q) h.inner = this.base.setTimeout(() => this.fire(h), 0);
  }
  private fire(h: Held): void {
    if (h.cancelled) return;
    if (this.paused) this.held.push(h);
    else h.fn();
  }
}

// ───────────────────────────── guidance for the UI ─────────────────────────────

export interface Guide {
  /** Buttons to offer during a claim (by action type); null for all. */
  actions: string[] | null;
  /** Tiles in your hand to pulse. */
  pulse: TileId[];
  /** Exchange: the only tiles you may pick. */
  exchange: TileId[] | null;
  /** Missing suit: the only suit offered. */
  dingque: Suit | null;
  point: Point | null;
  /** A question is open: the tile tips and the ready card keep the answer to themselves. */
  quiet: boolean;
}

export const NO_GUIDE: Guide = { actions: null, pulse: [], exchange: null, dingque: null, point: null, quiet: false };

const CLAIMS = new Set(['pon', 'chi', 'ron', 'pass', 'kan', 'expose', 'decide', 'play']);

const kindsOf = (s: string | undefined): number[] => (s ? parseTiles(s).map(kindOf) : []);

function mine(view: PlayerView): TileId[] {
  return [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])];
}

/** Pick concrete tiles from `pool` matching kinds, in order (one tile per kind listed). */
function pickKinds(pool: readonly TileId[], kinds: number[]): TileId[] | null {
  const left = pool.slice();
  const out: TileId[] = [];
  for (const k of kinds) {
    const i = left.findIndex((t) => kindOf(t) === k);
    if (i < 0) return null;
    out.push(left.splice(i, 1)[0]!);
  }
  return out;
}

const sameKinds = (a: readonly TileId[], kinds: number[]) =>
  a.map(kindOf).sort((x, y) => x - y).join() === kinds.slice().sort((x, y) => x - y).join();

/** Does `a` do what the beat asks? */
export function accepts(e: Expect, a: Action): boolean {
  switch (e.do) {
    case 'next':
    case 'ask':
      return false;
    case 'play':
      return true;
    case 'decide':
      return e.choices.some((c) => c.right && accepts(c.move, a));
    case 'discard':
      return a.type === 'discard' && !a.riichi && !a.reveal && (!e.tile || kindsOf(e.tile).includes(kindOf(a.tile)));
    case 'riichi':
      return a.type === 'discard' && !!a.riichi && (!e.tile || kindsOf(e.tile).includes(kindOf(a.tile)));
    case 'reveal':
      return a.type === 'discard' && !!a.reveal && (!e.tile || kindsOf(e.tile).includes(kindOf(a.tile)));
    case 'chi':
      return a.type === 'chi' && (!e.tiles || sameKinds(a.tiles, kindsOf(e.tiles)));
    case 'kan':
      return a.type === 'minkan' || a.type === 'ankan' || a.type === 'kakan';
    case 'expose':
      return a.type === 'expose' && sameKinds(a.tiles, kindsOf(e.tiles));
    case 'redeem':
      return a.type === 'redeem' && kindsOf(e.tile).includes(kindOf(a.tile));
    case 'exchange':
      return a.type === 'exchange' && a.count === e.count && (!e.tiles || sameKinds(a.tiles, kindsOf(e.tiles)));
    case 'dingque':
      return a.type === 'dingque' && (e.suit === undefined || a.suit === e.suit);
    default:
      return a.type === e.do;
  }
}

/** Narrow a decision to the beat's ask. Null if the decision is not the kind the beat expects. */
export function restrict(o: Options, e: Expect): Options | null {
  if (e.do === 'play') return o;
  // everything is on offer, as long as the right move is among it
  if (e.do === 'decide') return e.choices.some((c) => c.right && hasMove(restrict(o, c.move))) ? o : null;
  if (o.kind === 'turn') {
    const none: TurnOptions = { ...o, discard: [], riichi: [], ...(o.reveal ? { reveal: [] } : {}), tsumo: false, ankan: [], kakan: [], kyuushu: false, kita: [], redeem: [] };
    switch (e.do) {
      case 'discard': {
        const ks = kindsOf(e.tile);
        return { ...none, discard: o.discard.filter((t) => !ks.length || ks.includes(kindOf(t))) };
      }
      case 'riichi': {
        const ks = kindsOf(e.tile);
        return { ...none, riichi: o.riichi.filter((t) => !ks.length || ks.includes(kindOf(t))) };
      }
      case 'reveal': {
        const ks = kindsOf(e.tile);
        return o.reveal ? { ...none, reveal: o.reveal.filter((t) => !ks.length || ks.includes(kindOf(t))) } : null;
      }
      case 'tsumo':
        return o.tsumo ? { ...none, tsumo: true } : null;
      case 'kan':
        return o.ankan.length || o.kakan.length ? { ...none, ankan: o.ankan, kakan: o.kakan } : null;
      case 'kita': {
        const ks = kindsOf(e.tile);
        const kita = o.kita?.filter((t) => !ks.length || ks.includes(kindOf(t)));
        return kita?.length ? { ...none, kita } : null;
      }
      case 'redeem': {
        const redeem = o.redeem?.filter(({ tile }) => kindsOf(e.tile).includes(kindOf(tile)));
        return redeem?.length ? { ...none, redeem } : null;
      }
      default:
        return null;
    }
  }
  if (o.kind === 'claim') {
    const none: ClaimOptions = { ...o, ron: false, pon: [], minkan: false, chi: [], expose: [] };
    switch (e.do) {
      case 'pon':
        return o.pon.length ? { ...none, pon: o.pon } : null;
      case 'expose': {
        const expose = o.expose?.filter((tiles) => sameKinds(tiles, kindsOf(e.tiles)));
        return expose?.length ? { ...none, expose } : null;
      }
      case 'chi': {
        const ks = kindsOf(e.tiles);
        const chi = o.chi.filter((p) => !ks.length || sameKinds(p, ks));
        return chi.length ? { ...none, chi } : null;
      }
      case 'ron':
        return o.ron ? { ...none, ron: true } : null;
      case 'kan':
        return o.minkan ? { ...none, minkan: true } : null;
      case 'pass':
        return none;
      default:
        return null;
    }
  }
  if (o.kind === 'exchange') return e.do === 'exchange' ? o : null;
  if (o.kind === 'dingque') return e.do === 'dingque' ? o : null;
  return null;
}

/** A narrowed decision can come back with nothing left in it. */
function hasMove(o: Options | null): boolean {
  if (o?.kind === 'turn') return !!(o.discard.length || o.riichi.length || o.reveal?.length || o.tsumo || o.ankan.length || o.kakan.length || o.kita?.length || o.redeem?.length);
  return o !== null;
}

function nudgeFor(e: Expect, variant: VariantId): string {
  switch (e.do) {
    case 'discard':
      return e.tile ? t('Not that one: discard the tile the coach points to.') : t('Pick a tile to discard.');
    case 'riichi':
      return t('Press {button} first, then choose the tile to discard.', { button: callWord(variant, 'riichi') });
    case 'reveal':
      return t('Press {button} first, then choose the tile to discard.', { button: callWord(variant, 'reveal') });
    case 'pon':
    case 'chi':
      return t('Claim the tile with the {button} button.', { button: callWord(variant, e.do) });
    case 'kan':
      return t('Use the {button} button.', { button: callWord(variant, 'kan') });
    case 'kita':
      return e.tile ? t('Use the {button} button.', { button: callWord(variant, 'kan') }) : t('Press Kita to set North aside and draw again.');
    case 'expose':
      return t('Claim this discard to expose the matching group.');
    case 'redeem':
      return t('Exchange the matching tile for the exposed joker.');
    case 'ron':
    case 'tsumo':
      return t('This is the winning tile. Press {button}.', { button: callWord(variant, e.do) });
    case 'pass':
      return t('Let this one go: press Pass.');
    case 'exchange':
      if (e.count === 0) return t('Skip the optional pass this time.');
      return e.tiles ? t('Choose the three tiles the coach points to.') : t('Choose three tiles of one suit.');
    case 'dingque':
      return t('Choose the suit the coach suggests.');
    default:
      return t('Follow the coach for now.');
  }
}

function waitingText(b: Beat): string {
  if (b.wait) return b.wait;
  switch (b.when) {
    case 'turn':
      return t('The others take their turns…');
    case 'claim':
      return t('Watch what the others discard…');
    case 'setup':
      return t('Dealing…');
    default:
      return '';
  }
}

const strip = (u: GameUpdate): GameUpdate => ({ ...u, decisionId: null, view: { ...u.view, options: null } });

// ───────────────────────────── the match ─────────────────────────────

export interface TutorialOptions {
  lesson: Lesson;
  speed?: number;
  me?: { name: string; avatar: string };
  /** For tests: a virtual clock and instant pacing. */
  scheduler?: Scheduler;
  pacing?: Pacing;
}

export class TutorialMatch implements MatchTransport {
  readonly kind = 'tutorial' as const;
  readonly lesson: Lesson;
  /** Index of the current beat; equal to beats.length once they are all done. */
  readonly step = signal(0);
  /** The current beat's moment has come (its text is the live instruction). */
  readonly active = signal(false);
  // What is said is worded when it is read, so that it follows a change of language.
  private idle = signal(false);
  /** Shown while the current beat waits for its moment. */
  readonly waiting = computed(() => {
    const b = localLesson(this.lesson).beats[this.step.value];
    return b && this.idle.value ? waitingText(b) : '';
  });
  private strayed = signal(false);
  /** A gentle correction after a wrong move. */
  readonly nudge = computed(() => (this.strayed.value && this.beat ? nudgeFor(this.beat.expect, this.lesson.config.variant) : null));
  private judged = signal<(() => Verdict) | null>(null);
  /** What to say about the learner's last answer. A right one stays up until they press Next. */
  readonly verdict = computed<Verdict | null>(() => this.judged.value?.() ?? null);
  /** Wrong answers already given to this question, by index. */
  readonly tried = signal<ReadonlySet<number>>(new Set());
  readonly complete = signal(false);
  /** In bloody battle the lesson freezes on our win, before the hand has a final result. */
  win: WinRecord | null = null;
  readonly guide = signal<Guide>(NO_GUIDE);
  /** Decisions that reached the player with no beat expecting them (lesson authoring slips). */
  strays = 0;
  /**
   * Decisions where the player could have won and the lesson did not let them (an authoring slip:
   * a lesson must never talk past a winning hand). Counted once per decision.
   */
  hiddenWins = 0;
  private hidden = new Set<string>();

  private host: MatchHost;
  private sched: PausableScheduler;
  private listeners = new Set<(u: GameUpdate) => void>();
  private outbox: GameUpdate[] = [];
  private flushing = false;
  /** Newest update from the host; null right after the player acts, until the host answers. */
  private raw: GameUpdate | null = null;
  private buffer: GameUpdate[] | null = null;
  private closed = false;

  constructor(o: TutorialOptions) {
    const L = o.lesson;
    this.lesson = L;
    this.sched = new PausableScheduler(o.scheduler ?? realScheduler);
    const dealer = L.dealer ?? 0;
    const wall = stackWall(
      L.config,
      { hands: L.wall.hands, draws: (L.wall.draws ?? []).join(''), tail: L.wall.tail, dora: L.wall.dora, ura: L.wall.ura, flip: L.wall.flip },
      { dealer, seed: L.seed },
    );
    const seats: SeatSetup[] = [
      { kind: 'human', name: o.me?.name ?? 'You', avatar: o.me?.avatar ?? 'cat' },
      ...TUTOR_BOTS.slice(0, seatCount(L.config) - 1).map((p): SeatSetup => ({ kind: 'bot', name: p, avatar: p, persona: p })),
    ];
    this.host = new MatchHost({
      config: L.config,
      seats,
      seed: L.seed,
      timing: UNTIMED,
      pacing: o.pacing ?? pacingFor(o.speed ?? 1),
      scheduler: this.sched,
      create: { walls: [wall], firstDealer: dealer },
      botPolicy: (seat, view) => this.botMove(seat, view),
      send: (to, u) => {
        if (to === 0) this.fromHost(u);
      },
    });
  }

  get seats(): SeatSetup[] {
    return Array.from({ length: seatCount(this.lesson.config) }, (_, seat) => this.host.seatSetup(seat));
  }

  get beat(): Beat | undefined {
    return this.lesson.beats[this.step.value];
  }

  private started = false;

  start(): this {
    this.started = true;
    this.enter(0);
    this.host.setConnected(0, true);
    this.host.start();
    return this;
  }

  /** The table waits for the player to press Next: a beat to read, or the reason an answer was right. */
  get reading(): boolean {
    const b = this.beat;
    return !!b && this.active.value && (b.expect.do === 'next' || this.settled);
  }

  /** The learner has given the right answer and is reading why. */
  private get settled(): boolean {
    return !!this.verdict.value?.ok && this.beat?.expect.do !== 'play';
  }

  next(): void {
    if (this.reading) this.enter(this.step.value + 1);
  }

  /** Put the correction away and look at the question afresh. Trying another answer works too. */
  askAgain(): void {
    if (!this.settled) this.judged.value = null;
  }

  /** Answer the question on the card. */
  answer(i: number): void {
    const e = this.beat?.expect;
    if (!this.active.value || e?.do !== 'ask' || this.settled) return;
    const a = e.answers[i];
    const step = this.step.value;
    if (!a) return;
    if (!a.right) this.tried.value = new Set(this.tried.value).add(i);
    this.judged.value = () => {
      const text = localLesson(this.lesson).beats[step]!.expect;
      return { ok: !!a.right, say: text.do === 'ask' ? text.answers[i]!.say : a.say };
    };
    this.updateGuide();
  }

  // ───────────────────────────── MatchTransport ─────────────────────────────

  subscribe(fn: (u: GameUpdate) => void): () => void {
    this.listeners.add(fn);
    if (this.started) fn(this.present(this.host.snapshot(0)));
    return () => this.listeners.delete(fn);
  }

  submit(decisionId: string, action: Action): void {
    if (this.closed) return;
    const b = this.beat;
    const e = this.active.value ? b?.expect : undefined;
    const deciding = e?.do === 'decide' || e?.do === 'play';
    const judge = e && deciding ? this.judge(action) : null;
    const verdict = judge?.();
    if (verdict && !verdict.ok) {
      this.judged.value = judge;
      this.represent();
      return;
    }
    const guided = !!b && !!e && !deciding;
    if (guided && !accepts(b.expect, action)) {
      this.strayed.value = true;
      this.represent();
      return;
    }
    this.buffer = [];
    const r = this.host.submit(0, decisionId, action);
    const answered = this.buffer;
    this.buffer = null;
    if (!r.ok) {
      console.warn('lesson action rejected:', r.error);
      this.represent();
      for (const u of answered) this.fromHost(u);
      return;
    }
    this.raw = null;
    this.strayed.value = false;
    if (verdict) {
      this.judged.value = verdict.say ? judge : null;
      if (e?.do === 'decide') {
        // a win speaks for itself; anything else waits while the learner reads why it was good
        if (action.type === 'ron' || action.type === 'tsumo') this.enter(this.step.value + 1);
        else this.sched.pause();
      }
      this.updateGuide();
    }
    if (guided) this.enter(this.step.value + 1);
    for (const u of answered) this.fromHost(u);
  }

  /** What to say about a move, for now or after a change of language. */
  private judge(action: Action): () => Verdict {
    const view = this.raw?.view;
    const step = this.step.value;
    return () => {
      const e = localLesson(this.lesson).beats[step]!.expect;
      if (e.do !== 'decide') return view ? judgeMove(view, action) : { ok: true, say: '' };
      const c = e.choices.find((x) => accepts(x.move, action));
      return c ? { ok: !!c.right, say: c.say } : { ok: false, say: e.other };
    };
  }

  resync(): void {
    this.deliver(this.present(this.host.snapshot(0)));
  }

  close(): void {
    this.closed = true;
    this.host.dispose();
    this.listeners.clear();
  }

  // ───────────────────────────── beats ─────────────────────────────

  private enter(i: number): void {
    this.step.value = i;
    this.active.value = false;
    this.strayed.value = false;
    this.judged.value = null;
    this.tried.value = new Set();
    const b = this.beat;
    if (!b) {
      this.idle.value = false;
      this.sched.resume();
      if (this.raw) this.checkComplete(this.raw);
      this.updateGuide();
      return;
    }
    this.idle.value = true;
    if ((b.when ?? 'now') === 'now' || (this.raw && this.matches(b, this.raw))) {
      this.activate();
      this.represent();
    } else {
      this.sched.resume();
      this.updateGuide();
    }
  }

  private activate(): void {
    this.active.value = true;
    this.idle.value = false;
    const b = this.beat!;
    if (b.expect.do === 'next' || b.expect.do === 'ask') this.sched.pause();
    else this.sched.resume();
    this.updateGuide();
  }

  private matches(b: Beat, u: GameUpdate): boolean {
    const o = u.decisionId ? u.view.options : null;
    switch (b.when ?? 'now') {
      case 'now':
        return true;
      case 'turn':
        return o?.kind === 'turn';
      case 'claim':
        return o?.kind === 'claim' && (!b.on || kindsOf(b.on).includes(kindOf(o.tile)));
      case 'setup':
        return o?.kind === 'exchange' || o?.kind === 'dingque';
      case 'end':
        return this.ended(u);
    }
  }

  private ended(u: GameUpdate): boolean {
    const v = u.view;
    return v.phase === 'handEnd' || v.phase === 'gameEnd' || (v.seat !== null && v.players[v.seat]!.won);
  }

  private checkComplete(u: GameUpdate): void {
    if (this.complete.value || !this.ended(u)) return;
    const b = this.beat;
    if (b && !(b.when === 'end' && !this.active.value)) return;
    if (b) this.step.value = this.lesson.beats.length;
    this.complete.value = true;
    this.idle.value = false;
    // Freeze the table on the finished hand (bloody battle would otherwise play on).
    this.sched.pause();
    this.updateGuide();
  }

  // ───────────────────────────── updates ─────────────────────────────

  private fromHost(u: GameUpdate): void {
    if (this.buffer) {
      this.buffer.push(u);
      return;
    }
    if (this.closed) return;
    this.raw = u;
    for (const e of u.events) {
      if (e.type === 'win' && e.win.seat === u.view.seat) this.win = e.win;
    }
    // playing the hand out alone ends with the hand
    if (this.active.value && this.beat?.expect.do === 'play' && this.ended(u)) this.step.value++;
    const b = this.beat;
    const o = u.decisionId ? u.view.options : null;
    if (o?.kind === 'claim') {
      const wanted = b && (this.active.value ? CLAIMS.has(b.expect.do) : this.matches(b, u));
      if (!wanted && !this.complete.value && !(this.step.value >= this.lesson.beats.length)) {
        // Not this lesson's moment: pass for the player, out of sight.
        const id = u.decisionId!;
        if (o.ron) this.hideWin(id);
        queueMicrotask(() => {
          if (!this.closed) this.host.submit(0, id, { type: 'pass' });
        });
        this.raw = strip(u);
        this.deliver(strip(u));
        return;
      }
    }
    if (b && !this.active.value && this.matches(b, u)) {
      if (b.when === 'end') this.checkComplete(u);
      if (!this.complete.value) this.activate();
    } else this.checkComplete(u);
    this.updateGuide();
    this.deliver(this.present(u));
  }

  /** Show the current decision again under the current beat (no events, so nothing re-animates). */
  private represent(): void {
    if (this.raw) this.deliver(this.present({ ...this.raw, events: [], snapshot: false }));
  }

  private present(u: GameUpdate): GameUpdate {
    const o = u.decisionId ? u.view.options : null;
    if (!o) return u;
    if (o.kind === 'continue') return this.complete.value ? strip(u) : u;
    const b = this.beat;
    if (this.complete.value) return strip(u);
    if (!b) return u; // all beats done: play the hand out
    if (!this.active.value) {
      this.strays++;
      return u;
    }
    if (b.expect.do === 'ask' || this.reading) return strip(u);
    const narrowed = restrict(o, b.expect);
    if (!narrowed) {
      this.strays++;
      return u;
    }
    const couldWin = (x: Options) => (x.kind === 'turn' && x.tsumo) || (x.kind === 'claim' && x.ron);
    // A decision that has nothing to say about a win on offer would call it a mistake. One that
    // lists it, right or wrong, says why.
    const offersWin = b.expect.do === 'decide' ? b.expect.choices.some((c) => (c.move.do === 'ron' || c.move.do === 'tsumo')) : couldWin(narrowed);
    if (couldWin(o) && !offersWin) this.hideWin(u.decisionId!);
    return { ...u, view: { ...u.view, options: narrowed } };
  }

  private hideWin(decisionId: string): void {
    if (this.hidden.has(decisionId)) return;
    this.hidden.add(decisionId);
    this.hiddenWins++;
  }

  private deliver(u: GameUpdate): void {
    this.outbox.push(u);
    if (this.flushing) return;
    this.flushing = true;
    queueMicrotask(() => {
      this.flushing = false;
      const q = this.outbox;
      this.outbox = [];
      for (const x of q) for (const l of this.listeners) l(x);
    });
  }

  private updateGuide(): void {
    const b = this.beat;
    if (!b || !this.active.value || this.complete.value) {
      this.guide.value = NO_GUIDE;
      return;
    }
    const e = b.expect;
    const open = e.do === 'decide' || e.do === 'play';
    const view = this.raw?.view;
    const hand = view ? mine(view) : [];
    const show = kindsOf(b.show ?? ('tile' in e ? e.tile : 'tiles' in e ? e.tiles : undefined));
    this.guide.value = {
      // 'kan' is both a response to another player's discard and a move on our own turn.
      actions: open ? null : e.do === 'kan' ? ['ankan', 'kakan', 'minkan'] : e.do === 'kita' || e.do === 'redeem' || CLAIMS.has(e.do) ? [e.do] : null,
      pulse: hand.filter((t) => show.includes(kindOf(t))),
      exchange: e.do === 'exchange' && e.tiles ? pickKinds(hand, kindsOf(e.tiles)) : null,
      dingque: e.do === 'dingque' && e.suit !== undefined ? e.suit : null,
      point: b.point ?? null,
      quiet: (e.do === 'decide' || e.do === 'ask') && !this.settled,
    };
  }

  // ───────────────────────────── the other players ─────────────────────────────

  private botMove(seat: Seat, view: PlayerView): Action | null {
    const o = view.options;
    if (!o) return null;
    const script = this.lesson.bots?.[seat as 1 | 2 | 3];
    switch (o.kind) {
      case 'turn': {
        // Throw away the tile just drawn, so every discard is the draw the lesson planned.
        const d = view.drawn;
        if (d !== null && o.riichi.includes(d) && kindsOf(script?.riichi).includes(kindOf(d))) return { type: 'discard', tile: d, riichi: true };
        if (d !== null && o.discard.includes(d)) return { type: 'discard', tile: d };
        // straight after a call there is no drawn tile: throw the next one the lesson planned
        const shed = d === null ? kindsOf(script?.sheds)[view.players[seat]!.melds.length - 1] : undefined;
        const planned = o.discard.find((t) => kindOf(t) === shed);
        if (planned !== undefined) return { type: 'discard', tile: planned };
        // The rules may insist on another tile first (a missing-suit tile in Sichuan).
        return { type: 'discard', tile: o.discard[0]! };
      }
      case 'claim':
        if (o.ron && script?.wins) return { type: 'ron' };
        if (o.pon[0] && kindsOf(script?.calls).includes(kindOf(o.tile))) return { type: 'pon', tiles: o.pon[0] };
        return { type: 'pass' };
      case 'exchange': {
        const c = o.charleston;
        if (c && script?.passes) {
          if (c.stage === 'vote' || c.stage === 'offer') return { type: 'exchange', tiles: [], count: 0 };
          const picks = pickKinds(mine(view), kindsOf(script.passes[c.direction - 1]));
          if (!picks) throw new Error('missing Charleston tiles for seat ' + seat);
          return { type: 'exchange', tiles: picks };
        }
        const picks = script?.exchange ? pickKinds(view.hand, kindsOf(script.exchange)) : null;
        return picks && picks.length === 3 ? { type: 'exchange', tiles: picks } : null;
      }
      case 'dingque':
        return script?.dingque !== undefined ? { type: 'dingque', suit: script.dingque } : null;
      case 'continue':
        return null;
    }
  }
}
