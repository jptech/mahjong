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
  countIds,
  doraFromIndicator,
  getVariant,
  isDragon,
  isRedId,
  isSimple,
  kindOf,
  suitOf,
  waitsOf,
  type Action,
  type ClaimOptions,
  type Kind,
  type Meld,
  type PlayerView,
  type TileId,
  type TurnOptions,
} from '@mahjong/engine';
import { ALL_KINDS, kindsWhere, meldsCompatible, planShanten, planUkeire, rulesOf, seenCounts, winChance, yakuhaiKinds, type Plan, type Seen } from './analysis.ts';
import { assessThreats, totalDanger, type Threat } from './danger.ts';
import type { Persona } from './personas.ts';

export type Random = () => number;

interface Ctx {
  view: PlayerView;
  seat: number;
  persona: Persona;
  seen: Seen;
  threats: Threat[];
  rand: Random;
  tilesLeft: number;
}

function myMelds(ctx: Ctx): Meld[] {
  return ctx.view.players[ctx.seat]!.melds;
}

function doraCount(view: PlayerView, tiles: TileId[]): number {
  let n = 0;
  const doraKinds = view.doraIndicators.map((i) => doraFromIndicator(kindOf(i)));
  for (const t of tiles) {
    if (t < 0 || t >= 136) continue;
    for (const d of doraKinds) if (kindOf(t) === d) n++;
    if (view.variant === 'riichi' && view.config.opts['redFives'] && isRedId(t, true)) n++;
  }
  return n;
}

// ───────────────────────────── plans per variant ─────────────────────────────

const HK_TABLE = [1, 2, 4, 8, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384];

function plansFor(ctx: Ctx, melds: Meld[], concealed: number[]): Plan[] {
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
  const allTiles: TileId[] = [...view.hand, ...(view.drawn !== null ? [view.drawn] : []), ...melds.flatMap((m) => m.tiles)];
  const dora = doraCount(view, allTiles);
  const meldKinds = melds.filter((m) => m.type !== 'chi').map((m) => kindOf(m.tiles[0]!));
  const yakuhai = yakuhaiKinds(view, seat);

  switch (view.variant) {
    case 'riichi': {
      const doraMul = 1 + 0.55 * dora;
      const hasYakuhaiSet = meldKinds.some((k) => yakuhai.includes(k));
      const yakuhaiPair = yakuhai.some((k) => concealed[k]! >= 2);
      if (closed) plans.push({ id: 'free', label: 'Riichi hand', shape: 'standard', allowed: ALL_KINDS, value: 3400 * doraMul });
      else if (hasYakuhaiSet) plans.push({ id: 'free', label: 'Value tiles', shape: 'standard', allowed: ALL_KINDS, value: 2000 * doraMul });
      else if (yakuhaiPair) plans.push({ id: 'yakuhai', label: 'Value pair', shape: 'standard', allowed: ALL_KINDS, value: 1500 * doraMul });
      if (closed || opts['kuitan']) plans.push({ id: 'tanyao', label: 'All Simples', shape: 'standard', allowed: kindsWhere(isSimple), value: (closed ? 3900 : 1500) * doraMul });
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
      const table = opts['table'] === 'full' ? (f: number) => 2 ** f : (f: number) => HK_TABLE[Math.min(13, f)]!;
      let secured = 0;
      for (const k of meldKinds) {
        if (isDragon(k)) secured++;
        if (k === 27 + me.wind) secured++;
        if (k === 27 + view.roundWind) secured++;
      }
      for (let k = 31; k <= 33; k++) if (concealed[k]! >= 3) secured++;
      if (me.flowers.length === 0) secured += 0.6;
      else secured += me.flowers.filter((f) => ((kindOf(f) - 34) % 4) === me.wind).length;
      if (closed) secured += 0.8;
      if (secured >= min) plans.push({ id: 'free', label: 'Common hand', shape: 'standard', allowed: base, value: table(Math.floor(secured) + 1) });
      for (const s of suits) {
        plans.push({ id: `flush${s}`, label: 'Mixed One Suit', shape: 'standard', allowed: flush(s), value: table(Math.min(13, 3 + Math.floor(secured))) });
        plans.push({ id: `pure${s}`, label: 'All One Suit', shape: 'standard', allowed: pure(s), value: table(7 + Math.floor(secured / 2)) });
      }
      plans.push({ id: 'pungs', label: 'All Pungs', shape: 'pungs', allowed: base, value: table(3 + Math.floor(secured)) });
      if (rules.forms.sevenPairs && closed) plans.push({ id: 'pairs', label: 'Seven Pairs', shape: 'pairs', allowed: base, value: table(4) });
      break;
    }
    case 'shanghai': {
      const baseF = Number(opts['base'] ?? 2) + (me.flowers.length || (opts['noFlowerBonus'] ? 10 : 0));
      const v = (fan: number) => Math.min(Number(opts['fence'] ?? 100), baseF * 2 ** fan);
      const closedFan = closed ? 1 : 0;
      if (opts['requirement'] === 'any') plans.push({ id: 'free', label: 'Any hand', shape: 'standard', allowed: base, value: v(closedFan) });
      for (const s of suits) {
        plans.push({ id: `flush${s}`, label: 'Mixed One Suit', shape: 'standard', allowed: flush(s), value: v(1 + closedFan) });
        plans.push({ id: `pure${s}`, label: 'Pure One Suit', shape: 'standard', allowed: pure(s), value: v(3 + closedFan) });
      }
      plans.push({ id: 'pungs', label: 'All Pungs', shape: 'pungs', allowed: base, value: v(1 + closedFan) });
      if (closed) plans.push({ id: 'pairs', label: 'Seven Pairs', shape: 'pairs', allowed: base, value: v(3) });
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
  }
  return plans.filter((p) => meldsCompatible(melds, p));
}

// ───────────────────────────── evaluation ─────────────────────────────

interface Eval {
  plan: Plan;
  shanten: number;
  ukeire: number;
  ev: number;
}

/** Evaluate a 13-tile (3n+1) concealed hand against every plan. */
function evaluateHand(ctx: Ctx, counts: number[], melds: Meld[]): Eval[] {
  const plans = plansFor(ctx, melds, counts);
  const res: Eval[] = [];
  for (const plan of plans) {
    const { shanten, ukeire } = planUkeire(counts, melds.length, plan, ctx.seen);
    if (shanten >= 7) continue;
    res.push({ plan, shanten, ukeire, ev: winChance(shanten, ukeire, ctx.tilesLeft) * plan.value });
  }
  res.sort((a, b) => b.ev - a.ev);
  return res;
}

interface DiscardScore {
  kind: Kind;
  best: Eval | null;
  danger: number;
  score: number;
}

function keepValue(ctx: Ctx, k: Kind): number {
  const { view } = ctx;
  let v = 0;
  if (view.doraIndicators.some((i) => doraFromIndicator(kindOf(i)) === k)) v += 900;
  if (k >= 27) v -= 40; // loose honors are the first to go when otherwise equal
  else {
    const n = k % 9;
    if (n === 0 || n === 8) v -= 25;
    else if (n >= 3 && n <= 5) v += 15;
  }
  return v;
}

function scoreDiscards(ctx: Ctx, counts14: number[], kinds: Kind[], melds: Meld[]): DiscardScore[] {
  const out: DiscardScore[] = [];
  const skill = ctx.persona.skill;
  for (const k of kinds) {
    counts14[k]!--;
    const evals = evaluateHand(ctx, counts14, melds);
    counts14[k]!++;
    const best = evals[0] ?? null;
    const danger = ctx.threats.length ? totalDanger(ctx.view, k, ctx.threats, ctx.seen) : 0;
    let score = best ? best.ev * 10 : -1e6;
    if (best && skill < 0.35) score = -best.shanten * 1000 + best.ukeire * 3;
    score += keepValue(ctx, k) * 0.01 * (best?.plan.value ?? 1000) * 0.02;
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
  const valueScale = ctx.view.variant === 'riichi' ? 3900 : best.plan.value;
  const valueFactor = Math.min(2, best.plan.value / valueScale);
  let push: number;
  if (s <= 0) push = 0.7 + 0.25 * valueFactor;
  else if (s === 1) push = 0.25 + 0.3 * valueFactor;
  else push = 0.05;
  push += (p.aggression - 0.5) * 0.4;
  const fold = Math.max(0, Math.min(1, maxThreat * (1 - push)));
  return fold * (0.4 + 0.6 * p.defense);
}

function turnDecision(ctx: Ctx, o: TurnOptions): Action {
  const { view, persona, rand } = ctx;
  if (o.tsumo) return { type: 'tsumo' };
  const melds = myMelds(ctx);
  const tiles = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])];
  const counts = countIds(tiles);

  if (o.kyuushu) {
    const distinct = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33].filter((k) => counts[k]! > 0).length;
    if (distinct < 11 || persona.aggression < 0.5) return { type: 'kyuushu' };
  }

  const kinds = [...new Set(o.discard.map(kindOf))];
  const scored = scoreDiscards(ctx, counts, kinds, melds);
  scored.sort((a, b) => b.score - a.score);
  const top = scored[0]!;
  const fold = foldWeight(ctx, top.best);
  if (fold > 0) {
    const maxScore = Math.max(...scored.map((s) => s.score));
    const scale = Math.max(1, Math.abs(maxScore));
    for (const s of scored) s.score = (s.score / scale) * (1 - fold) * 10 - s.danger * fold * 3;
    scored.sort((a, b) => b.score - a.score);
  }
  // occasional imperfection for gentler personas
  let choice = scored[0]!;
  if (scored.length > 1 && rand() < (1 - persona.skill) * 0.22) choice = scored[Math.min(scored.length - 1, 1 + Math.floor(rand() * 2))]!;

  // kans: only when they do not set the hand back, and not while defending
  const pr = view.players[ctx.seat]!;
  const shantenNow = top.best?.shanten ?? 9;
  for (const k of o.ankan) {
    if (pr.riichi) return { type: 'ankan', kind: k }; // the engine only offers wait-preserving kans
    const c = counts.slice();
    c[k] = 0;
    const after = evaluateHand(ctx, c, [...melds, { type: 'ankan', tiles: [k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 3] }])[0];
    if (fold < 0.3 && after && after.shanten <= shantenNow) return { type: 'ankan', kind: k };
  }
  for (const t of o.kakan) {
    const k = kindOf(t);
    const c = counts.slice();
    c[k]!--;
    const upgraded = melds.map((m) => (m.type === 'pon' && kindOf(m.tiles[0]!) === k ? { ...m, type: 'kakan' as const, tiles: [...m.tiles, t] } : m));
    const after = evaluateHand(ctx, c, upgraded)[0];
    if (fold < 0.2 && after && after.shanten <= shantenNow) return { type: 'kakan', tile: t };
  }

  // riichi
  if (o.riichi.length) {
    const riichiKinds = [...new Set(o.riichi.map(kindOf))];
    let bestR: { k: Kind; live: number } | null = null;
    for (const k of riichiKinds) {
      const c = counts.slice();
      c[k]!--;
      const waits = waitsOf(c, rulesOf(view).forms);
      const live = waits.reduce((a, w) => a + ctx.seen.unseen[w]!, 0);
      const danger = ctx.threats.length ? totalDanger(view, k, ctx.threats, ctx.seen) : 0;
      const adj = live - danger * 0.8;
      if (!bestR || adj > bestR.live) bestR = { k, live: adj };
    }
    if (bestR) {
      const liveWaits = bestR.live;
      const wantRiichi = liveWaits >= 1 && (rand() < 0.55 + 0.45 * persona.riichi || liveWaits >= 4);
      const otherRiichi = ctx.threats.some((t) => t.level >= 1);
      if (wantRiichi && !(otherRiichi && liveWaits < 2 && persona.aggression < 0.5)) {
        return { type: 'discard', tile: pickTile(view, o.riichi, bestR.k), riichi: true };
      }
    }
  }
  return { type: 'discard', tile: pickTile(view, o.discard, choice.kind) };
}

function claimDecision(ctx: Ctx, o: ClaimOptions): Action {
  const { view, persona } = ctx;
  if (o.ron) return { type: 'ron' };
  const melds = myMelds(ctx);
  const counts = countIds(view.hand);
  const now = evaluateHand(ctx, counts, melds)[0];
  const fold = foldWeight(ctx, now ?? null);
  if (fold > 0.45) return { type: 'pass' };
  const tile = o.tile;
  const k = kindOf(tile);

  type Cand = { action: Action; ev: number; shanten: number };
  const cands: Cand[] = [];
  const simulate = (used: TileId[], type: Meld['type']): Eval | null => {
    const c = counts.slice();
    for (const t of used) c[kindOf(t)]!--;
    const meld: Meld = { type, tiles: [...used, tile], called: tile, from: o.from };
    const nm = [...melds, meld];
    // after a call we must discard: take the best discard
    let best: Eval | null = null;
    for (let d = 0; d < 34; d++) {
      if (!c[d]) continue;
      c[d]!--;
      const e = evaluateHand(ctx, c, nm)[0];
      c[d]!++;
      if (e && (!best || e.ev > best.ev)) best = e;
    }
    return best;
  };
  for (const pair of o.pon) {
    const e = simulate(pair, 'pon');
    if (e) cands.push({ action: { type: 'pon', tiles: pair }, ev: e.ev, shanten: e.shanten });
  }
  for (const pair of o.chi) {
    const e = simulate(pair, 'chi');
    if (e) cands.push({ action: { type: 'chi', tiles: pair }, ev: e.ev, shanten: e.shanten });
  }
  if (o.minkan) {
    const used = view.hand.filter((t) => kindOf(t) === k).slice(0, 3);
    const c = counts.slice();
    c[k] = 0;
    const nm: Meld[] = [...melds, { type: 'minkan', tiles: [...used, tile], called: tile, from: o.from }];
    const e = evaluateHand(ctx, c, nm)[0];
    const kongBonus = view.variant === 'sichuan' ? 1.35 : view.variant === 'riichi' ? 0.9 : 1.05;
    if (e) cands.push({ action: { type: 'minkan' }, ev: e.ev * kongBonus, shanten: e.shanten });
  }
  if (!cands.length) return { type: 'pass' };
  cands.sort((a, b) => b.ev - a.ev);
  const best = cands[0]!;
  const nowEv = now?.ev ?? 0;
  // calling gives up the closed-hand option: require a margin, smaller for call-happy personas
  const margin = 1.25 - 0.45 * persona.calls;
  if (best.ev > nowEv * margin && best.shanten <= (now?.shanten ?? 9)) return best.action;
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

/** Decide an action for the viewer's pending decision. */
export function decide(view: PlayerView, persona: Persona, rand: Random = Math.random): Action {
  const o = view.options;
  if (!o || view.seat === null) throw new Error('no decision pending');
  const seat = view.seat;
  const seen = seenCounts(view);
  const ctx: Ctx = { view, seat, persona, seen, threats: assessThreats(view, seat), rand, tilesLeft: view.wall.remaining };
  switch (o.kind) {
    case 'turn':
      return turnDecision(ctx, o);
    case 'claim':
      return claimDecision(ctx, o);
    case 'exchange':
      return exchangeDecision(ctx);
    case 'dingque':
      return dingqueDecision(ctx, o.suggested);
    case 'continue':
      return { type: 'continue' };
  }
}

/** Best plan for display ("hint") purposes. */
export function describePlan(view: PlayerView, persona: Persona): { label: string; shanten: number; allowed: boolean[] } | null {
  if (view.seat === null) return null;
  const ctx: Ctx = { view, seat: view.seat, persona, seen: seenCounts(view), threats: [], rand: Math.random, tilesLeft: view.wall.remaining };
  const tiles = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])].filter((t) => t < 136);
  const e = evaluateHand(ctx, countIds(tiles), myMelds(ctx))[0];
  return e ? { label: e.plan.label, shanten: e.shanten, allowed: e.plan.allowed } : null;
}

export { getVariant };
