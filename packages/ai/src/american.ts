/** Card play for the house players and coach. Only the rack and public table are available. */
import {
  americanPlan, isBonusId, isJoker, JOKER, kindOf, kindToString, previewWin, tileToString, waitOutlook,
  type Action, type AmericanPlan, type Meld, type PlayerView, type TileId,
} from '@mahjong/engine';
import { rulesOf, seenCounts } from './analysis.ts';
import { lapses, wobble, type Persona } from './personas.ts';

interface Advice {
  say: string;
  tile?: TileId;
  action?: string;
  callTiles?: TileId[];
  exchange?: TileId[];
  count?: number;
}

/** How far a full misreading moves a tile's worth (a tile the plan keeps is worth 25) and a call's merit. */
const TILE_ERROR = 36;
const MERIT_ERROR = 1.6;

const ck = (t: TileId) => isBonusId(t) ? 34 : kindOf(t);
const tile = (t: TileId) => '[' + tileToString(t, false) + ']';
const rack = (v: PlayerView) => v.drawn === null ? v.hand : [...v.hand, v.drawn];

/** `misjudged` is added to what each tile seems worth: 0 for a player who reads the rack perfectly. */
function spareFirst(view: PlayerView, plan: AmericanPlan | null, defense: number, misjudged: () => number) {
  const tiles = rack(view);
  const unseen = seenCounts(view).unseen;
  const matches = new Map<number, number>();
  for (const t of tiles) matches.set(ck(t), (matches.get(ck(t)) ?? 0) + 1);
  // Keep doubles and flexible wildcards for a pivot. Spare tiles already on
  // show in other players' exposures cannot fill a second group for them.
  const cost = (t: TileId) => {
    const k = ck(t);
    if (isJoker(t)) return plan?.keep.includes(t) ? 40 : 14;
    let weight = plan?.keep.includes(t) ? 25 : 0;
    weight += matches.get(k)! + (isBonusId(t) ? 2 : 0);
    if (view.phase === 'turn') {
      for (const p of view.players) if (p.seat !== view.seat) {
        const threat = p.melds.length;
        if (p.melds.some((m) => m.tiles.some((id) => ck(id) === k))) weight -= defense * threat;
        else if (threat >= 2 && !unseen[k]) weight += defense;
      }
    }
    return weight + unseen[k]! * 0.18;
  };
  const worth = new Map(tiles.map((t) => [t, cost(t) + misjudged()]));
  return tiles.toSorted((a, b) => worth.get(a)! - worth.get(b)!);
}

function exposure(view: PlayerView, tiles: TileId[]): Meld {
  if (view.options?.kind !== 'claim') throw new Error('Expected a claim');
  const { tile: called, from } = view.options;
  return { type: 'expose', called, from, tiles: [...tiles, called] };
}

function afterCall(view: PlayerView, tiles: TileId[]) {
  const melds = [...view.players[view.seat!]!.melds, exposure(view, tiles)];
  return americanPlan(view, view.hand.filter((t) => !tiles.includes(t)), melds);
}

function choose(view: PlayerView, plan: AmericanPlan | null, persona?: Persona, rand: () => number = Math.random): Action {
  const o = view.options;
  if (!o || view.seat === null) throw new Error('No card decision');
  if (o.kind === 'continue') return { type: 'continue' };
  const { misread, overlook, notice } = lapses(persona?.skill ?? 1);
  const misjudged = (scale: number) => (misread > 0 ? misread * scale * wobble(rand) : 0);
  const overlooked = () => overlook > 0 && rand() < overlook;
  if (o.kind === 'claim') {
    if (o.ron) return { type: 'ron' };
    if (overlooked()) return { type: 'pass' };
    let best: Action = { type: 'pass' };
    let gain = 0;
    for (const tiles of o.expose ?? []) {
      const next = afterCall(view, tiles);
      if (!next || next.blocked) continue;
      const locked = tiles.filter(isJoker).length;
      const penalty = next.distance <= 0 ? 0 : 0.18 + locked * 0.23 + (0.5 - (persona?.calls ?? 0.45)) * 0.65;
      const improvement = next.merit - (plan?.merit ?? -100) - penalty + misjudged(MERIT_ERROR);
      if (improvement > gain) {
        gain = improvement;
        best = { type: 'expose', tiles };
      }
    }
    return best;
  }
  const ordered = spareFirst(view, plan, (persona?.defense ?? 0.8) * notice, () => misjudged(TILE_ERROR));
  if (o.kind === 'exchange') {
    const naturals = ordered.filter((t) => !isJoker(t));
    const extra = naturals.filter((t) => !plan?.keep.includes(t)).length;
    const stage = o.charleston?.stage;
    if (stage === 'vote' || stage === 'offer') {
      const count = stage === 'vote' ? Number(extra >= 3) : Math.min(3, extra);
      return { type: 'exchange', tiles: [], count };
    }
    const n = o.charleston?.blind ? Math.min(extra, o.count) : o.count;
    return { type: 'exchange', tiles: naturals.slice(0, n) };
  }
  if (o.kind !== 'turn') throw new Error('Unknown card decision');
  if (o.tsumo) return { type: 'tsumo' };
  let best: Action | null = null;
  let merit = plan?.merit ?? -100;
  for (const swap of overlooked() ? [] : o.redeem ?? []) {
    const hand = ordered.map((t) => t === swap.tile ? swap.joker : t);
    const next = americanPlan(view, hand);
    if (next && next.merit >= merit && (!plan?.keep.includes(swap.tile) || next.merit > merit)) {
      merit = next.merit;
      best = { type: 'redeem', ...swap };
    }
  }
  if (best) return best;
  // Once swaps are finished, a discarded joker cannot give anyone the last win.
  if (!view.wall.remaining) {
    const joker = o.discard.find(isJoker);
    if (joker !== undefined) return { type: 'discard', tile: joker };
  }
  return { type: 'discard', tile: ordered.find((t) => o.discard.includes(t))! };
}

export function americanMove(view: PlayerView, persona?: Persona, rand?: () => number): Action {
  return choose(view, americanPlan(view, rack(view)), persona, rand);
}

function waitsText(view: PlayerView, discard: TileId) {
  const rest = rack(view).filter((t) => t !== discard);
  const unseen = seenCounts(view).unseen;
  const wins = waitOutlook(view, rest).filter((w) => (w.ron || w.tsumo) && unseen[w.kind]);
  if (!wins.length) return '';
  const names = wins.map(({ kind }) => kind === 34 ? 'any flower' : kind === JOKER ? 'a self-drawn joker' : '[' + kindToString(kind) + ']');
  return 'Win on ' + names.join(' or ') + '.';
}

/** Point to concrete gaps in this rack, giving natural-only groups priority. */
function target(view: PlayerView, plan: AmericanPlan | null) {
  if (!plan) return 'Check the Garden card for a compatible line.';
  if (plan.blocked) return 'The visible tiles block every compatible line. Watch for a joker trade.';
  const gaps = plan.groups.filter(({ kind, count }) =>
    plan.keep.filter((t) => ck(t) === kind).length < count);
  const fixed = gaps.filter((g) => g.count < 3);
  const unseen = seenCounts(view).unseen;
  const needs = fixed.length ? fixed : gaps.filter(g => unseen[g.kind]);
  const names = needs.map(({ kind }) => kind === 34 ? 'flowers' : '[' + kindToString(kind) + ']');
  if (!fixed.length && plan.neededJokers) {
    names.push(plan.neededJokers === 1 ? 'one more joker' : plan.neededJokers + ' more jokers');
  }
  if (!names.length) return 'Keep the tiles for ' + plan.name + '.';
  const list = names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names.at(-1);
  if (fixed.length) return 'For ' + plan.name + ', look for ' + list + '. Jokers cannot fill singles or pairs.';
  if (plan.neededJokers) return 'For ' + plan.name + ', look for ' + list + '.';
  if (!unseen[JOKER]) return 'Build up ' + list + ' for ' + plan.name + '.';
  return 'Build up ' + list + ' for ' + plan.name + '. Jokers can help here.';
}

export function americanAdvice(view: PlayerView): Advice {
  const plan = americanPlan(view, rack(view));
  const move = choose(view, plan);
  const action = move.type;
  const name = plan?.name ?? 'your card line';
  switch (move.type) {
    case 'ron':
    case 'tsumo': {
      const tsumo = action === 'tsumo';
      const kind = ck(tsumo ? view.drawn! : view.claimTile!);
      const score = previewWin(view, { concealed: view.hand, kind, tsumo });
      const payment = tsumo ? 'Everyone pays double for a self-draw.' : 'The discarder pays double.';
      const win = score ? score.items[0]!.name + ' and collect ' + (score.value * (rulesOf(view).stakes ?? 1)).toLocaleString('en-US') + ' points' : 'this line';
      return { say: 'Declare Mahjong for ' + win + '. ' + payment, action };
    }
    case 'exchange': {
      const c = view.options?.kind === 'exchange' ? view.options.charleston : undefined;
      const { count, tiles } = move;
      if (c?.stage === 'vote') return {
        count, action,
        say: count ? 'Vote for a second round. You can still pass three spares while building ' + name + '.'
          : 'Stop here. Another round would break into the tiles you need for ' + name + '.',
      };
      if (c?.stage === 'offer') return {
        count, action,
        say: count ? 'Offer ' + count + ' across. The smaller offer decides how many tiles you both pass.'
          : 'Offer zero. Keep your tiles for ' + name + '.',
      };
      const n = c?.blind ? c.blind - tiles.length : 0;
      const send = tiles.length ? 'Pass ' + tiles.map(tile).join(' ') + '. ' : '';
      const why = n ? 'Forward ' + n + ' unseen to protect ' + name + '.'
        : tiles.some((t) => plan?.keep.includes(t)) ? 'This pass is required. Recheck ' + name + ' after you receive the next tiles.'
        : target(view, plan);
      return { say: send + why, exchange: tiles };
    }
    case 'redeem':
      return {
        say: 'Swap ' + tile(move.tile) + ' for the exposed joker. You can use a joker in any matching group of three or more.',
        action, callTiles: [move.tile, move.joker],
      };
    case 'expose': {
      const next = afterCall(view, move.tiles)!;
      const size = ['', '', '', 'pung', 'kong', 'quint', 'sextet'][move.tiles.length + 1];
      return {
        say: 'Expose a ' + size + ' with ' + move.tiles.map(tile).join(' ') + ' for ' + next.name + '. Discard next without drawing.',
        action, callTiles: move.tiles,
      };
    }
    case 'pass':
      return {
        say: plan?.concealed ? 'Pass. ' + name + ' must stay concealed until you win.'
          : 'Pass. Keep your options open for ' + name + ' instead of locking in this group.',
        action,
      };
    case 'discard': {
      if (!view.wall.remaining) {
        const why = isJoker(move.tile) ? 'Nobody can claim a joker.' : 'Only a win can claim the last discard.';
        return { say: 'Discard ' + tile(move.tile) + '. The wall is empty. ' + why, tile: move.tile };
      }
      const finish = plan && plan.distance <= 0 ? waitsText(view, move.tile) : '';
      const why = finish ? 'Aim for ' + name + '. ' + finish : target(view, plan);
      return { say: 'Discard ' + tile(move.tile) + '. ' + why, tile: move.tile };
    }
    default:
      return { say: 'Continue to the next hand.', action };
  }
}
