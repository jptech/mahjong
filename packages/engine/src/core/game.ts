/**
 * The authoritative game state machine, shared by every variant.
 *
 * The loop is: deal → (variant setup phases) → draw → turn decision → discard → claim window →
 * resolution → ... → hand end → next hand. The game advances automatically until a decision is
 * required; `decisions()` reports who must act and with which options, and `act()` applies one
 * seat's choice. Variants plug in scoring, settlement and round progression via `Variant`.
 *
 * All randomness comes from a seeded RNG, so (config, seed, action log) reproduces a match exactly.
 */
import { isAgari, decompose, type HandForms } from '../hand/agari.ts';
import { waitsOf } from '../hand/waits.ts';
import { dealOrder } from './deal.ts';
import { charlestonDecisions, charlestonStep, commitPass, redeem, redemptionOptions, validPass } from './card.ts';
import { lastCopy } from './last-copy.ts';
import { handForms, soloKongKinds, wildAfter, wildPosition, wildsThrown } from './wild.ts';
import { Rng } from '../rng.ts';
import {
  countIds,
  doraFromIndicator,
  isBonusId,
  isYaochu,
  kindOf,
  isRedId,
  isValidWall,
  NORTH,
  wallTiles,
  suitOf,
  type Kind,
  type Suit,
  type TileId,
  YAOCHU_KINDS,
  sortTiles,
} from '../tiles.ts';
import type { GameState, HandState, Phase, PlayerState } from './state.ts';
import type {
  AbortiveReason,
  Action,
  ClaimOptions,
  CoreRules,
  Decision,
  GameEvent,
  HandResult,
  Meld,
  Options,
  RulesetConfig,
  Seat,
  Transfer,
  TurnOptions,
  WinEvaluation,
  WinRecord,
} from './types.ts';
import type { Variant, WinContext } from './variant.ts';

export class IllegalActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IllegalActionError';
  }
}

export type VariantResolver = (id: RulesetConfig['variant']) => Variant;

let resolveVariant: VariantResolver | null = null;
/** Registered by the variants module so the core does not import concrete variants. */
export function registerVariantResolver(r: VariantResolver): void {
  resolveVariant = r;
}
/** The registered variant for an id (the variants module must be loaded). */
export function variantFor(id: RulesetConfig['variant']): Variant {
  if (!resolveVariant) throw new Error('No variants registered: import "@mahjong/engine" (index) first');
  return resolveVariant(id);
}

export interface LoggedAction {
  seat: Seat;
  action: Action;
}

export interface CreateOptions {
  /** Seat that deals first. Defaults to 0. */
  firstDealer?: Seat;
  /** Starting points override (e.g. for continuing a session). */
  points?: number[];
  /**
   * Prepared walls, one per hand in order (see stackWall). A hand without one is shuffled as
   * usual. Used for lessons and tests; the walls travel with the state, so restore() keeps them.
   */
  walls?: TileId[][];
}

const newPlayer = (): PlayerState => ({
  hand: [],
  drawn: null,
  melds: [],
  flowers: [],
  discards: [],
  riichi: null,
  furitenTemp: false,
  furitenRiichi: false,
  missingSuit: null,
  won: false,
});

function removeTile(arr: TileId[], tile: TileId): void {
  const i = arr.indexOf(tile);
  if (i < 0) throw new IllegalActionError(`tile ${tile} not in hand`);
  arr.splice(i, 1);
}

/** The tile kinds barred on the next discard after a call. `tiles` is the caller's pair. */
export function kuikaeForbidden(rules: Pick<CoreRules, 'kuikae'>, type: 'chi' | 'pon', called: Kind, tiles: readonly TileId[]): Kind[] {
  if (!rules.kuikae) return [];
  if (type === 'pon') return [called];
  const ks = tiles.map(kindOf).sort((a, b) => a - b);
  const n = called % 9;
  const res = [called];
  if (ks[0] === called + 1 && ks[1] === called + 2 && n <= 5) res.push(called + 3);
  if (ks[0] === called - 2 && ks[1] === called - 1 && n >= 3) res.push(called - 3);
  return res;
}

/** Choices of concrete tiles for a set of kinds, distinguishing red fives only. */
function tileChoices(hand: TileId[], kinds: Kind[], redFives: boolean): TileId[][] {
  const result: TileId[][] = [];
  const seen = new Set<string>();
  const rec = (i: number, used: TileId[]) => {
    if (i === kinds.length) {
      const key = used
        .map((t) => `${kindOf(t)}${isRedId(t, redFives) ? 'r' : ''}`)
        .sort()
        .join(',');
      if (!seen.has(key)) {
        seen.add(key);
        result.push(used.slice());
      }
      return;
    }
    for (const t of hand) {
      if (kindOf(t) !== kinds[i] || used.includes(t)) continue;
      used.push(t);
      rec(i + 1, used);
      used.pop();
    }
  };
  rec(0, []);
  return result;
}

export class Game {
  readonly variant: Variant;
  state: GameState;
  readonly log: LoggedAction[] = [];
  private rng: Rng;
  private out: GameEvent[] = [];
  private optionCache: { key: string; options: Options | null }[] = [];

  private constructor(state: GameState, variant: Variant) {
    this.state = state;
    this.variant = variant;
    this.rng = new Rng(state.rng);
  }

  static create(config: RulesetConfig, seed: string, opts: CreateOptions = {}): Game {
    if (!resolveVariant) throw new Error('No variants registered: import "@mahjong/engine" (index) first');
    const variant = resolveVariant(config.variant);
    const full: RulesetConfig = { variant: config.variant, opts: { ...defaultsOf(variant), ...config.opts } };
    const rules = variant.coreRules(full.opts);
    // Existing replay seeds use two 12-step warmups. Do both here, never on restore.
    const rng = new Rng(seed, 24);
    const dealer = opts.firstDealer ?? 0;
    const players = rules.playerCount ?? 4;
    if (!Number.isInteger(dealer) || dealer < 0 || dealer >= players) throw new Error('invalid first dealer');
    if (opts.points && opts.points.length !== players) throw new Error('expected starting points for every seat');
    const state: GameState = {
      config: full,
      rules,
      seed,
      rng: rng.state,
      points: opts.points?.slice() ?? Array.from({ length: players }, () => rules.startingPoints),
      pot: 0,
      roundWind: 0,
      handNumber: 0,
      dealer,
      honba: 0,
      initialDealer: dealer,
      handsPlayed: 0,
      hand: null,
      lastResult: null,
      standings: null,
      over: false,
      variantState: {},
    };
    if (opts.walls?.length) {
      for (const w of opts.walls)
        if (!isValidWall(w, rules.honors, rules.bonusTiles, rules.excludedKinds, rules.cardHand))
          throw new Error('walls: not a permutation of this ruleset\'s tiles');
      state.walls = opts.walls.map((w) => w.slice());
    }
    return new Game(state, variant);
  }

  /** Rebuild a game from a snapshot (e.g. after a server restart). */
  static restore(state: GameState): Game {
    if (!resolveVariant) throw new Error('No variants registered');
    return new Game(structuredClone(state), resolveVariant(state.config.variant));
  }

  /** Re-run a logged match from its seed. Used for replays and verification. */
  static replay(config: RulesetConfig, seed: string, log: LoggedAction[], opts: CreateOptions = {}): Game {
    const g = Game.create(config, seed, opts);
    g.start();
    for (const { seat, action } of log) g.act(seat, action);
    return g;
  }

  // ───────────────────────────── public API ─────────────────────────────

  start(): GameEvent[] {
    if (this.state.hand) throw new Error('already started');
    this.startHand();
    this.state.rng = this.rng.state;
    return this.flush();
  }

  get hand(): HandState {
    const h = this.state.hand;
    if (!h) throw new Error('no hand in progress');
    return h;
  }

  get rules() {
    return this.state.rules;
  }

  get over(): boolean {
    return this.state.over;
  }

  /** Cached options and pending claims belong to the engine, even in a local match. */
  decisions(): Decision[] {
    return structuredClone(this.pendingDecisions());
  }

  private pendingDecisions(): Decision[] {
    const h = this.state.hand;
    if (!h) return [];
    const ph = h.phase;
    switch (ph.t) {
      case 'turn':
        return [{ seat: ph.seat, options: this.turnOptions(ph.seat) }];
      case 'claim': {
        const res: Decision[] = [];
        for (let s = 0; s < ph.options.length; s++) {
          const o = ph.options[s];
          if (o && !ph.responses[s]) res.push({ seat: s, options: o });
        }
        return res;
      }
      case 'exchange':
        if (ph.charleston) return charlestonDecisions(ph);
        return ph.picks.flatMap((p, s) => (p ? [] : [{ seat: s, options: { kind: 'exchange' as const, count: 3 } }]));
      case 'dingque':
        return ph.picks.flatMap((p, s) =>
          p !== null ? [] : [{ seat: s, options: { kind: 'dingque' as const, suggested: this.suggestMissingSuit(s) } }],
        );
      case 'handEnd':
        return ph.acks.flatMap((a, s) => (a ? [] : [{ seat: s, options: { kind: 'continue' as const } }]));
      case 'gameEnd':
        return [];
    }
  }

  optionsFor(seat: Seat): Options | null {
    return this.decisions().find((d) => d.seat === seat)?.options ?? null;
  }

  /** Apply one seat's decision. Throws IllegalActionError for anything not currently allowed. */
  act(seat: Seat, action: Action): GameEvent[] {
    const options = this.pendingDecisions().find(d => d.seat === seat)?.options;
    if (!options) throw new IllegalActionError(`seat ${seat} has no decision pending`);
    this.validate(seat, action, options);
    this.log.push({ seat, action: structuredClone(action) });
    this.dispatch(seat, action, options);
    this.state.rng = this.rng.state;
    return this.flush();
  }

  // ───────────────────────────── helpers ─────────────────────────────

  private flush(): GameEvent[] {
    const e = this.out;
    this.out = [];
    this.optionCache = [];
    // A later upgrade or robbery changes the meld on the table, never an earlier event.
    return structuredClone(e);
  }

  private emit(e: GameEvent): void {
    this.out.push(e);
  }

  seatWind(seat: Seat): number {
    const n = this.hand.players.length;
    return (seat - this.hand.dealer + n) % n;
  }

  /** Live tiles that can still be drawn. */
  remainingLive(): number {
    const h = this.hand;
    return h.wall.length - this.rules.deadWall - h.drawn;
  }

  private tailIndex(k: number): number {
    return tailPosition(this.hand.wall.length, k);
  }

  /** Take the next tile from the head of the wall (live draw). */
  private takeHead(): TileId {
    const h = this.hand;
    while (h.tailTaken.includes(h.head)) h.head++;
    h.drawn++;
    return h.wall[h.head++]!;
  }

  /** Take the next replacement tile from the tail of the wall. */
  private takeTail(): TileId {
    const h = this.hand;
    for (;;) {
      const pos = this.tailIndex(h.tailCursor++);
      if (pos < h.head || h.tailTaken.includes(pos) || (this.rules.wild === 'flipped' && pos === wildPosition(h.wall.length))) continue;
      h.tailTaken.push(pos);
      h.drawn++;
      return h.wall[pos]!;
    }
  }

  doraIndicators(): TileId[] {
    const h = this.hand;
    const res: TileId[] = [];
    for (let i = 0; i < h.doraRevealed; i++) res.push(h.wall[doraPosition(h.wall.length, i, this.rules.kita)]!);
    return res;
  }

  uraIndicators(): TileId[] {
    const h = this.hand;
    const res: TileId[] = [];
    for (let i = 0; i < h.doraRevealed; i++) res.push(h.wall[doraPosition(h.wall.length, i, this.rules.kita) + 1]!);
    return res;
  }

  private nextActive(seat: Seat): Seat {
    const ps = this.hand.players;
    let s = (seat + 1) % ps.length;
    for (let i = 0; i < ps.length && ps[s]!.won; i++) s = (s + 1) % ps.length;
    return s;
  }

  private activeSeats(): Seat[] {
    return this.hand.players.flatMap((p, seat) => p.won ? [] : [seat]);
  }

  private suggestMissingSuit(seat: Seat): Suit {
    const counts = [0, 0, 0];
    for (const t of this.hand.players[seat]!.hand) {
      const k = kindOf(t);
      if (k < 27) counts[suitOf(k)]!++;
    }
    let best = 0;
    for (let i = 1; i < 3; i++) if (counts[i]! < counts[best]!) best = i;
    return best as Suit;
  }

  /**
   * Payments as the variant scored them, at this table's stakes. Nothing else multiplies: scorers,
   * bots and `hand.transfers` all work in single stakes, so income that is refunded or passed on
   * later is never multiplied twice. Deposits on the table are fixed amounts.
   */
  private staked(scored: readonly Transfer[]): Transfer[] {
    const stakes = this.rules.stakes ?? 1;
    return scored.map((t) => (stakes === 1 || t.from === 'pot' || t.to === 'pot' ? t : { ...t, amount: t.amount * stakes }));
  }

  /** Move the points and return what was paid. */
  private pay(scored: readonly Transfer[]): Transfer[] {
    const s = this.state;
    const transfers = this.staked(scored);
    for (const t of transfers) {
      if (t.from === 'pot') s.pot -= t.amount;
      else s.points[t.from]! -= t.amount;
      if (t.to === 'pot') s.pot += t.amount;
      else s.points[t.to]! += t.amount;
    }
    return transfers;
  }

  // ───────────────────────────── hand lifecycle ─────────────────────────────

  private startHand(): void {
    const s = this.state;
    const preset = s.walls?.[s.handsPlayed];
    const wall = preset ? preset.slice() : this.rng.shuffle(wallTiles(this.rules));
    const dice: [number, number] = [this.rng.int(6) + 1, this.rng.int(6) + 1];
    const h: HandState = {
      roundWind: s.roundWind % 4,
      ...(s.roundWind >= 4 ? { lap: Math.floor(s.roundWind / 4) } : {}),
      handNumber: s.handNumber,
      dealer: s.dealer,
      honba: s.honba,
      wall,
      dice,
      head: 0,
      tailCursor: 0,
      tailTaken: [],
      drawn: 0,
      doraRevealed: this.rules.dora ? 1 : 0,
      pendingDora: 0,
      players: s.points.map(newPlayer),
      phase: { t: 'gameEnd' },
      discardCount: 0,
      interrupted: false,
      kans: [],
      wins: [],
      transfers: [],
      startPoints: s.points.slice(),
      firstWinds: [],
    };
    const { wild } = this.rules;
    if (wild !== undefined) h.wild = wild === 'flipped' ? wildAfter(kindOf(wall[wildPosition(wall.length)]!)) : wild;
    s.hand = h;
    for (const seat of dealOrder(h.dealer, (this.rules.forms.sets ?? 4) * 3 + 1, h.players.length)) {
      h.players[seat]!.hand.push(this.takeHead());
    }

    this.emit({
      type: 'handStart',
      roundWind: h.roundWind,
      handNumber: h.handNumber,
      dealer: h.dealer,
      honba: h.honba,
      pot: s.pot,
      dice,
      wallSize: wall.length,
      points: s.points.slice(),
      doraIndicators: this.doraIndicators(),
      hands: h.players.map((p) => p.hand.slice()),
    });

    if (this.rules.bonusTiles && !this.rules.cardHand) {
      for (let i = 0; i < h.players.length; i++) {
        const seat = (h.dealer + i) % h.players.length;
        if (!this.replaceFlowers(seat)) return;
        h.players[seat]!.drawn = null; // replacements during the deal are part of the starting hand
      }
    }

    if (this.rules.exchangeThree) {
      h.phase = { t: 'exchange', picks: [null, null, null, null] };
      return;
    }
    if (this.rules.missingSuit) {
      h.phase = { t: 'dingque', picks: [null, null, null, null] };
      return;
    }
    this.beginTurn(h.dealer, 'live');
    if (this.rules.charleston && !this.evaluateTsumo(h.dealer)) charlestonStep(h);
  }

  /**
   * Set aside every bonus tile in the seat's hand, drawing replacements from the tail.
   * Returns false if the wall ran out (the hand has ended).
   */
  private replaceFlowers(seat: Seat): boolean {
    const h = this.hand;
    const p = h.players[seat]!;
    for (;;) {
      const bonus = p.hand.find(isBonusId);
      if (bonus === undefined) return true;
      removeTile(p.hand, bonus);
      p.flowers.push(bonus);
      if (p.drawn === bonus) p.drawn = null;
      this.emit({ type: 'flower', seat, tile: bonus });
      if (this.remainingLive() <= 0) {
        this.exhaustiveDraw();
        return false;
      }
      const t = this.takeTail();
      p.hand.push(t);
      p.drawn = t;
      this.emit({ type: 'draw', seat, tile: t, tail: true });
    }
  }

  private beginTurn(seat: Seat, source: 'live' | 'kan'): void {
    const h = this.hand;
    if (this.remainingLive() <= 0) {
      this.exhaustiveDraw();
      return;
    }
    const p = h.players[seat]!;
    if (this.rules.furiten === 'full') p.furitenTemp = false;
    const tile = source === 'live' ? this.takeHead() : this.takeTail();
    if (this.rules.wild !== undefined) h.kongRow = source === 'live' ? 0 : (h.kongRow ?? 0) + 1;
    p.hand.push(tile);
    p.drawn = tile;
    this.emit({ type: 'draw', seat, tile, tail: source === 'kan' });
    let draw: 'live' | 'kan' | 'flower' = source;
    if (isBonusId(tile) && !this.rules.cardHand) {
      if (!this.replaceFlowers(seat)) return;
      draw = 'flower';
    }
    h.phase = { t: 'turn', seat, afterCall: null, draw };
  }

  private revealPendingDora(): void {
    const h = this.hand;
    while (h.pendingDora > 0) {
      h.pendingDora--;
      if (h.doraRevealed >= 5) continue;
      h.doraRevealed++;
      this.emit({ type: 'dora', indicator: h.wall[doraPosition(h.wall.length, h.doraRevealed - 1, this.rules.kita)]! });
    }
  }

  private revealKanDora(immediate: boolean): void {
    if (!this.rules.kanDora) return;
    this.hand.pendingDora++;
    if (immediate) this.revealPendingDora();
  }

  // ───────────────────────────── options ─────────────────────────────

  private winContext(seat: Seat, tile: TileId, tsumo: boolean, from: Seat | null, extra: Partial<WinContext>): WinContext {
    const h = this.hand;
    const p = h.players[seat]!;
    const concealed = tsumo ? p.hand.slice() : [...p.hand, tile];
    const isDealer = seat === h.dealer;
    const riichi = !!p.riichi?.accepted || (!!p.riichi && tsumo);
    return {
      seat,
      tile,
      tsumo,
      from,
      concealed,
      melds: p.melds,
      flowers: p.flowers,
      seatWind: this.seatWind(seat),
      roundWind: h.roundWind,
      isDealer,
      riichi,
      doubleRiichi: riichi && !!p.riichi?.double,
      ippatsu: riichi && !!p.riichi?.ippatsu,
      ...(p.reveal ? { revealed: true } : {}),
      rinshan: false,
      flowerReplacement: false,
      chankan: false,
      haitei: false,
      houtei: false,
      lastCopy: !!this.rules.lastCopy && lastCopy(h.players, kindOf(tile), tile),
      afterKanDiscard: false,
      tenhou: tsumo && isDealer && h.discardCount === 0 && !h.interrupted,
      chiihou: tsumo && !isDealer && p.discards.length === 0 && !h.interrupted,
      renhou: false,
      doraIndicators: this.doraIndicators(),
      uraIndicators: this.rules.uraDora && riichi ? this.uraIndicators() : [],
      missingSuit: p.missingSuit,
      priorWins: h.wins.length,
      ...(h.wild === undefined ? {} : { wild: h.wild, kongRow: h.kongRow ?? 0, wildsThrown: wildsThrown(p.discards, h.wild) }),
      ...extra,
    };
  }

  /** What this seat's hand can win as, with the wild tile and its melds. */
  private formsFor(seat: Seat): HandForms {
    return handForms(this.rules, this.hand.wild, this.hand.players[seat]!.melds);
  }

  /** Waits of a seat's concealed hand (excluding the drawn tile if mid-turn). */
  waitsFor(seat: Seat, tiles?: TileId[]): Kind[] {
    const p = this.hand.players[seat]!;
    const rack = tiles ?? (p.drawn === null ? p.hand : p.hand.filter((t) => t !== p.drawn));
    if (this.variant.card) return this.variant.card.waits(rack, p.melds);
    const c = countIds(rack);
    const held = c.slice();
    for (const m of p.melds) for (const t of m.tiles) held[kindOf(t)]!++;
    for (const k of this.rules.excludedKinds ?? []) held[k] = 4;
    return waitsOf(c, this.formsFor(seat), held);
  }

  private isFuritenPermanent(seat: Seat): boolean {
    const p = this.hand.players[seat]!;
    if (this.rules.furiten !== 'full') return false;
    if (p.furitenRiichi) return true;
    const waits = this.waitsFor(seat);
    if (!waits.length) return false;
    const discarded = new Set(p.discards.map((d) => kindOf(d.tile)));
    return waits.some((k) => discarded.has(k));
  }

  /** Both the offer and settlement must distinguish a discard from a robbed declaration. */
  private ronContext(seat: Seat, tile: TileId, from: Seat, source: ClaimOptions['source'], afterKan: boolean): WinContext {
    const h = this.hand;
    const discard = source === 'discard';
    return this.winContext(seat, tile, false, from, {
      chankan: source === 'kakan' || source === 'ankan',
      houtei: discard && this.remainingLive() <= 0,
      afterKanDiscard: afterKan,
      renhou: discard && !h.interrupted && seat !== h.dealer && !h.players[seat]!.discards.length,
      openingDiscard: discard && !h.interrupted && from === h.dealer && h.discardCount === 1,
    });
  }

  /** Evaluate a ron for `seat` on `tile` (null if not a legal win). */
  private evaluateRon(seat: Seat, tile: TileId, from: Seat, source: ClaimOptions['source'], afterKan: boolean): WinEvaluation | null {
    const h = this.hand;
    const p = h.players[seat]!;
    if (p.won) return null;
    if (!this.rules.cardHand) {
      const c = countIds(p.hand);
      c[kindOf(tile)]!++;
      if (!isAgari(c, this.formsFor(seat))) return null;
    }
    if (this.rules.furiten !== 'none') {
      if (p.furitenTemp) return null;
      if (this.isFuritenPermanent(seat)) return null;
    }
    const ctx = this.ronContext(seat, tile, from, source, afterKan);
    if (source === 'ankan') {
      // Only thirteen orphans may rob a concealed kan.
      const ev = this.variant.evaluate(this.state, ctx);
      return ev && ev.valid && ev.extra?.['thirteenOrphans'] ? ev : null;
    }
    const ev = this.variant.evaluate(this.state, ctx);
    return ev && ev.valid ? ev : null;
  }

  private evaluateTsumo(seat: Seat): WinEvaluation | null {
    const h = this.hand;
    const ph = h.phase;
    const p = h.players[seat]!;
    if (ph.t !== 'turn' || p.drawn === null) return null;
    if (!this.rules.cardHand && !isAgari(countIds(p.hand), this.formsFor(seat))) return null;
    const ctx = this.winContext(seat, p.drawn, true, null, this.drawFlags(ph.draw));
    const ev = this.variant.evaluate(this.state, ctx);
    return ev && ev.valid ? ev : null;
  }

  /**
   * How a self-drawn winning tile arrived. With a dead wall, replacement tiles come from it and are
   * never "the last tile of the wall"; without one, every draw is from the same wall, so a
   * replacement that empties it is the last tile too.
   */
  private drawFlags(draw: 'live' | 'kan' | 'flower' | null): Pick<WinContext, 'rinshan' | 'flowerReplacement' | 'haitei'> {
    const last = this.remainingLive() <= 0;
    return {
      rinshan: draw === 'kan',
      flowerReplacement: draw === 'flower',
      haitei: last && (draw === 'live' || (draw !== null && (this.rules.deadWall === 0 || !!this.rules.lastReplacementCounts))),
    };
  }

  private turnOptions(seat: Seat): TurnOptions {
    const cached = this.optionCache.find((c) => c.key === `t${seat}`);
    if (cached) return cached.options as TurnOptions;
    const h = this.hand;
    const ph = h.phase as Extract<Phase, { t: 'turn' }>;
    const p = h.players[seat]!;
    const r = this.rules;
    const s = this.state;

    let discard = p.hand.slice();
    const locked = !!p.riichi || !!p.reveal;
    if (locked && p.drawn !== null) discard = [p.drawn];
    if (ph.afterCall) {
      const forb = ph.afterCall.forbidden;
      discard = discard.filter((t) => !forb.includes(kindOf(t)));
    }
    if (p.missingSuit !== null) {
      const missing = discard.filter((t) => kindOf(t) < 27 && suitOf(kindOf(t)) === p.missingSuit);
      if (missing.length) discard = missing;
    }

    const solo = soloKongKinds(r, h.wild);
    if (solo.length && this.remainingLive() > 0) {
      const rest = discard.filter((t) => !solo.includes(kindOf(t)));
      if (rest.length) discard = rest;
    }

    /** The discards that leave the hand one tile from complete. */
    const readyDiscards = (): TileId[] => {
      const tried = new Map<Kind, boolean>();
      return discard.filter((t) => {
        let ok = tried.get(kindOf(t));
        if (ok === undefined) {
          const rest = p.hand.slice();
          removeTile(rest, t);
          ok = this.waitsFor(seat, rest).length > 0;
          tried.set(kindOf(t), ok);
        }
        return ok;
      });
    };
    const closed = p.melds.every((m) => m.type === 'ankan');
    const canRiichi = r.riichi && !p.riichi && closed && !ph.afterCall && s.points[seat]! >= r.riichiCost && this.remainingLive() >= h.players.length;
    const riichi = canRiichi ? readyDiscards() : [];

    const tsumo = !ph.afterCall && this.evaluateTsumo(seat) !== null;

    const ankan: Kind[] = [];
    const kakan: TileId[] = [];
    const canKan = r.kan && !ph.afterCall && h.kans.length < r.maxKans && this.remainingLive() > 0;
    if (canKan) {
      const c = countIds(p.hand);
      for (let k = 0; k < 34; k++) {
        if (c[k]! < 4 || k === h.wild || solo.includes(k)) continue;
        if (p.missingSuit !== null && k < 27 && suitOf(k) === p.missingSuit) continue;
        if (locked) {
          if (p.drawn === null || kindOf(p.drawn) !== k) continue;
          if (!this.lockedKanKeepsWaits(seat, k)) continue;
        }
        ankan.push(k);
      }
      if (!p.riichi) {
        for (const m of p.melds) {
          if (m.type !== 'pon') continue;
          const k = kindOf(m.tiles[0]!);
          // a hand laid open keeps its tiles: only the one just drawn may join a pung
          const t = p.reveal ? (p.drawn !== null && kindOf(p.drawn) === k ? p.drawn : undefined) : p.hand.find((x) => kindOf(x) === k);
          if (t !== undefined) kakan.push(t);
        }
      }
    }

    let kyuushu = false;
    if (r.abortiveDraws && !h.interrupted && p.discards.length === 0 && p.drawn !== null) {
      const c = countIds(p.hand);
      kyuushu = YAOCHU_KINDS.filter((k) => c[k]! > 0).length >= 9;
    }

    const res: TurnOptions = { kind: 'turn', discard, riichi, tsumo, ankan, kakan, kyuushu };
    if (r.reveal) res.reveal = !p.reveal && this.remainingLive() >= r.reveal.minWall ? readyDiscards() : [];
    if (r.cardHand) res.redeem = redemptionOptions(h, seat);
    if (r.kita && p.drawn !== null && !ph.afterCall && this.remainingLive() > 0 && !this.fourKansAbort()) {
      res.kita = p.hand.filter((t) => kindOf(t) === NORTH && (!p.riichi || t === p.drawn));
    }
    if (solo.length && this.remainingLive() > 0) res.kita = p.hand.filter((t) => solo.includes(kindOf(t)));
    this.optionCache.push({ key: `t${seat}`, options: res });
    return res;
  }

  /**
   * With a locked hand, a kan is allowed only if it leaves the waits as they are. In riichi it may
   * not change the hand's reading either. `k` is the kind drawn, or discarded by another player.
   */
  private lockedKanKeepsWaits(seat: Seat, k: Kind): boolean {
    const p = this.hand.players[seat]!;
    const before = p.hand.filter((t) => t !== p.drawn);
    const waitsBefore = this.waitsFor(seat, before);
    const after = p.hand.filter((t) => kindOf(t) !== k);
    const c = countIds(after);
    // All four copies of this kan and any previous kans remain in the hand.
    const held = countIds(p.hand);
    held[k] = 4;
    for (const m of p.melds) for (const t of m.tiles) held[kindOf(t)]!++;
    for (const kind of this.rules.excludedKinds ?? []) held[kind] = 4;
    const waitsAfter = waitsOf(c, this.rules.forms, held);
    if (waitsBefore.length !== waitsAfter.length || waitsBefore.some((w, i) => w !== waitsAfter[i])) return false;
    if (!p.riichi) return true;
    // every winning reading must use the three tiles as a set
    for (const w of waitsBefore) {
      const cc = countIds(before);
      cc[w]!++;
      for (const d of decompose(cc)) {
        if (!d.blocks.some((b) => b.type === 'set' && b.kind === k)) return false;
      }
    }
    return true;
  }

  /** A fourth kan shared by several players leaves just a last chance to win. */
  fourKansAbort(): boolean {
    const { kans } = this.hand;
    return this.rules.abortiveDraws && kans.length >= 4 && kans.some((s) => s !== kans[0]);
  }

  private claimOptions(seat: Seat, from: Seat, tile: TileId, source: ClaimOptions['source'], afterKan: boolean): ClaimOptions | null {
    const h = this.hand;
    const p = h.players[seat]!;
    if (p.won) return null;
    const r = this.rules;
    const k = kindOf(tile);
    // nobody can claim a wild tile, and none can be used to make a call
    if (k === h.wild || soloKongKinds(r, h.wild).includes(k)) return null;
    const quiet = !!r.wildStopsCalls && h.players.some((q, s) => s !== seat && wildsThrown(q.discards, h.wild) > 0);
    const ron = this.evaluateRon(seat, tile, from, source, afterKan) !== null;
    const res: ClaimOptions = { kind: 'claim', tile, from, source, ron, pon: [], minkan: false, chi: [] };
    if (this.variant.card) {
      if (this.remainingLive() > 0) res.expose = this.variant.card.exposures(p.hand, p.melds, tile);
      return ron || res.expose?.length ? res : null;
    }
    if (source === 'discard' && !quiet && !p.riichi && this.remainingLive() > 0 && !this.fourKansAbort()) {
      const missing = p.missingSuit !== null && k < 27 && suitOf(k) === p.missingSuit;
      const same = p.hand.filter((t) => kindOf(t) === k);
      if (r.pon && same.length >= 2 && !missing && !p.reveal) {
        for (const pair of tileChoices(p.hand, [k, k], r.redFives)) {
          if (this.hasLegalDiscardAfterCall(p, pair, kuikaeForbidden(r, 'pon', k, pair))) res.pon.push(pair as [TileId, TileId]);
        }
      }
      if (r.kan && same.length >= 3 && !missing && h.kans.length < r.maxKans) res.minkan = !p.reveal || this.lockedKanKeepsWaits(seat, k);
      if (r.chi && !p.reveal && k < 27 && seat === (from + 1) % h.players.length) {
        const n = k % 9;
        const shapes: Kind[][] = [];
        if (n >= 2) shapes.push([k - 2, k - 1]);
        if (n >= 1 && n <= 7) shapes.push([k - 1, k + 1]);
        if (n <= 6) shapes.push([k + 1, k + 2]);
        for (const shape of shapes) {
          if (h.wild !== undefined && shape.includes(h.wild)) continue;
          for (const pair of tileChoices(p.hand, shape, r.redFives)) {
            if (this.hasLegalDiscardAfterCall(p, pair, kuikaeForbidden(r, 'chi', k, pair))) res.chi.push(pair as [TileId, TileId]);
          }
        }
      }
    }
    if (!res.ron && !res.pon.length && !res.minkan && !res.chi.length) return null;
    return res;
  }

  private hasLegalDiscardAfterCall(p: PlayerState, used: TileId[], forbidden: Kind[]): boolean {
    const rest = p.hand.filter((t) => !used.includes(t));
    return rest.some((t) => !forbidden.includes(kindOf(t)));
  }

  // ───────────────────────────── validation & dispatch ─────────────────────────────

  private validate(seat: Seat, a: Action, o: Options): void {
    const fail = (why: string): never => {
      throw new IllegalActionError(`seat ${seat}: ${a.type} not allowed (${why})`);
    };
    const sameSet = (x: readonly TileId[], y: readonly TileId[]) => x.length === y.length && [...x].sort().join() === [...y].sort().join();
    switch (o.kind) {
      case 'turn':
        switch (a.type) {
          case 'discard':
            if (a.riichi) {
              if (!o.riichi.includes(a.tile)) fail('riichi discard');
            } else if (a.reveal) {
              if (!o.reveal?.includes(a.tile)) fail('reveal');
            } else if (!o.discard.includes(a.tile)) fail('discard');
            return;
          case 'tsumo':
            if (!o.tsumo) fail('not a winning hand');
            return;
          case 'ankan':
            if (!o.ankan.includes(a.kind)) fail('ankan');
            return;
          case 'kakan':
            if (!o.kakan.includes(a.tile)) fail('kakan');
            return;
          case 'redeem':
            if (!o.redeem?.some(({ tile, joker }) => tile === a.tile && joker === a.joker)) fail('joker swap');
            return;
          case 'kita':
            if (!o.kita?.includes(a.tile)) fail('kita');
            return;
          case 'kyuushu':
            if (!o.kyuushu) fail('kyuushu');
            return;
          default:
            fail('not a turn action');
        }
        return;
      case 'claim':
        switch (a.type) {
          case 'pass':
            return;
          case 'ron':
            if (!o.ron) fail('no ron');
            return;
          case 'pon':
            if (!o.pon.some((p) => sameSet(p, a.tiles))) fail('pon');
            return;
          case 'expose':
            if (!o.expose?.some((p) => sameSet(p, a.tiles))) fail('exposure');
            return;
          case 'chi':
            if (!o.chi.some((p) => sameSet(p, a.tiles))) fail('chi');
            return;
          case 'minkan':
            if (!o.minkan) fail('minkan');
            return;
          default:
            fail('not a claim action');
        }
        return;
      case 'exchange': {
        if (a.type !== 'exchange') return fail('expected exchange');
        const tiles = a.tiles;
        const hand = this.hand.players[seat]!.hand;
        if (o.charleston) {
          if (!validPass(o, a, hand)) fail('Charleston');
          return;
        }
        if (a.count !== undefined) fail('unexpected count');
        if (tiles.length !== 3 || new Set(tiles).size !== 3 || !tiles.every((t) => hand.includes(t))) fail('tiles');
        const suits = new Set(tiles.map((t) => suitOf(kindOf(t))));
        if (suits.size !== 1) fail('exchange tiles must share a suit');
        return;
      }
      case 'dingque':
        if (a.type !== 'dingque' || ![0, 1, 2].includes(a.suit)) fail('expected suit 0..2');
        return;
      case 'continue':
        if (a.type !== 'continue') fail('expected continue');
        return;
    }
  }

  private dispatch(seat: Seat, a: Action, o: Options): void {
    const h = this.hand;
    switch (a.type) {
      case 'discard':
        return this.doDiscard(seat, a.tile, !!a.riichi, !!a.reveal);
      case 'tsumo': {
        const p = h.players[seat]!;
        return this.declareWins([{ seat, from: null, tile: p.drawn!, tsumo: true }], null);
      }
      case 'ankan':
        return this.doAnkan(seat, a.kind);
      case 'kakan':
        return this.doKakan(seat, a.tile);
      case 'redeem':
        this.emit(redeem(h, seat, a));
        return;
      case 'kita':
        return this.doKita(seat, a.tile);
      case 'kyuushu':
        return this.abort('kyuushu', [seat]);
      case 'ron':
      case 'pon':
      case 'expose':
      case 'chi':
      case 'minkan':
      case 'pass': {
        const ph = h.phase as Extract<Phase, { t: 'claim' }>;
        ph.responses[seat] = structuredClone(a);
        if (ph.options.every((opt, s) => !opt || ph.responses[s])) this.resolveClaims();
        return;
      }
      case 'exchange': {
        const ph = h.phase as Extract<Phase, { t: 'exchange' }>;
        if (ph.charleston) {
          const event = commitPass(h, ph, seat, a, this.rng);
          if (event) this.emit(event);
          return;
        }
        ph.picks[seat] = a.tiles.slice();
        if (ph.picks.every((x) => x)) this.finishExchange();
        return;
      }
      case 'dingque': {
        const ph = h.phase as Extract<Phase, { t: 'dingque' }>;
        ph.picks[seat] = a.suit;
        if (ph.picks.every((x) => x !== null)) this.finishDingque();
        return;
      }
      case 'continue': {
        const ph = h.phase as Extract<Phase, { t: 'handEnd' }>;
        ph.acks[seat] = true;
        if (ph.acks.every(Boolean)) this.nextHand();
        return;
      }
    }
    void o;
  }

  // ───────────────────────────── setup phases ─────────────────────────────

  private finishExchange(): void {
    const h = this.hand;
    const ph = h.phase as Extract<Phase, { t: 'exchange' }>;
    const direction = (this.rng.int(3) + 1) as 1 | 2 | 3;
    const given = ph.picks.map((x) => x!.slice());
    const received: TileId[][] = [[], [], [], []];
    for (let s = 0; s < 4; s++) {
      const p = h.players[s]!;
      for (const t of given[s]!) removeTile(p.hand, t);
      received[(s + direction) % 4] = given[s]!;
    }
    for (let s = 0; s < 4; s++) h.players[s]!.hand.push(...received[s]!);
    this.emit({ type: 'exchangeDone', direction, given, received });
    if (this.rules.missingSuit) {
      h.phase = { t: 'dingque', picks: [null, null, null, null] };
      return;
    }
    this.beginTurn(h.dealer, 'live');
  }

  private finishDingque(): void {
    const h = this.hand;
    const ph = h.phase as Extract<Phase, { t: 'dingque' }>;
    ph.picks.forEach((suit, s) => (h.players[s]!.missingSuit = suit));
    this.emit({ type: 'dingque', suits: ph.picks.map((x) => x!) });
    this.beginTurn(h.dealer, 'live');
  }

  // ───────────────────────────── turn actions ─────────────────────────────

  private doDiscard(seat: Seat, tile: TileId, riichi: boolean, reveal: boolean): void {
    const h = this.hand;
    const ph = h.phase as Extract<Phase, { t: 'turn' }>;
    const p = h.players[seat]!;
    removeTile(p.hand, tile);
    const tsumogiri = tile === p.drawn;
    p.drawn = null;
    if (p.riichi?.accepted) p.riichi.ippatsu = false;
    if (riichi) {
      p.riichi = { discardIndex: p.discards.length, double: !h.interrupted && p.discards.length === 0, ippatsu: false, accepted: false };
    }
    // the hand lies open from this moment, whether or not somebody wins on the discard
    if (reveal) p.reveal = { discardIndex: p.discards.length };
    p.discards.push({ tile, tsumogiri, riichi, claimed: false, seq: h.discardCount });
    p.furitenTemp = false;
    delete h.kanStreak;
    h.discardCount++;
    if (!h.interrupted && h.discardCount <= h.players.length) h.firstWinds.push(kindOf(tile));
    this.emit({ type: 'discard', seat, tile, tsumogiri, riichi, ...(reveal ? { reveal: sortTiles(p.hand.slice()) } : {}) });
    this.revealPendingDora();
    this.openClaims(seat, tile, 'discard', ph.draw === 'kan');
  }

  private openClaims(from: Seat, tile: TileId, source: ClaimOptions['source'], afterKan: boolean, kan?: { seat: Seat; type: 'kakan' | 'ankan'; meldIndex: number }): void {
    const h = this.hand;
    const options = h.players.map((_, s) => (s === from ? null : this.claimOptions(s, from, tile, source, afterKan)));
    if (options.every((o) => !o)) {
      this.updateFuritenAfterPass(from, tile, source, options, []);
      if (kan) this.completeKan(kan);
      else if (source === 'kita') this.completeKita(from);
      else this.afterDiscardPassed(from);
      return;
    }
    h.phase = { t: 'claim', from, tile, source, afterKan, options, responses: options.map(() => null), ...(kan ? { kan } : {}) };
  }

  /**
   * Full furiten includes a discarded tile that completes the hand even without a yaku.
   * Other pass restrictions and robbing a kan require an actual chance to win.
   */
  private updateFuritenAfterPass(from: Seat, tile: TileId, source: ClaimOptions['source'], options: (ClaimOptions | null)[], winners: Seat[]): void {
    if (this.rules.furiten === 'none') return;
    for (let s = 0; s < options.length; s++) {
      if (s === from || winners.includes(s)) continue;
      const p = this.hand.players[s]!;
      if (p.won || p.furitenRiichi || p.furitenTemp) continue;
      if (!options[s]?.ron) {
        if (this.rules.furiten !== 'full' || source !== 'discard' || p.riichi) continue;
        // Only this discard matters. Avoid enumerating all 34 waits for every player.
        const c = countIds(p.hand);
        c[kindOf(tile)]!++;
        if (!isAgari(c, this.formsFor(s))) continue;
      }
      p.furitenTemp = true;
      if (p.riichi && this.rules.furiten === 'full') p.furitenRiichi = true;
    }
  }

  private resolveClaims(): void {
    const h = this.hand;
    const ph = h.phase as Extract<Phase, { t: 'claim' }>;
    const order = h.players.map((_, i) => (ph.from + i) % h.players.length).slice(1);
    let rons = order.filter((s) => ph.responses[s]?.type === 'ron');
    this.updateFuritenAfterPass(ph.from, ph.tile, ph.source, ph.options, rons);

    if (rons.length) {
      // `rons` is in turn order from the discarder, so slicing keeps the closest claimants (atamahane).
      if (this.rules.multiWin === 'headBump') rons = rons.slice(0, 1);
      else if (this.rules.multiWin === 'upToTwo' && rons.length >= 3) {
        if (this.rules.tripleRonAbort) return this.abort('sanchahou', rons);
        rons = rons.slice(0, 2);
      }
      if (ph.kan) this.revertKan(ph.kan);
      if (ph.source === 'kita') h.players[ph.from]!.flowers.pop();
      return this.declareWins(
        rons.map((s) => ({ seat: s, from: ph.from, tile: ph.tile, tsumo: false })),
        { source: ph.source, afterKan: ph.afterKan },
      );
    }

    if (ph.kan) return this.completeKan(ph.kan);
    if (ph.source === 'kita') return this.completeKita(ph.from);

    for (const s of order) {
      const r = ph.responses[s];
      if (r?.type === 'pon' || r?.type === 'minkan' || r?.type === 'expose') return this.doCall(s, r, ph.from, ph.tile);
    }
    for (const s of order) {
      const r = ph.responses[s];
      if (r?.type === 'chi') return this.doCall(s, r, ph.from, ph.tile);
    }
    this.afterDiscardPassed(ph.from);
  }

  private afterDiscardPassed(from: Seat): void {
    const h = this.hand;
    const s = this.state;
    this.acceptRiichi(from);
    if (this.rules.abortiveDraws) {
      const fw = h.firstWinds;
      if (!h.interrupted && h.discardCount === 4 && fw.length === 4 && fw[0]! >= 27 && fw[0]! <= 30 && fw.every((k) => k === fw[0])) {
        return this.abort('suufon', []);
      }
      if (h.players.length === 4 && h.players.every((x) => x.riichi?.accepted)) return this.abort('suucha', []);
      if (this.fourKansAbort()) return this.abort('suukaikan', []);
    }
    if (this.remainingLive() <= 0) return this.exhaustiveDraw();
    this.beginTurn(this.nextActive(from), 'live');
  }

  /**
   * A riichi declaration stands once nobody has won on the declaring discard: the deposit is paid
   * and the hand is locked. A call on that discard does not undo it (it only costs the ippatsu
   * chance, which `breakIppatsu` clears).
   */
  private acceptRiichi(seat: Seat): void {
    const s = this.state;
    const p = this.hand.players[seat]!;
    if (!p.riichi || p.riichi.accepted) return;
    p.riichi.accepted = true;
    p.riichi.ippatsu = true;
    s.points[seat]! -= this.rules.riichiCost;
    s.pot += this.rules.riichiCost;
    this.emit({ type: 'riichi', seat, points: s.points.slice(), pot: s.pot });
  }

  private breakIppatsu(): void {
    for (const p of this.hand.players) if (p.riichi) p.riichi.ippatsu = false;
  }

  private doCall(seat: Seat, a: Extract<Action, { type: 'minkan' | 'pon' | 'chi' | 'expose' }>, from: Seat, tile: TileId): void {
    const h = this.hand;
    const p = h.players[seat]!;
    const k = kindOf(tile);
    let own: TileId[];
    if (a.type === 'minkan') own = p.hand.filter((t) => kindOf(t) === k).slice(0, 3);
    else own = a.tiles.slice();
    for (const t of own) removeTile(p.hand, t);
    const type = a.type;
    const tiles = [...own, tile].sort((x, y) => x - y);
    const meld: Meld = { type, tiles, called: tile, from };
    p.melds.push(meld);
    if (this.rules.furiten === 'full') p.furitenTemp = false;
    h.players[from]!.discards.at(-1)!.claimed = true;
    this.acceptRiichi(from);
    h.interrupted = true;
    this.breakIppatsu();
    this.emit({ type: 'call', seat, meld });
    if (type === 'minkan') {
      this.revealPendingDora();
      h.kans.push(seat);
      if (h.kongRow) h.kongRow = 0;
      this.revealKanDora(false);
      this.payKan(seat, meld);
      this.beginTurn(seat, 'kan');
      return;
    }
    delete h.kongRow;
    const forbidden = type === 'expose' ? [] : kuikaeForbidden(this.rules, type, k, own);
    h.phase = { t: 'turn', seat, afterCall: { type, forbidden }, draw: null };
  }

  private doKita(seat: Seat, tile: TileId): void {
    const p = this.hand.players[seat]!;
    removeTile(p.hand, tile);
    p.drawn = null;
    p.flowers.push(tile);
    this.revealPendingDora();
    this.emit({ type: 'kita', seat, tile });
    if (this.rules.soloKongs) this.completeKita(seat);
    else this.openClaims(seat, tile, 'kita', false);
  }

  private completeKita(seat: Seat): void {
    // An extracted North does not open the hand or reveal a kan indicator. Its replacement,
    // like a kan draw, comes from the reserve and qualifies for rinshan.
    this.hand.interrupted = true;
    this.breakIppatsu();
    this.beginTurn(seat, 'kan');
  }

  private doAnkan(seat: Seat, kind: Kind): void {
    const h = this.hand;
    const p = h.players[seat]!;
    const tiles = p.hand.filter((t) => kindOf(t) === kind);
    for (const t of tiles) removeTile(p.hand, t);
    p.drawn = null;
    const meld: Meld = { type: 'ankan', tiles: tiles.sort((x, y) => x - y) };
    p.melds.push(meld);
    h.interrupted = true;
    this.revealPendingDora();
    h.kans.push(seat);
    this.emit({ type: 'kan', seat, meld, ...(this.rules.hiddenKongs ? { hidden: true } : {}) });
    const kan = { seat, type: 'ankan' as const, meldIndex: p.melds.length - 1 };
    if (this.rules.kokushiRobsAnkan) this.openClaims(seat, tiles[0]!, 'ankan', false, kan);
    else this.completeKan(kan);
  }

  private doKakan(seat: Seat, tile: TileId): void {
    const h = this.hand;
    const p = h.players[seat]!;
    const k = kindOf(tile);
    const idx = p.melds.findIndex((m) => m.type === 'pon' && kindOf(m.tiles[0]!) === k);
    const m = p.melds[idx]!;
    removeTile(p.hand, tile);
    p.drawn = null;
    m.type = 'kakan';
    m.added = tile;
    m.tiles = [...m.tiles, tile];
    h.interrupted = true;
    this.revealPendingDora();
    h.kans.push(seat);
    this.emit({ type: 'kan', seat, meld: m });
    this.openClaims(seat, tile, 'kakan', false, { seat, type: 'kakan', meldIndex: idx });
  }

  private completeKan(kan: { seat: Seat; type: 'kakan' | 'ankan'; meldIndex: number }): void {
    const p = this.hand.players[kan.seat]!;
    // Robbing a kan interrupts its declaration before it can cancel ippatsu.
    this.breakIppatsu();
    this.revealKanDora(kan.type === 'ankan');
    this.payKan(kan.seat, p.melds[kan.meldIndex]!);
    this.beginTurn(kan.seat, 'kan');
  }

  /** Undo a kan that was robbed. The robbed tile goes to the winner(s). */
  private revertKan(kan: { seat: Seat; type: 'kakan' | 'ankan'; meldIndex: number }): void {
    const h = this.hand;
    const p = h.players[kan.seat]!;
    const m = p.melds[kan.meldIndex]!;
    h.kans.pop();
    if (kan.type === 'kakan') {
      m.type = 'pon';
      m.tiles = m.tiles.filter((t) => t !== m.added);
      delete m.added;
    } else {
      p.melds.splice(kan.meldIndex, 1);
      p.hand.push(...m.tiles.slice(1));
    }
  }

  private payKan(seat: Seat, meld: Meld): void {
    if (!this.variant.kanTransfers) return;
    this.hand.kanStreak = (this.hand.kanStreak ?? 0) + 1;
    const scored = this.variant.kanTransfers(this.state, seat, meld);
    if (!scored.length) return;
    this.hand.transfers.push(...scored);
    this.emit({ type: 'payment', transfers: this.pay(scored), points: this.state.points.slice(), reason: 'kan' });
  }

  // ───────────────────────────── endings ─────────────────────────────

  private declareWins(
    wins: { seat: Seat; from: Seat | null; tile: TileId; tsumo: boolean }[],
    ron: { source: ClaimOptions['source']; afterKan: boolean } | null,
  ): void {
    const h = this.hand;
    const s = this.state;
    const records: WinRecord[] = [];
    const ph = h.phase as Extract<Phase, { t: 'turn' } | { t: 'claim' }>;
    // A win on the replacement tile of an exposed or added kan: that kan's dora indicator, due
    // after the discard that never came, is turned over now and counts.
    if (wins[0]!.tsumo) this.revealPendingDora();
    for (let i = 0; i < wins.length; i++) {
      const w = wins[i]!;
      const p = h.players[w.seat]!;
      const ctx = w.tsumo
        ? this.winContext(w.seat, w.tile, true, null, this.drawFlags(ph.t === 'turn' ? ph.draw : null))
        : this.ronContext(w.seat, w.tile, w.from!, ron!.source, ron!.afterKan);
      const evaluation = this.variant.evaluate(s, ctx);
      if (!evaluation || !evaluation.valid) throw new Error('declared win does not evaluate');
      const transfers = this.pay(this.variant.winTransfers(s, { seat: w.seat, from: w.from, tsumo: w.tsumo, evaluation }, i, wins.length));
      const record: WinRecord = {
        seat: w.seat,
        from: w.from,
        tile: w.tile,
        tsumo: w.tsumo,
        ...(ctx.chankan ? { robbedKong: true } : {}),
        ...(ron?.source === 'kita' ? { robbedKita: true } : {}),
        evaluation,
        ...(ctx.wild === undefined ? {} : { wild: ctx.wild }),
        hand: ctx.concealed.slice(),
        melds: structuredClone(p.melds),
        flowers: p.flowers.slice(),
        doraIndicators: ctx.doraIndicators,
        uraIndicators: ctx.uraIndicators,
        transfers,
      };
      records.push(record);
      h.wins.push(record);
      this.emit({ type: 'win', win: record, points: s.points.slice() });
    }
    if (!wins[0]!.tsumo && ron?.source === 'discard') {
      const d = h.players[wins[0]!.from!]!.discards.at(-1);
      if (d) d.claimed = true;
    }

    if (!this.rules.bloodyBattle) return this.endHand('win', {
      reveal: this.rules.scoreAllHands ? [0, 1, 2, 3] : [],
    });

    // Bloody battle: winners leave; play continues among the rest.
    for (const w of wins) {
      const p = h.players[w.seat]!;
      p.won = true;
      if (!w.tsumo) p.hand.push(w.tile);
      p.drawn = null;
    }
    if (this.activeSeats().length <= 1) return this.endHand('win', {});
    const last = wins.at(-1)!.seat;
    if (this.remainingLive() <= 0) return this.exhaustiveDraw();
    this.beginTurn(this.nextActive(last), 'live');
  }

  private exhaustiveDraw(): void {
    const settlement = this.variant.exhaustiveDraw(this.state);
    this.endHand('exhaustive', {
      transfers: this.pay(settlement.transfers),
      notes: settlement.notes,
      tenpai: settlement.tenpai,
      reveal: settlement.reveal,
      dealerRepeats: settlement.dealerRepeats,
    });
  }

  private abort(reason: AbortiveReason, reveal: Seat[]): void {
    this.endHand('abortive', { abortive: reason, reveal, dealerRepeats: true });
  }

  private endHand(
    kind: HandResult['kind'],
    x: {
      abortive?: AbortiveReason;
      transfers?: Transfer[];
      notes?: HandResult['notes'];
      tenpai?: Seat[];
      reveal?: Seat[];
      dealerRepeats?: boolean;
    },
  ): void {
    const h = this.hand;
    const s = this.state;
    const result: HandResult = {
      kind,
      wins: h.wins,
      ...(x.abortive ? { abortive: x.abortive } : {}),
      tenpai: x.tenpai ?? [],
      revealed: h.players.flatMap((p, seat) => {
        const win = h.wins.find((w) => w.seat === seat);
        if (!win && !p.reveal && !x.reveal?.includes(seat)) return [];
        return [{ seat, tiles: sortTiles(p.hand.filter((t) => t !== win?.tile)) }];
      }),
      transfers: x.transfers ?? [],
      ...(h.transfers.length ? { kongPayments: this.staked(h.transfers) } : {}),
      notes: x.notes ?? [],
      deltas: s.points.map((p, i) => p - h.startPoints[i]!),
      points: s.points.slice(),
      dealerRepeats: x.dealerRepeats ?? this.variant.dealerRepeatsAfterWin?.(s) ?? h.wins.some((w) => w.seat === h.dealer),
    };
    s.lastResult = result;
    h.phase = { t: 'handEnd', acks: h.players.map(() => false) };
    this.emit({ type: 'handEnd', result });
  }

  private nextHand(): void {
    const s = this.state;
    const broke = !!this.rules.bust && s.points.some((p) => p < 0);
    const over = broke || this.variant.advance(s, s.lastResult!).over;
    s.handsPlayed++;
    if (over) {
      s.over = true;
      s.standings = this.variant.standings(s);
      this.hand.phase = { t: 'gameEnd' };
      this.emit({ type: 'gameEnd', standings: s.standings });
      return;
    }
    this.startHand();
  }
}

export function defaultsOf(v: Variant): Record<string, boolean | number | string> {
  const o: Record<string, boolean | number | string> = {};
  for (const d of v.optionDefs) o[d.key] = d.default;
  return o;
}

/** Dora count helper shared by variants that use dora. */
export function countDora(tiles: TileId[], indicators: TileId[], kita = false): number {
  let n = 0;
  for (const ind of indicators) {
    const d = doraFromIndicator(kindOf(ind), kita);
    for (const t of tiles) if (t < 136 && kindOf(t) === d) n++;
  }
  return n;
}

/** The first indicator follows four replacement draws, or eight when North can be extracted. */
export function doraPosition(wallSize: number, index: number, kita = false): number {
  return wallSize - (kita ? 10 : 6) - 2 * index;
}

export { isYaochu };

/**
 * Ring position of the k-th replacement draw: from the far end of the wall, top tile of each stack
 * first (riichi rinshan order). Shared with clients so they can render the wall.
 */
export function tailPosition(wallSize: number, k: number): number {
  const stacks = wallSize / 2;
  const stack = stacks - 1 - Math.floor(k / 2);
  return 2 * stack + (k % 2);
}
