/**
 * Mahjong bot. Decides from a PlayerView only — never from hidden state — so the same bot can fill
 * seats on the server or run in the browser.
 *
 * Strategy: enumerate target plans for the variant (free hand, flushes, all pungs, seven pairs,
 * tanyao...), score each by estimated win chance × value, and pick discards that minimise shanten
 * toward the best plan while maximising live tile acceptance. Against threats (riichi, big open
 * hands) it weighs push vs fold and uses genbutsu/suji/kabe-based danger to choose safer tiles.
 */
import {
  CHUN,
  countIds,
  doraFromIndicator,
  drawOutlook,
  EYES,
  formsOf,
  getVariant,
  hkTableValue,
  isRedId,
  isSimple,
  isYaochu,
  kindOf,
  kuikaeForbidden,
  NORTH,
  shanten,
  shantenKnitted,
  shantenOrphans,
  soloKongKinds,
  suitOf,
  tableDoubles,
  previewWin,
  waitOutlook,
  waitsOf,
  type Action,
  type ClaimOptions,
  type Kind,
  type Meld,
  type PlayerView,
  type TileId,
  type TurnOptions,
  type VariantId,
} from '@mahjong/engine';
import { americanMove } from './american.ts';
import { ALL_KINDS, kindsWhere, meldsCompatible, openWaits, planShanten, planUkeire, readyChance, rulesOf, seenCounts, winChance, yakuhaiKinds, type Plan, type PlanShape, type Seen } from './analysis.ts';
import { assessThreats, totalDanger, type Threat } from './danger.ts';
import { lapses, wobble, type Persona } from './personas.ts';

export type Random = () => number;

/** Stands in where a question is about the hand, not about anyone's temperament. */
const NEUTRAL: Persona = { id: 'neutral', name: '', title: '', portrait: '', blurb: '', skill: 1, aggression: 0.5, calls: 0.5, defense: 0.5, riichi: 0.5 };

interface Ctx {
  view: PlayerView;
  seat: number;
  persona: Persona;
  seen: Seen;
  /** Every tile not in view: the wall and the other hands. */
  unseenTotal: number;
  threats: Threat[];
  /** Waits of opponents' open hands: thrown only when there is nothing else to throw. */
  barred: ReadonlySet<Kind>;
  rand: Random;
  tilesLeft: number;
  /** Filled in by the decision functions for `explain`. */
  why?: Why;
}

/** What a decision rested on, kept so the coach can explain the move the bot actually made. */
interface Why {
  /** The hand as it stood (claims only). */
  before: Eval | null;
  /** The hand the chosen action leads to; for a pass, the best call that was turned down. */
  after: Eval | null;
  /** 0 (playing only for the win) to 1 (playing only for safety). */
  fold: number;
  /** The discard is not the one the hand alone would choose: safety decided it. */
  defensive: boolean;
}

/**
 * Where only a few kinds of hand can win, a hand's good and bad discards are worth very different
 * amounts, and the same error seldom changes the choice. These keep a level equally hard at every
 * table. (Tuned with `bun run levels`.)
 */
const MISREAD_SCALE: Partial<Record<VariantId, number>> = { shanghai: 1.7, sichuan: 1.8, kawuxing: 0.7 };

/** How far off this player's judgement of a hand is, as a factor. Exactly 1 at full skill, with no dice rolled. */
function misjudge(ctx: Ctx): number {
  const misread = lapses(ctx.persona.skill).misread * (MISREAD_SCALE[ctx.view.variant] ?? 1);
  return misread > 0 ? Math.exp(misread * wobble(ctx.rand)) : 1;
}

/** A call or a riichi that this player does not even notice. */
function overlooks(ctx: Ctx): boolean {
  const { overlook } = lapses(ctx.persona.skill);
  return overlook > 0 && ctx.rand() < overlook;
}

function myMelds(ctx: Ctx): Meld[] {
  return ctx.view.players[ctx.seat]!.melds;
}

function doraCount(view: PlayerView, tiles: TileId[]): number {
  let n = 0;
  const doraKinds = view.doraIndicators.map((i) => doraFromIndicator(kindOf(i), view.players.length === 3));
  for (const t of tiles) {
    if (t < 0 || t >= 136) continue;
    for (const d of doraKinds) if (kindOf(t) === d) n++;
    if (view.config.opts['redFives'] && isRedId(t, true)) n++;
  }
  return n;
}

// ───────────────────────────── plans per variant ─────────────────────────────

const TERMINALS_AND_HONORS = kindsWhere(isYaochu);
const SIMPLES = kindsWhere(isSimple);

function plansFor(ctx: Ctx, melds: Meld[], concealed: number[], tiles: readonly TileId[]): Plan[] {
  const { view, seat } = ctx;
  const opts = view.config.opts;
  const me = view.players[seat]!;
  const rules = rulesOf(view);
  const closed = melds.every((m) => m.type === 'ankan');
  const missing = me.missingSuit;
  const usableSuit = (s: number) => missing === null || s !== missing;
  const honorsOk = rules.honors;
  const plans: Plan[] = [];
  const suits = [0, 1, 2].filter(usableSuit);
  const flush = (s: number) => kindsWhere((k) => (k >= 27 ? honorsOk : suitOf(k) === s));
  const pure = (s: number) => kindsWhere((k) => k < 27 && suitOf(k) === s);
  const base = kindsWhere((k) => (k >= 27 ? honorsOk : usableSuit(suitOf(k))));
  const meldKinds = melds.filter((m) => m.type !== 'chi').map((m) => kindOf(m.tiles[0]!));
  const yakuhai = yakuhaiKinds(view, seat);
  // A wind that is both seat and round wind counts twice at tables that score both.
  const valueSets = yakuhai.filter((k) => meldKinds.includes(k) || concealed[k]! >= 3).length;

  switch (view.variant) {
    case 'sanma':
    case 'riichi': {
      // Only count tiles retained after the proposed call and discard.
      const dora = doraCount(view, [...tiles, ...melds.flatMap((m) => m.tiles)]);
      const doraMul = 1 + 0.55 * (dora + (rules.kita ? me.flowers.length : 0));
      const hasYakuhaiSet = valueSets > 0;
      const yakuhaiPair = yakuhai.some((k) => concealed[k]! >= 2);
      if (closed) plans.push({ id: 'free', label: 'Riichi hand', shape: 'standard', allowed: ALL_KINDS, value: 3400 * doraMul });
      else if (hasYakuhaiSet) plans.push({ id: 'free', label: 'Value tiles', shape: 'standard', allowed: ALL_KINDS, value: 2000 * doraMul });
      else if (yakuhaiPair) plans.push({ id: 'yakuhai', label: 'Value pair', shape: 'standard', allowed: ALL_KINDS, value: 1500 * doraMul });
      if (closed || opts['kuitan']) plans.push({ id: 'tanyao', label: 'All Simples', shape: 'standard', allowed: SIMPLES, value: (closed ? 3900 : 1500) * doraMul });
      for (const s of suits) {
        plans.push({ id: `flush${s}`, label: 'Half Flush', shape: 'standard', allowed: flush(s), value: (closed ? 7700 : 5200) * doraMul });
        plans.push({ id: `pure${s}`, label: 'Full Flush', shape: 'standard', allowed: pure(s), value: closed ? 18000 : 12000 });
      }
      plans.push({ id: 'pungs', label: 'All Triplets', shape: 'pungs', allowed: ALL_KINDS, value: 5200 * doraMul });
      if (closed) plans.push({ id: 'pairs', label: 'Seven Pairs', shape: 'pairs', allowed: ALL_KINDS, value: 4800 * doraMul });
      break;
    }
    case 'hk': {
      const min = Number(opts['minFaan'] ?? 3);
      const max = Number(opts['maxFaan'] ?? 13);
      // points as the table pays them (a unit of 4, before any stakes), so plans compare with real evaluations
      const table = (f: number) => 4 * hkTableValue(Math.min(max, f), opts['table'] === 'full' ? 'full' : 'half');
      // faan the hand can already count on
      let secured = valueSets;
      // a pair of dragons or of a scoring wind is half way to a faan: worth holding on to
      for (const k of new Set(yakuhai)) if (concealed[k] === 2 && ctx.seen.unseen[k]! > 0) secured += 0.5;
      const flowers = me.flowers.filter((t) => kindOf(t) < 38).length;
      const fullSets = Number(flowers === 4) + Number(me.flowers.length - flowers === 4);
      const flowerFaan = !rules.bonusTiles ? 0 : me.flowers.length === 0 ? 0.7 :
        fullSets + me.flowers.filter((f) => ((kindOf(f) - 34) % 4) === me.wind).length;
      secured += flowerFaan;
      if (closed) secured += 1;
      // A free hand also picks up faan as it finishes: all chows, a self-draw, a late dragon pung.
      // The nearer that leaves it to the minimum, the more it is worth playing for.
      const reach = secured - (opts['flowers'] === 'bonus' ? flowerFaan : 0) + 0.8 - min;
      const freeOdds = reach >= 0 ? 1 : reach >= -0.5 ? 0.6 : reach >= -1 ? 0.4 : reach >= -1.5 ? 0.15 : 0;
      if (freeOdds > 0) plans.push({ id: 'free', label: 'Common hand', shape: 'standard', allowed: base, value: table(Math.max(min, Math.floor(secured) + 1)) * freeOdds });
      for (const s of suits) {
        plans.push({ id: `flush${s}`, label: 'Mixed One Suit', shape: 'standard', allowed: flush(s), value: table(3 + Math.floor(secured)) });
        plans.push({ id: `pure${s}`, label: 'All One Suit', shape: 'standard', allowed: pure(s), value: table(7 + Math.floor(secured / 2)) });
      }
      plans.push({ id: 'pungs', label: 'All Pungs', shape: 'pungs', allowed: base, value: table(3 + Math.floor(secured)) });
      if (rules.forms.sevenPairs && closed) plans.push({ id: 'pairs', label: 'Seven Pairs', shape: 'pairs', allowed: base, value: table(4 + Math.floor(secured)) });
      break;
    }
    case 'shanghai': {
      const baseF = Number(opts['base'] ?? 2) + (me.flowers.length || (opts['noFlowerBonus'] ? 10 : 0));
      const v = (fan: number) => Math.min(Number(opts['fence'] ?? 100), baseF * 2 ** fan);
      // The concealed-hand double is discounted: a hand that must be a flush or all pungs seldom
      // gets there without calling, and a table that waits for it mostly plays to a draw.
      const closedFan = closed ? 0.4 : 0;
      if (opts['requirement'] === 'any') plans.push({ id: 'free', label: 'Any hand', shape: 'standard', allowed: base, value: v(closedFan) });
      for (const s of suits) {
        plans.push({ id: `flush${s}`, label: 'Mixed One Suit', shape: 'standard', allowed: flush(s), value: v(1 + closedFan) });
        plans.push({ id: `pure${s}`, label: 'Pure One Suit', shape: 'standard', allowed: pure(s), value: v(3 + closedFan) });
      }
      plans.push({ id: 'pungs', label: 'All Pungs', shape: 'pungs', allowed: base, value: v(1 + closedFan) });
      if (rules.forms.sevenPairs && closed) plans.push({ id: 'pairs', label: 'Seven Pairs', shape: 'pairs', allowed: base, value: v(3) });
      break;
    }
    case 'sichuan': {
      const cap = Number(opts['cap'] ?? 4);
      const v = (fan: number) => 2 ** Math.min(cap, fan) * 10;
      plans.push({ id: 'free', label: 'Two suits', shape: 'standard', allowed: base, value: v(0) * 1.4 });
      for (const s of suits) plans.push({ id: `pure${s}`, label: 'Pure One Suit', shape: 'standard', allowed: pure(s), value: v(2) });
      plans.push({ id: 'pungs', label: 'All Pungs', shape: 'pungs', allowed: base, value: v(1) });
      if (closed) plans.push({ id: 'pairs', label: 'Seven Pairs', shape: 'pairs', allowed: base, value: v(2) });
      break;
    }
    case 'mcr': {
      // A concealed win, half flush or all pungs needs partners to reach eight. These are
      // routes, never promises of enough fan. readyValue checks every actual completion.
      plans.push({ id: 'fan', label: 'Eight fan', shape: 'standard', allowed: base, value: closed ? 38 : 22 + 4 * valueSets });
      for (const s of suits) {
        plans.push({ id: `flush${s}`, label: 'Half Flush', shape: 'standard', allowed: flush(s), value: 48 });
        plans.push({ id: `pure${s}`, label: 'Full Flush', shape: 'standard', allowed: pure(s), value: 65 });
      }
      plans.push({ id: 'pungs', label: 'All Pungs', shape: 'pungs', allowed: base, value: 44 + 3 * valueSets });
      if (closed) {
        plans.push({ id: 'pairs', label: 'Seven Pairs', shape: 'pairs', allowed: base, value: 62, allowQuad: true });
      }
      if (shantenKnitted(concealed, melds.length) <= 3) {
        plans.push({ id: 'knitted', label: 'Knitted hand', shape: 'knitted', allowed: base, value: 54 });
      }
      break;
    }
    case 'kawuxing': {
      // rough multipliers. Two dragon sets point at a hand worth several times a plain one.
      const dragons = [31, 32, 33].filter((k) => meldKinds.includes(k) || concealed[k]! >= 2).length;
      const bonus = dragons === 3 ? 3 : 1;
      plans.push({ id: 'free', label: 'Any hand', shape: 'standard', allowed: base, value: 1.6 * bonus });
      for (const s of suits.filter((s) => !rules.excludedKinds?.includes(s * 9))) {
        plans.push({ id: `pure${s}`, label: 'All One Suit', shape: 'standard', allowed: pure(s), value: 5 });
      }
      plans.push({ id: 'pungs', label: 'All Pungs', shape: 'pungs', allowed: base, value: 2.6 * bonus });
      if (closed) plans.push({ id: 'pairs', label: 'Seven Pairs', shape: 'pairs', allowed: base, value: 5 });
      break;
    }
    case 'classical':
    case 'taiwan':
    case 'zungjung':
    case 'guangdong': {
      // Estimates for unfinished hands only. A ready hand is valued by the engine below.
      const kongs = melds.filter((m) => m.type !== 'chi' && m.type !== 'pon').length;
      const values = {
        classical: { common: (28 + 6 * valueSets + 10 * kongs) * 2 ** valueSets, mixed: 60, pure: 200, pungs: 65, pairs: 0 },
        taiwan: { common: Number(opts['base'] ?? 3) + valueSets + Number(closed) + 1, mixed: 4, pure: 8, pungs: 4, pairs: 0 },
        zungjung: { common: 5 + 5 * Number(closed) + 10 * valueSets + 5 * kongs, mixed: 40, pure: 80, pungs: 30, pairs: 30 },
        guangdong: { common: 1, mixed: 0, pure: 5, pungs: 2, pairs: 2 },
      }[view.variant];
      const { common } = values;
      plans.push({ id: 'free', label: 'Any hand', shape: 'standard', allowed: base, value: common });
      for (const s of suits) {
        if (rules.honors) plans.push({ id: `flush${s}`, label: 'Mixed One Suit', shape: 'standard', allowed: flush(s), value: common + values.mixed });
        plans.push({ id: `pure${s}`, label: 'All One Suit', shape: 'standard', allowed: pure(s), value: values.pure });
      }
      plans.push({ id: 'pungs', label: 'All Pungs', shape: 'pungs', allowed: base, value: common + values.pungs });
      if (rules.forms.sevenPairs && closed) plans.push({ id: 'pairs', label: 'Seven Pairs', shape: 'pairs', allowed: base, value: common + values.pairs });
      break;
    }
    case 'hangzhou': {
      // With a wild tile the wait on any tile pays double, and strict tables accept nothing else.
      const wilds = concealed[view.wild!.kind]!;
      const pairs = !!rules.forms.sevenPairs && closed;
      if (!wilds || !opts['strictWild']) {
        plans.push({ id: 'free', label: 'Any hand', shape: 'standard', allowed: base, value: 3 });
        if (pairs) plans.push({ id: 'pairs', label: 'Seven Pairs', shape: 'pairs', allowed: base, value: wilds ? 6 : 12 });
      }
      if (wilds) {
        plans.push({ id: 'open', label: 'Any-tile wait', shape: 'standard', allowed: base, value: 6, anyTile: true });
        if (pairs) plans.push({ id: 'openPairs', label: 'Seven Pairs', shape: 'pairs', allowed: base, value: 12, anyTile: true });
      }
      break;
    }
    case 'wuhan': {
      const cap = Number(opts['cap']);
      const doubles = tableDoubles(melds, me.flowers).reduce((n, i) => n + i.value, 0) + Number(closed);
      const v = (points: number) => 3 * Math.min(cap, points * 2 ** doubles);
      const fits = (kinds: readonly Kind[]) => kindsWhere((k) => kinds.includes(k));
      const noRed = base.map((ok, k) => ok && k !== CHUN);
      plans.push({ id: 'free', label: 'Ordinary win', shape: 'standard', allowed: noRed, value: v(1.5), eyes: EYES, maxWild: 1 });
      for (const s of suits) plans.push({ id: `pure${s}`, label: 'All One Suit', shape: 'standard', allowed: pure(s), value: v(12) });
      plans.push({ id: 'pungs', label: 'All Pungs', shape: 'pungs', allowed: noRed, value: v(12) });
      plans.push({ id: 'eyes', label: 'All 2-5-8', shape: 'loose', allowed: fits(EYES), value: v(12) });
      plans.push({ id: 'honors', label: 'All Honors', shape: 'loose', allowed: kindsWhere((k) => k >= 27 && k !== CHUN), value: v(12) });
      break;
    }
  }
  // Near Thirteen Orphans, a call destroys the only useful shape. Don't chase it from
  // a normal hand or when all copies of a required tile are already on the table.
  if (rules.forms.thirteenOrphans && !melds.length && shantenOrphans(concealed) <= 3 &&
    !TERMINALS_AND_HONORS.some((needed, k) => needed && !concealed[k] && !ctx.seen.unseen[k])) {
    const value = ctx.view.variant === 'mcr' ? 136 : Math.max(...plans.map((p) => p.value), 1);
    plans.push({ id: 'orphans', label: 'Thirteen Orphans', shape: 'orphans', allowed: TERMINALS_AND_HONORS, value });
  }
  for (const plan of plans) {
    if (rules.forms.sets) plan.sets = rules.forms.sets;
    if (view.wild) plan.wild = view.wild.kind;
    if (plan.shape === 'pairs') plan.allowQuad = !!rules.forms.sevenPairsAllowQuad;
  }
  return plans.filter((p) => meldsCompatible(melds, p));
}

// ───────────────────────────── evaluation ─────────────────────────────

interface Eval {
  plan: Plan;
  shanten: number;
  ukeire: number;
  ev: number;
  yakuman?: boolean;
}

/** How often a seven-pairs hand arrives, next to a hand of sets the same distance away. */
const PAIRS_PACE = [1, 0.6, 0.35, 0.2];

/**
 * How many tiles a hand of each shape accepts at its later steps, next to a hand of runs and sets:
 * a pair or a single takes only its own kind. (Tuned on simulated matches: the share of hands that
 * end in a draw.)
 */
const SHAPE_BREADTH: Record<PlanShape, number> = { standard: 1, pungs: 0.5, pairs: 0.4, orphans: 0.4, knitted: 0.65, loose: 1 };

/** Unseen winning tiles a furiten hand needs before riichi (self-draw only) is worth declaring. */
const FURITEN_RIICHI_TILES = 8;

/** A discard-win is worth this much of a wait the hand can only self-draw. */
const SELF_DRAW_ONLY = 0.35;

/**
 * A ready hand, judged by the ruleset itself: which of the plan's waits would really be a legal
 * win, how many of those tiles are left, and what they pay. Returns null when none of them can win
 * (no yaku, under the minimum, the wrong shape), so the caller treats the hand as not yet ready.
 */
function readyEv(ctx: Ctx, tiles: TileId[], melds: Meld[], discard?: Kind): { ukeire: number; value: number; yakuman: boolean } | null {
  const { view, seat } = ctx;
  const me = view.players[seat]!;
  const rules = rulesOf(view);
  const riichi = view.options?.kind === 'turn' && view.options.riichi.some((t) => kindOf(t) === discard);
  const outlook = waitOutlook(view, tiles, {
    melds, riichi, ...((rules.lastCopy || view.wild) && discard !== undefined ? { proposedDiscards: [discard] } : {}),
  });
  // in riichi rules a wait among your own discards rules out every win on a discard
  const mine = new Set(me.discards.map((d) => kindOf(d.tile)));
  const furiten = view.furitenWhy === 'riichi' || (discard === undefined && view.furiten) ||
    (rules.furiten === 'full' && outlook.some((w) => w.kind === discard || mine.has(w.kind)));
  let live = 0;
  let worth = 0;
  let yakuman = true;
  for (const w of outlook) {
    const left = ctx.seen.unseen[w.kind]!;
    const ron = furiten ? null : w.ron;
    const how = ron ?? w.tsumo;
    if (!how || left === 0) continue;
    if (!how.summary.yakuman) yakuman = false;
    const weight = left * (ron ? 1 : SELF_DRAW_ONLY);
    live += weight;
    worth += weight * how.value;
  }
  if (live <= 0) return null;
  return { ukeire: live, value: worth / live, yakuman };
}

/**
 * Score a 3n+1 concealed hand, including a prospective call and discard. All plans
 * for the same hand share its legal waits, even when a winning pattern (a straight,
 * for example) has no plan of its own.
 */
function evaluateHand(ctx: Ctx, counts: number[], melds: Meld[], tiles: TileId[], discard?: Kind): Eval[] {
  const plans = plansFor(ctx, melds, counts, tiles);
  const res: Eval[] = [];
  const rules = rulesOf(ctx.view);
  const ready = shanten(counts, melds.length, formsOf(ctx.view, melds)) === 0 ? readyEv(ctx, tiles, melds, discard) : null;
  // Discount speculative routes against a known live wait. A plan's estimate assumes
  // all later draws fit the scoring target (particularly optimistic with minimum faan).
  const chance = ready ? readyChance(ready.ukeire, ctx.tilesLeft, ctx.unseenTotal) : 0;
  const inPlay = (rules.honors ? 34 : 27) - (rules.excludedKinds?.length ?? 0) - (ctx.view.players[ctx.seat]!.missingSuit !== null ? 9 : 0);
  for (const plan of plans) {
    const shanten = planShanten(counts, melds.length, plan);
    if (shanten >= (rules.forms.sets === 5 ? 9 : 7)) continue;
    if (shanten === 0) {
      // ready in shape only: the hand must still change before it can win
      if (ready) res.push({ plan, shanten, ukeire: ready.ukeire, ev: chance * ready.value, yakuman: ready.yakuman });
      else res.push({ plan, shanten: 1, ukeire: 0, ev: winChance(1, 8, ctx.tilesLeft, ctx.unseenTotal) * plan.value * 0.5 });
      continue;
    }
    const { ukeire } = planUkeire(counts, melds.length, plan, ctx.seen, shanten);
    // Seven pairs cannot call and each missing pair has three tiles at most: from the same
    // distance it arrives far less often than a hand of sets.
    const pace = plan.shape === 'pairs' ? PAIRS_PACE[Math.min(shanten, PAIRS_PACE.length - 1)]! : 1;
    const breadth = Math.min(1, plan.allowed.filter(Boolean).length / inPlay) * SHAPE_BREADTH[plan.shape];
    res.push({ plan, shanten, ukeire, ev: winChance(shanten, ukeire, ctx.tilesLeft, ctx.unseenTotal, breadth) * plan.value * pace / 1.6 });
  }
  if (ready && !res.some((e) => e.shanten === 0)) {
    const plan: Plan = { id: 'ready', label: 'Ready', value: ready.value, shape: 'standard', allowed: ALL_KINDS };
    res.push({ plan, shanten: 0, ukeire: ready.ukeire, ev: chance * ready.value, yakuman: ready.yakuman });
  }
  res.sort((a, b) => b.ev - a.ev);
  return res;
}

/** The hand as ids with one tile of `k` taken out (a plain five before a red one). */
function without(tiles: TileId[], k: Kind): TileId[] {
  const ofKind = tiles.filter((t) => kindOf(t) === k);
  const gone = ofKind.find((t) => !isRedId(t, true)) ?? ofKind[0];
  return tiles.filter((t) => t !== gone);
}

interface DiscardScore {
  kind: Kind;
  best: Eval | null;
  danger: number;
  score: number;
}

/**
 * How much a tile is worth holding on to when two discards are otherwise equal: dora and middle
 * tiles stay, and the first to go are winds that score nothing, then terminals, then lone value
 * honors.
 */
function keepValue(ctx: Ctx, k: Kind, plan: Plan | undefined): number {
  const { view } = ctx;
  let v = k === view.wild?.kind ? 900 : 0;
  // a tile the hand being built cannot use goes before one it can
  if (plan && !plan.allowed[k]) v -= 60;
  if (view.doraIndicators.some((i) => doraFromIndicator(kindOf(i), view.players.length === 3) === k)) v += 900;
  if (k >= 27) v -= yakuhaiKinds(view, ctx.seat).includes(k) ? 20 : 45;
  else {
    const n = k % 9;
    if (n === 0 || n === 8) v -= 30;
    else if (n === 1 || n === 7) v -= 8;
    else if (n >= 3 && n <= 5) v += 15;
  }
  return v;
}

function scoreDiscards(ctx: Ctx, counts14: number[], kinds: Kind[], melds: Meld[], tiles14: TileId[]): DiscardScore[] {
  const out: DiscardScore[] = [];
  for (const k of kinds) {
    counts14[k]!--;
    const evals = evaluateHand(ctx, counts14, melds, without(tiles14, k), k);
    counts14[k]!++;
    const best = evals[0] ?? null;
    const danger = ctx.threats.length ? totalDanger(ctx.view, k, ctx.threats, ctx.seen) : 0;
    let score = best ? best.ev * 10 * misjudge(ctx) : -1e6;
    score -= keepValue(ctx, k, best?.plan) * 0.01 * (best?.plan.value ?? 1000) * 0.02;
    out.push({ kind: k, best, danger, score });
  }
  return out;
}

function pickTile(view: PlayerView, allowed: TileId[], k: Kind): TileId {
  const ofKind = allowed.filter((t) => kindOf(t) === k);
  if (view.drawn !== null && ofKind.includes(view.drawn) && !isRedId(view.drawn, true)) return view.drawn;
  const plain = ofKind.find((t) => !isRedId(t, !!view.config.opts['redFives']));
  return plain ?? ofKind[0]!;
}

/** Push/fold judgement. Returns weight 0 (push freely) .. 1 (full fold) for danger avoidance. */
function foldWeight(ctx: Ctx, best: Eval | null): number {
  const maxThreat = Math.max(0, ...ctx.threats.map((t) => t.level));
  if (maxThreat <= 0) return 0;
  const p = ctx.persona;
  if (!best) return maxThreat;
  const s = best.shanten;
  const valueScale = rulesOf(ctx.view).riichi ? 3900 : best.plan.value;
  const valueFactor = Math.min(2, best.plan.value / valueScale);
  let push: number;
  if (s <= 0) push = 0.7 + 0.25 * valueFactor;
  else if (s === 1) push = 0.3 + 0.3 * valueFactor;
  else if (s === 2) push = ctx.tilesLeft > 36 ? 0.25 : 0.1;
  else push = 0.05;
  push += (p.aggression - 0.5) * 0.4;
  const fold = Math.max(0, Math.min(1, maxThreat * (1 - push)));
  return fold * (0.3 + 0.6 * p.defense);
}

/** Chance, each time around, that somebody else wins while this player turns a win down. */
const BEATEN_TO_IT = 0.22;

/**
 * A won hand that would win on any tile at all after one more discard can be worth holding back:
 * that wait is a double, throwing a wild tile on the way is another, and the next draw completes it
 * unless somebody else gets there first.
 */
function holdOut(ctx: Ctx, o: TurnOptions, tiles: TileId[]): Action | null {
  const { view, persona } = ctx;
  const { wild } = view;
  if (!wild || !rulesOf(view).wildStopsCalls || view.drawn === null || ctx.tilesLeft < 2 * view.players.length) return null;
  const now = previewWin(view, { concealed: view.hand, kind: kindOf(view.drawn), tsumo: true });
  if (!now || !countIds(tiles)[wild.kind] || overlooks(ctx)) return null;
  const nerve = 1 - BEATEN_TO_IT - 0.2 * (0.5 - persona.aggression);
  let best = now.value;
  let tile: TileId | null = null;
  const forms = formsOf(view);
  for (const k of new Set(o.discard.map(kindOf))) {
    const rest = without(tiles, k);
    // four copies used up rule a kind out, so "any tile" is nearly all of them
    if (waitsOf(countIds(rest), forms).length < 30) continue;
    const next = readyEv(ctx, rest, myMelds(ctx), k);
    if (!next || next.value * nerve <= best) continue;
    best = next.value * nerve;
    tile = o.discard.find((t) => kindOf(t) === k)!;
  }
  return tile === null ? null : { type: 'discard', tile };
}

/**
 * Kongs of one tile. A Red Dragon can do nothing else. A wild tile laid down is two doubles and a
 * fresh draw, against all it can do in the hand.
 */
function soloKong(ctx: Ctx, o: TurnOptions, tiles: TileId[]): Action | null {
  const { view } = ctx;
  if (!o.kita?.length || !soloKongKinds(rulesOf(view), view.wild?.kind).length) return null;
  const red = o.kita.find((t) => kindOf(t) === CHUN);
  if (red !== undefined) return { type: 'kita', tile: red };
  const tile = o.kita[0]!;
  const melds = myMelds(ctx);
  const ev = (c: Ctx, hand: TileId[]) => evaluateHand(c, countIds(hand), melds, hand)[0]?.ev ?? 0;
  const keep = Math.max(0, ...[...new Set(o.discard.map(kindOf))].map((k) => ev(ctx, without(tiles, k))));
  const players = view.players.map((p) => (p.seat === ctx.seat ? { ...p, flowers: [...p.flowers, tile] } : p));
  const lay = ev({ ...ctx, view: { ...view, players } }, tiles.filter((t) => t !== tile));
  return lay * misjudge(ctx) > keep ? { type: 'kita', tile } : null;
}

function turnDecision(ctx: Ctx, o: TurnOptions): Action {
  const { view, persona, rand } = ctx;
  const melds = myMelds(ctx);
  const tiles = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])];
  if (o.tsumo) return holdOut(ctx, o, tiles) ?? { type: 'tsumo' };
  const solo = soloKong(ctx, o, tiles);
  if (solo) return solo;
  const counts = countIds(tiles);

  const kita = rulesOf(view).kita ? o.kita?.[0] : undefined;
  const extract = kita !== undefined && (view.players[ctx.seat]!.riichi || (counts[NORTH] === 1 && shantenOrphans(counts) > 2));
  if (!extract && o.kyuushu && shantenOrphans(counts) > 2) return { type: 'kyuushu' };

  let kinds = [...new Set(o.discard.map(kindOf))];
  // a tile an open hand wins on goes only when every choice is one
  const safe = kinds.filter((k) => !ctx.barred.has(k));
  if (safe.length) kinds = safe;
  if (!ctx.tilesLeft || view.fourKansAbort) {
    // There are no more chances to improve. Compare draw qualifications, then deal-in danger.
    const choices = kinds.map(k => {
      const tile = pickTile(view, o.discard, k);
      const draw = drawOutlook(view, tile);
      const danger = totalDanger(view, k, ctx.threats, ctx.seen);
      return { tile, draw, danger };
    });
    choices.sort((a, b) => Number(!!b.draw?.nagashi) - Number(!!a.draw?.nagashi)
      || Number(!!b.draw?.ready) - Number(!!a.draw?.ready)
      || a.danger - b.danger
      || (b.draw?.readyValue ?? 0) - (a.draw?.readyValue ?? 0));
    return { type: 'discard', tile: choices[0]!.tile };
  }
  const scored = scoreDiscards(ctx, counts, kinds, melds, tiles);
  scored.sort((a, b) => b.score - a.score);
  const top = scored[0]!;
  // A lone North can be the pair wait for Little Four Winds. Extracting a spare
  // North still leaves a yakuman intact when we would have discarded it anyway.
  if (extract && (!top.best?.yakuman || top.kind === NORTH)) {
    return { type: 'kita', tile: kita };
  }
  const fold = foldWeight(ctx, top.best);
  const note = (kind: Kind): void => {
    ctx.why = { before: null, after: scored.find((x) => x.kind === kind)?.best ?? null, fold, defensive: fold > 0 && kind !== top.kind };
  };
  if (fold > 0) {
    const maxScore = Math.max(...scored.map((s) => s.score));
    const scale = Math.max(1, Math.abs(maxScore));
    for (const s of scored) s.score = (s.score / scale) * (1 - fold) * 10 - s.danger * fold * 3;
    scored.sort((a, b) => b.score - a.score);
  }
  const choice = scored[0]!;

  // A kan or a different riichi discard can destroy an already winning yakuman wait.
  if (choice.best?.yakuman) {
    note(choice.kind);
    return { type: 'discard', tile: pickTile(view, o.discard, choice.kind) };
  }

  // kans: only when they do not set the hand back, and not while defending
  const pr = view.players[ctx.seat]!;
  const shantenNow = top.best?.shanten ?? 9;
  for (const k of o.ankan) {
    if (pr.riichi) return { type: 'ankan', kind: k }; // the engine only offers wait-preserving kans
    const c = counts.slice();
    c[k] = 0;
    const own = tiles.filter((t) => kindOf(t) === k);
    const after = evaluateHand(ctx, c, [...melds, { type: 'ankan', tiles: own }], tiles.filter((t) => !own.includes(t)))[0];
    if (fold < 0.3 && after && after.shanten <= shantenNow) return { type: 'ankan', kind: k };
  }
  for (const t of o.kakan) {
    const k = kindOf(t);
    if (ctx.barred.has(k)) continue; // it would be robbed
    const c = counts.slice();
    c[k]!--;
    const upgraded = melds.map((m) => (m.type === 'pon' && kindOf(m.tiles[0]!) === k ? { ...m, type: 'kakan' as const, tiles: [...m.tiles, t] } : m));
    const after = evaluateHand(ctx, c, upgraded, tiles.filter((id) => id !== t))[0];
    if (fold < 0.2 && after && after.shanten <= shantenNow) return { type: 'kakan', tile: t };
  }

  // riichi: count only the waits that can still win. A wait among your own discards (furiten)
  // leaves self-draw alone, which is rarely worth locking the hand for.
  if (o.riichi.length && !overlooks(ctx)) {
    const riichiKinds = [...new Set(o.riichi.map(kindOf))];
    const mine = new Set(pr.discards.map((d) => kindOf(d.tile)));
    let bestR: { k: Kind; live: number } | null = null;
    for (const k of riichiKinds) {
      const outlook = waitOutlook(view, without(tiles, k), { melds, riichi: true });
      // A natural yakuman already pays the limit. A declaration only risks a stick.
      if (outlook.every((w) => w.ron?.summary['yakuman'])) continue;
      // furiten if a wait is among the discards, counting the tile about to be discarded
      const furiten = outlook.some((w) => w.kind === k || mine.has(w.kind));
      let live = 0;
      for (const w of outlook) if (w.ron || w.tsumo) live += ctx.seen.unseen[w.kind]!;
      // furiten: only a very wide wait is worth locking the hand for
      if (furiten) live = live >= FURITEN_RIICHI_TILES ? live * SELF_DRAW_ONLY : 0;
      const danger = ctx.threats.length ? totalDanger(view, k, ctx.threats, ctx.seen) : 0;
      const adj = live - danger * 0.8;
      if (!bestR || adj > bestR.live) bestR = { k, live: adj };
    }
    if (bestR) {
      const liveWaits = bestR.live;
      const wantRiichi = liveWaits >= 1 && (rand() < 0.55 + 0.45 * persona.riichi || liveWaits >= 4);
      const otherRiichi = ctx.threats.some((t) => t.level >= 1);
      if (wantRiichi && !(otherRiichi && liveWaits < 2 && persona.aggression < 0.5)) {
        note(bestR.k);
        return { type: 'discard', tile: pickTile(view, o.riichi, bestR.k), riichi: true };
      }
    }
  }
  note(choice.kind);
  const tile = pickTile(view, o.discard, choice.kind);
  if (o.reveal?.includes(tile) && wantsReveal(ctx, without(tiles, choice.kind), melds)) return { type: 'discard', tile, reveal: true };
  return { type: 'discard', tile };
}

/**
 * Whether to lay a ready hand open. It doubles the win, but careful opponents now keep the tiles it
 * needs, so it has to be drawn, and what they win is doubled too. Playing the same walls both ways
 * shows where that pays: the wait must be wide, a little less so for a hand that is worth more, and
 * never for one that already pays the limit. Once somebody else has revealed, the payments between
 * the two are doubled anyway, and less is gained.
 */
function wantsReveal(ctx: Ctx, rest: TileId[], melds: Meld[]): boolean {
  if (overlooks(ctx)) return false;
  const { view, seat, persona } = ctx;
  const quiet = waitOutlook(view, rest, { melds });
  let live = 0;
  let worth = 0;
  for (const w of waitOutlook(view, rest, { melds, reveal: true })) {
    const how = w.ron ?? w.tsumo;
    const before = quiet.find((q) => q.kind === w.kind);
    if (!how) continue;
    const left = ctx.seen.unseen[w.kind]!;
    live += left;
    // how many times over revealing pays: 2, or 1 at the limit, or more where only an open hand
    // could win on a discard at all
    worth += left * (how.basePoints / (before?.ron?.basePoints ?? how.basePoints / 3));
  }
  if (!live || worth / live < 1.3) return false;
  const value = quiet.reduce((n, w) => Math.max(n, (w.ron ?? w.tsumo)?.basePoints ?? 0), 0);
  const shown = view.players.filter((p) => p.seat !== seat && p.reveal).length;
  const needed = (value > 1 ? 4.5 : 6.5) + 2 * shown - (worth / live > 2 ? 2 : 0) + 2 * (0.7 - persona.riichi);
  return live * misjudge(ctx) >= needed;
}

function claimDecision(ctx: Ctx, o: ClaimOptions): Action {
  const { view, persona } = ctx;
  if (o.ron) return { type: 'ron' };
  const melds = myMelds(ctx);
  const counts = countIds(view.hand);
  const now = evaluateHand(ctx, counts, melds, view.hand)[0];
  const fold = foldWeight(ctx, now ?? null);
  ctx.why = { before: now ?? null, after: null, fold, defensive: fold > 0.45 };
  if (fold > 0.45 || overlooks(ctx)) return { type: 'pass' };
  const tile = o.tile;
  const k = kindOf(tile);

  type Cand = { action: Action; ev: number; shanten: number; e: Eval };
  const cands: Cand[] = [];
  const simulate = (used: TileId[], type: 'pon' | 'chi'): Eval | null => {
    const c = counts.slice();
    for (const t of used) c[kindOf(t)]!--;
    const meld: Meld = { type, tiles: [...used, tile], called: tile, from: o.from };
    const nm = [...melds, meld];
    const held = view.hand.filter((t) => !used.includes(t));
    const forbidden = kuikaeForbidden(rulesOf(view), type, k, used);
    const missing = view.players[ctx.seat]!.missingSuit;
    const forced = missing !== null && held.some((t) => suitOf(kindOf(t)) === missing);
    // after a call we must discard: take the best discard
    let best: Eval | null = null;
    const spare = c.some((n, d) => n > 0 && !forbidden.includes(d) && !ctx.barred.has(d));
    for (let d = 0; d < 34; d++) {
      if (!c[d] || (spare && ctx.barred.has(d)) || forbidden.includes(d) || (forced && suitOf(d) !== missing)) continue;
      c[d]!--;
      const e = evaluateHand(ctx, c, nm, without(held, d), d)[0];
      c[d]!++;
      if (e && (!best || e.ev > best.ev)) best = e;
    }
    return best;
  };
  for (const pair of o.pon) {
    const e = simulate(pair, 'pon');
    if (e) cands.push({ action: { type: 'pon', tiles: pair }, ev: e.ev, shanten: e.shanten, e });
  }
  for (const pair of o.chi) {
    const e = simulate(pair, 'chi');
    if (e) cands.push({ action: { type: 'chi', tiles: pair }, ev: e.ev, shanten: e.shanten, e });
  }
  if (o.minkan) {
    const used = view.hand.filter((t) => kindOf(t) === k).slice(0, 3);
    const c = counts.slice();
    c[k] = 0;
    const nm: Meld[] = [...melds, { type: 'minkan', tiles: [...used, tile], called: tile, from: o.from }];
    const e = evaluateHand(ctx, c, nm, view.hand.filter((t) => !used.includes(t)))[0];
    const kongBonus = getVariant(view.variant).kanTransfers ? 1.35 : rulesOf(view).kanDora ? 0.9 : 1.05;
    if (e) cands.push({ action: { type: 'minkan' }, ev: e.ev * kongBonus, shanten: e.shanten, e });
  }
  if (!cands.length) return { type: 'pass' };
  for (const c of cands) c.ev *= misjudge(ctx);
  cands.sort((a, b) => b.ev - a.ev);
  const best = cands[0]!;
  ctx.why.after = best.e;
  const nowEv = now?.ev ?? 0;
  // calling gives up the closed-hand option: require a margin, smaller for call-happy personas
  const margin = 1.25 - 0.45 * persona.calls;
  // A call that leaves the same hand no nearer only shows the table a set. (A kong still pays or
  // scores in its own right.)
  // Where a hand must be opened before it can win, the first call is a step in itself.
  const opens = view.variant === 'wuhan' && melds.every((m) => m.type === 'ankan');
  const idle = !opens && best.action.type !== 'minkan' && !!now && best.shanten >= now.shanten && best.e.plan.id === now.plan.id;
  if (!idle && best.ev > nowEv * margin && best.shanten <= (now?.shanten ?? 9)) return best.action;
  return { type: 'pass' };
}

function exchangeDecision(ctx: Ctx): Action {
  const { view } = ctx;
  const tiles = view.hand.concat(view.drawn !== null ? [view.drawn] : []);
  const bySuit = [0, 1, 2].map((s) => tiles.filter((t) => t < 108 && suitOf(kindOf(t)) === s));
  const candidates = bySuit.map((ts, s) => ({ s, n: ts.length })).filter((x) => x.n >= 3).sort((a, b) => a.n - b.n);
  const suit = candidates[0]!.s;
  const pool = bySuit[suit]!;
  // choose the 3 whose removal leaves the rest of that suit best connected
  let best: TileId[] = pool.slice(0, 3);
  let bestScore = -Infinity;
  for (let i = 0; i < pool.length; i++)
    for (let j = i + 1; j < pool.length; j++)
      for (let l = j + 1; l < pool.length; l++) {
        const rest = tiles.filter((t) => t !== pool[i] && t !== pool[j] && t !== pool[l]);
        const c = countIds(rest);
        const score = -planShanten(c, 0, { id: 'x', label: '', shape: 'standard', allowed: ALL_KINDS, value: 1 });
        if (score > bestScore) {
          bestScore = score;
          best = [pool[i]!, pool[j]!, pool[l]!];
        }
      }
  return { type: 'exchange', tiles: best as [TileId, TileId, TileId] };
}

function dingqueDecision(ctx: Ctx, suggested: number): Action {
  const { view } = ctx;
  const tiles = view.hand.concat(view.drawn !== null ? [view.drawn] : []);
  const counts = countIds(tiles);
  let best = suggested;
  let bestScore = Infinity;
  for (let s = 0; s < 3; s++) {
    const n = tiles.filter((t) => t < 108 && suitOf(kindOf(t)) === s).length;
    const c = counts.slice();
    for (let k = s * 9; k < s * 9 + 9; k++) c[k] = 0;
    const sh = planShanten(c, 0, { id: 'x', label: '', shape: 'standard', allowed: ALL_KINDS, value: 1 });
    const score = n * 1.5 + sh * 0.5 - (n === 0 ? 10 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return { type: 'dingque', suit: best as 0 | 1 | 2 };
}

const total = (seen: Seen): number => seen.unseen.reduce((a, n) => a + n, 0);

/** Decide an action for the viewer's pending decision. */
export function decide(view: PlayerView, persona: Persona, rand: Random = Math.random): Action {
  return explain(view, persona, rand).action;
}

export interface PlanInfo {
  label: string;
  shape: PlanShape;
  /** Kinds the finished hand may contain. */
  allowed: boolean[];
  /** Tiles from ready toward this plan. */
  shanten: number;
}

export interface Explanation {
  action: Action;
  /** The hand the action leads to. For a pass, the best call that was turned down. */
  plan: PlanInfo | null;
  /** The hand as it stood before a call was offered. */
  before: PlanInfo | null;
  /** 0 (playing only for the win) to 1 (playing only for safety). */
  fold: number;
  /** Safety, not the hand, decided this move. */
  defensive: boolean;
  /** Opponents who look close to winning. */
  threats: Threat[];
  /**
   * The rules would let this hand win without any particular pattern, so a named plan is a choice
   * and not a requirement. False where only certain hands may win, or the hand has no such route.
   */
  freeHand: boolean;
}

const planInfo = (e: Eval | null | undefined): PlanInfo | null => (e ? { label: e.plan.label, shape: e.plan.shape, allowed: e.plan.allowed, shanten: e.shanten } : null);

/** `decide`, together with what the decision rested on. */
export function explain(view: PlayerView, persona: Persona, rand: Random = Math.random): Explanation {
  const o = view.options;
  if (!o || view.seat === null) throw new Error('no decision pending');
  const seat = view.seat;
  if (getVariant(view.variant).card) {
    return { action: americanMove(view, persona, rand), plan: null, before: null, fold: 0, defensive: false, threats: [], freeHand: false };
  }
  const seen = seenCounts(view);
  const { notice } = lapses(persona.skill);
  const threats = assessThreats(view, seat).map((t) => ({ ...t, level: t.level * notice }));
  const ctx: Ctx = { view, seat, persona, seen, unseenTotal: total(seen), threats, barred: openWaits(view), rand, tilesLeft: view.wall.remaining };
  let action: Action;
  switch (o.kind) {
    case 'turn':
      action = turnDecision(ctx, o);
      break;
    case 'claim':
      action = claimDecision(ctx, o);
      break;
    case 'exchange':
      action = exchangeDecision(ctx);
      break;
    case 'dingque':
      action = dingqueDecision(ctx, o.suggested);
      break;
    case 'continue':
      action = { type: 'continue' };
      break;
  }
  const w = ctx.why;
  const held = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])].filter((t) => t < 136);
  const freeHand = plansFor(ctx, myMelds(ctx), countIds(held), held).some((p) => p.id === 'free');
  return { action, plan: planInfo(w?.after), before: planInfo(w?.before), fold: w?.fold ?? 0, defensive: w?.defensive ?? false, threats: ctx.threats, freeHand };
}

export interface HandProgress {
  /** Tiles away from ready, toward the nearest hand this ruleset lets you win with. */
  shanten: number;
  /** Unseen tiles that would bring it one closer. */
  improving: number;
}

/**
 * How far a hand (3n+1 concealed tiles) is from ready. Unlike plain shape shanten this
 * counts toward a hand the rules accept: a flush, All Pungs or Seven Pairs where only those win,
 * nothing in a Sichuan missing suit, a yaku for an open Riichi hand.
 */
export function handProgress(view: PlayerView, tiles: readonly TileId[], melds?: Meld[]): HandProgress | null {
  if (view.seat === null) return null;
  const seen = seenCounts(view);
  const ctx: Ctx = { view, seat: view.seat, persona: NEUTRAL, seen, unseenTotal: total(seen), threats: [], barred: new Set(), rand: () => 0.5, tilesLeft: view.wall.remaining };
  const ms = melds ?? myMelds(ctx);
  const counts = countIds(tiles.filter((t) => t < 136));
  // A rack evaluated after a proposed discard can earn Last Tile on the fourth copy.
  const proposed = rulesOf(view).lastCopy && view.options?.kind === 'turn'
    ? view.options.discard.filter(t => !tiles.includes(t) && !ms.some(m => m.tiles.includes(t))) : [];
  const waits = waitOutlook(view, tiles, { melds: ms, proposedDiscards: proposed.length === 1 ? proposed.map(kindOf) : [] });
  const improvingNow = waits.reduce((n, w) => n + (w.tsumo || (w.ron && !view.furiten) ? seen.unseen[w.kind]! : 0), 0);
  if (improvingNow) return { shanten: 0, improving: improvingNow };
  const card = getVariant(view.variant).card;
  if (card) {
    const distance = card.progress(tiles, ms);
    let improving = 0;
    if (distance > 0) {
      for (const [k, n] of seen.unseen.entries()) {
        if (!n) continue;
        let t = k === 42 ? 144 : k * 4;
        while (tiles.includes(t)) t++;
        if (card.progress([...tiles, t], ms) < distance) improving += n;
      }
    }
    return { shanten: Math.max(1, distance), improving };
  }
  let plans = plansFor(ctx, ms, counts, tiles);
  if (!plans.length) plans = [{ id: 'shape', label: 'Any hand', shape: 'standard', allowed: ALL_KINDS, value: 1, sets: rulesOf(view).forms.sets ?? 4 }];
  let best = 99;
  const kinds = new Set<Kind>();
  for (const plan of plans) {
    const u = planUkeire(counts, ms.length, plan, ctx.seen);
    if (u.shanten <= 0) {
      if (best > 1) kinds.clear();
      best = 1;
      continue;
    }
    if (u.shanten > best) continue;
    if (u.shanten < best) {
      best = u.shanten;
      kinds.clear();
    }
    for (const k of u.kinds) kinds.add(k);
  }
  let improving = 0;
  for (const k of kinds) improving += ctx.seen.unseen[k]!;
  return { shanten: best, improving };
}

export { getVariant };
