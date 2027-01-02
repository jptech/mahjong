/**
 * MatchHost runs one match: the authoritative Game, bot seats, decision timers and per-seat
 * delivery of redacted updates. It knows nothing about transports — the same class runs inside the
 * browser (single player) and inside the Bun server (online play).
 *
 * Persistence is by deterministic replay: `serialize()` captures (config, seed, seats, action log)
 * and `MatchHost.restore()` rebuilds the exact state.
 */
import { atLevel, decide, persona as personaById, type Level, type Persona } from '@mahjong/ai';
import {
  Game,
  IllegalActionError,
  projectView,
  randomSeed,
  seatCount,
  isJoker,
  redactEvent,
  Rng,
  type Action,
  type GameEvent,
  type CreateOptions,
  type LoggedAction,
  type Options,
  type PlayerView,
  type RulesetConfig,
  type Seat,
} from '@mahjong/engine';
import type { DeadlineInfo, GameUpdate, TimingConfig } from '@mahjong/protocol';

export interface SeatSetup {
  kind: 'human' | 'bot';
  name: string;
  avatar: string;
  /** Bot persona (also used to auto-play a disconnected human). */
  persona?: string;
  /** How hard a bot plays. Without one (older saves, a player who is away) it plays its best. */
  level?: Level;
}

export interface Scheduler {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const realScheduler: Scheduler = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export interface Pacing {
  /** Bot think time for turn decisions, ms [min, max]. */
  botTurn: [number, number];
  /** Bot think time for claim decisions, ms [min, max]. */
  botClaim: [number, number];
  /** Bot think time for setup choices (exchange / missing suit). */
  botSetup: [number, number];
  /** Delay before a disconnected human is auto-played. */
  autoplay: number;
  /** Delay before bots acknowledge a hand result (they wait for humans anyway). */
  botContinue: number;
}

export const DEFAULT_PACING: Pacing = {
  botTurn: [620, 1250],
  botClaim: [380, 850],
  botSetup: [700, 1500],
  autoplay: 900,
  botContinue: 300,
};

export const INSTANT_PACING: Pacing = { botTurn: [0, 0], botClaim: [0, 0], botSetup: [0, 0], autoplay: 0, botContinue: 0 };

export type Recipient = Seat | 'spectator';

export interface HostOptions {
  config: RulesetConfig;
  seats: SeatSetup[];
  seed?: string;
  timing: TimingConfig;
  pacing?: Pacing;
  scheduler?: Scheduler;
  /** Deliver an update to a human seat (or to spectators). */
  send: (to: Recipient, update: GameUpdate) => void;
  /** Called after every state change (e.g. to persist). */
  onChange?: (host: MatchHost) => void;
  onGameOver?: (host: MatchHost) => void;
  log?: (msg: string) => void;
  /**
   * Extra time (ms) a seat's answer may take to arrive, on top of what its clock shows: the trip
   * there and back. Nobody far from the table loses thinking time to the distance.
   */
  lag?: (seat: Seat) => number;
  /** Passed to Game.create (e.g. prepared walls for lessons). */
  create?: CreateOptions;
  /**
   * Overrides the AI for automatic moves: return an action to play it, or null to let the AI
   * decide. Lessons use this to script the other players.
   */
  botPolicy?: (seat: Seat, view: PlayerView) => Action | null;
}

export interface SavedMatch {
  version: 1;
  config: RulesetConfig;
  seed: string;
  seats: SeatSetup[];
  timing: TimingConfig;
  log: LoggedAction[];
  savedAt: number;
  create?: CreateOptions;
}

interface SeatRuntime {
  setup: SeatSetup;
  connected: boolean;
  /** Remaining reserve this hand, ms. */
  bank: number;
}

/** How long the tiles take to be dealt on the players' screens. Nobody is on the clock before that. */
export const DEAL_MS = 3000;

interface Pending {
  id: string;
  seat: Seat;
  timer: unknown;
  startedAt: number;
  base: number;
  /** Allowance for the connection, not counted as thinking time. */
  lag: number;
}

const DEFAULT_PERSONA = 'owl';

export class MatchHost {
  readonly game: Game;
  readonly seed: string;
  private seats: SeatRuntime[];
  private opts: HostOptions;
  private pacing: Pacing;
  private sched: Scheduler;
  private rng: Rng;
  private seq = 0;
  private pending = new Map<string, Pending>();
  private phaseIds = new WeakMap<object, number>();
  private nextPhaseId = 1;
  private disposed = false;
  private lastEvents: GameEvent[] = [];
  private handIndex = -1;

  constructor(opts: HostOptions, restoreLog?: LoggedAction[]) {
    if (opts.seats.length !== seatCount(opts.config)) throw new Error('wrong seat count for this ruleset');
    this.opts = opts;
    this.pacing = opts.pacing ?? DEFAULT_PACING;
    this.sched = opts.scheduler ?? realScheduler;
    this.seed = opts.seed ?? randomSeed();
    this.rng = new Rng(`${this.seed}:host`);
    this.seats = opts.seats.map((setup) => ({ setup: { ...setup }, connected: setup.kind === 'bot', bank: opts.timing.bank * 1000 }));
    this.game = restoreLog ? Game.replay(opts.config, this.seed, restoreLog, opts.create) : Game.create(opts.config, this.seed, opts.create);
  }

  static restore(saved: SavedMatch, opts: Omit<HostOptions, 'config' | 'seats' | 'seed' | 'timing'>): MatchHost {
    const host = new MatchHost({ ...opts, config: saved.config, seats: saved.seats, seed: saved.seed, timing: saved.timing, create: saved.create }, saved.log);
    host.handIndex = host.game.state.handsPlayed;
    return host;
  }

  serialize(): SavedMatch {
    return {
      version: 1,
      config: this.game.state.config,
      seed: this.seed,
      seats: this.seats.map((s) => s.setup),
      timing: this.opts.timing,
      log: this.game.log.slice(),
      savedAt: Date.now(),
      ...(this.opts.create ? { create: this.opts.create } : {}),
    };
  }

  get over(): boolean {
    return this.game.over;
  }

  seatSetup(seat: Seat): SeatSetup {
    return this.seats[seat]!.setup;
  }

  /** Begin the match (or resume a restored one). */
  start(): void {
    if (this.game.state.hand === null) {
      const events = this.game.start();
      this.afterChange(events);
    } else {
      this.broadcast([], true);
      this.schedule();
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const p of this.pending.values()) this.sched.clearTimeout(p.timer);
    this.pending.clear();
  }

  setConnected(seat: Seat, connected: boolean): void {
    const s = this.seats[seat]!;
    if (s.setup.kind !== 'human' || s.connected === connected) return;
    s.connected = connected;
    // re-plan timers for this seat (autoplay while away, human timer when back)
    for (const [id, p] of this.pending) {
      if (p.seat === seat) {
        this.sched.clearTimeout(p.timer);
        this.pending.delete(id);
      }
    }
    if (this.game.state.hand === null) return;
    this.schedule();
    if (connected) this.sendTo(seat, [], true);
  }

  /** Replace a seat's occupant (e.g. a player leaves and a bot takes over). */
  replaceSeat(seat: Seat, setup: SeatSetup): void {
    const s = this.seats[seat]!;
    s.setup = { ...setup };
    s.connected = setup.kind === 'bot';
    for (const [id, p] of this.pending) {
      if (p.seat === seat) {
        this.sched.clearTimeout(p.timer);
        this.pending.delete(id);
      }
    }
    this.schedule();
  }

  /** A full snapshot for (re)connecting clients. */
  snapshot(to: Recipient): GameUpdate {
    return this.updateFor(to, [], true);
  }

  /** Apply a human decision. */
  submit(seat: Seat, decisionId: string, action: Action): { ok: true } | { ok: false; error: string; late?: boolean } {
    if (this.disposed) return { ok: false, error: 'match closed' };
    const id = this.decisionIdFor(seat);
    if (!id || id !== decisionId) return { ok: false, error: 'stale decision', late: true };
    const p = this.pending.get(id);
    if (p) {
      const used = this.sched.now() - p.startedAt - p.lag;
      const over = Math.max(0, used - p.base);
      this.seats[seat]!.bank = Math.max(0, this.seats[seat]!.bank - over);
    }
    return this.apply(seat, action);
  }

  // ───────────────────────────── internals ─────────────────────────────

  private phaseId(): number {
    const h = this.game.state.hand;
    if (!h) return 0;
    let id = this.phaseIds.get(h.phase);
    if (id === undefined) {
      id = this.nextPhaseId++;
      this.phaseIds.set(h.phase, id);
    }
    return id;
  }

  private decisionIdFor(seat: Seat): string | null {
    const d = this.game.decisions().find((x) => x.seat === seat);
    return d ? `${this.phaseId()}:${seat}` : null;
  }

  private apply(seat: Seat, action: Action): { ok: true } | { ok: false; error: string } {
    let events: GameEvent[];
    try {
      events = this.game.act(seat, action);
    } catch (e) {
      if (e instanceof IllegalActionError) return { ok: false, error: e.message };
      throw e;
    }
    this.afterChange(events);
    return { ok: true };
  }

  private afterChange(events: GameEvent[]): void {
    if (this.disposed) return;
    if (this.game.state.handsPlayed !== this.handIndex && events.some((e) => e.type === 'handStart')) {
      this.handIndex = this.game.state.handsPlayed;
      for (const s of this.seats) s.bank = this.opts.timing.bank * 1000;
    }
    this.lastEvents = events;
    // drop timers for decisions that no longer exist
    const live = new Set(this.game.decisions().map((d) => `${this.phaseId()}:${d.seat}`));
    for (const [id, p] of this.pending) {
      if (!live.has(id)) {
        this.sched.clearTimeout(p.timer);
        this.pending.delete(id);
      }
    }
    this.schedule();
    this.broadcast(events, false);
    this.opts.onChange?.(this);
    if (this.game.over) this.opts.onGameOver?.(this);
  }

  private botDelay(o: Options): number {
    const r = (range: [number, number]) => range[0] + this.rng.next() * (range[1] - range[0]);
    switch (o.kind) {
      case 'turn':
        return r(this.pacing.botTurn);
      case 'claim':
        return r(this.pacing.botClaim);
      case 'continue':
        return this.pacing.botContinue;
      default:
        return r(this.pacing.botSetup);
    }
  }

  private baseTime(o: Options): number {
    const t = this.opts.timing;
    switch (o.kind) {
      case 'turn':
        return t.turn * 1000;
      case 'claim':
        return t.claim * 1000;
      case 'continue':
        return 25_000;
      default:
        return 20_000;
    }
  }

  private schedule(): void {
    if (this.disposed || this.game.over) return;
    const pid = this.phaseId();
    for (const d of this.game.decisions()) {
      const id = `${pid}:${d.seat}`;
      if (this.pending.has(id)) continue;
      const s = this.seats[d.seat]!;
      const now = this.sched.now();
      if (s.setup.kind === 'bot' || !s.connected) {
        const delay = s.setup.kind === 'bot' ? this.botDelay(d.options) : this.pacing.autoplay;
        const timer = this.sched.setTimeout(() => this.autoAct(id, d.seat, s.setup.kind === 'bot' ? 'bot' : 'autoplay'), delay);
        this.pending.set(id, { id, seat: d.seat, timer, startedAt: now, base: delay, lag: 0 });
      } else if (this.opts.timing.enabled) {
        const base = this.baseTime(d.options);
        const bank = d.options.kind === 'turn' || d.options.kind === 'claim' ? s.bank : 0;
        const lag = Math.max(0, this.opts.lag?.(d.seat) ?? 0);
        const watch = this.lastEvents.some((e) => e.type === 'handStart') ? DEAL_MS : 0;
        const timer = this.sched.setTimeout(() => {
          if (d.options.kind === 'turn' || d.options.kind === 'claim') s.bank = 0;
          this.autoAct(id, d.seat, 'timeout');
        }, watch + base + bank + lag);
        this.pending.set(id, { id, seat: d.seat, timer, startedAt: now + watch, base, lag });
      } else {
        this.pending.set(id, { id, seat: d.seat, timer: null, startedAt: now, base: Infinity, lag: 0 });
      }
    }
  }

  private autoAct(id: string, seat: Seat, why: 'bot' | 'autoplay' | 'timeout'): void {
    if (this.disposed) return;
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    if (this.decisionIdFor(seat) !== id) return;
    const view = projectView(this.game, seat);
    const o = view.options;
    if (!o) return;
    const ai = () => decide(view, this.personaFor(seat), () => this.rng.next());
    let action: Action;
    const scripted = this.opts.botPolicy?.(seat, view) ?? null;
    if (scripted) action = scripted;
    else if (why === 'timeout') action = timeoutAction(view, ai);
    else {
      try {
        action = ai();
      } catch (e) {
        this.opts.log?.(`bot error at seat ${seat}: ${(e as Error).message}`);
        action = timeoutAction(view, null);
      }
    }
    const res = this.apply(seat, action);
    if (!res.ok) {
      this.opts.log?.(`auto action rejected (${res.error}); falling back`);
      this.apply(seat, timeoutAction(view, null));
    }
  }

  private personaFor(seat: Seat): Persona {
    const { persona, level } = this.seats[seat]!.setup;
    return atLevel(personaById(persona ?? DEFAULT_PERSONA), level);
  }

  private deadlineFor(seat: Seat): DeadlineInfo | null {
    if (!this.opts.timing.enabled) return null;
    const id = this.decisionIdFor(seat);
    const p = id ? this.pending.get(id) : undefined;
    if (!p || !Number.isFinite(p.base)) return null;
    const o = this.game.decisions().find((d) => d.seat === seat)?.options;
    const banked = o && (o.kind === 'turn' || o.kind === 'claim');
    return { base: p.base, bank: banked ? this.seats[seat]!.bank : 0, used: this.sched.now() - p.startedAt };
  }

  private updateFor(to: Recipient, events: GameEvent[], snapshot: boolean): GameUpdate {
    const seat = to === 'spectator' ? null : to;
    return {
      seq: this.seq,
      events: snapshot ? [] : events.map((e) => redactEvent(e, seat)),
      view: projectView(this.game, seat),
      decisionId: seat === null ? null : this.decisionIdFor(seat),
      deadline: seat === null ? null : this.deadlineFor(seat),
      ...(snapshot ? { snapshot: true } : {}),
    };
  }

  private sendTo(seat: Seat, events: GameEvent[], snapshot: boolean): void {
    this.opts.send(seat, this.updateFor(seat, events, snapshot));
  }

  private broadcast(events: GameEvent[], snapshot: boolean): void {
    this.seq++;
    for (let s = 0; s < this.seats.length; s++) {
      const rt = this.seats[s]!;
      if (rt.setup.kind === 'human' && rt.connected) this.sendTo(s, events, snapshot);
    }
    this.opts.send('spectator', this.updateFor('spectator', events, snapshot));
  }

  /** Events of the most recent change (for diagnostics). */
  get recentEvents(): GameEvent[] {
    return this.lastEvents;
  }
}

/** What happens when a human runs out of time (or a bot fails): a win if one is on offer, otherwise a legal, conservative choice. */
export function timeoutAction(view: PlayerView, ai: (() => Action) | null): Action {
  const o = view.options!;
  switch (o.kind) {
    case 'turn':
      // a win on offer is never thrown away for want of a click
      if (o.tsumo) return { type: 'tsumo' };
      if (view.drawn !== null && o.discard.includes(view.drawn)) return { type: 'discard', tile: view.drawn };
      return { type: 'discard', tile: o.discard[o.discard.length - 1]! };
    case 'claim':
      return o.ron ? { type: 'ron' } : { type: 'pass' };
    case 'exchange': {
      if (ai) {
        try {
          return ai();
        } catch {
          /* fall through to the deterministic choice */
        }
      }
      const tiles = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])];
      if (o.charleston) {
        if (o.charleston.stage === 'vote' || o.charleston.stage === 'offer') return { type: 'exchange', tiles: [], count: 0 };
        return { type: 'exchange', tiles: tiles.filter(t => !isJoker(t)).slice(0, o.count) };
      }
      for (let suit = 0; suit < 3; suit++) {
        const ts = tiles.filter((t) => t < 108 && Math.floor((t >> 2) / 9) === suit);
        if (ts.length >= 3) return { type: 'exchange', tiles: [ts[0]!, ts[1]!, ts[2]!] };
      }
      throw new Error('no legal exchange');
    }
    case 'dingque':
      if (ai) {
        try {
          return ai();
        } catch {
          /* fall through */
        }
      }
      return { type: 'dingque', suit: o.suggested };
    case 'continue':
      return { type: 'continue' };
  }
}
