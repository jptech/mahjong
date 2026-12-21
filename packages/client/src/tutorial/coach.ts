/**
 * Practice coach: during an ordinary game, suggests what the strongest house player would do and
 * explains why in a sentence. The move comes from the AI; the explanation from the same public
 * facts a player can see (what the hand needs, what is still unseen, who is threatening to win).
 */
import { explain, persona, seenCounts, type Explanation, type PlanInfo, type Threat } from '@mahjong/ai';
import { countIds, getVariant, kindOf, type Action, type PlayerView, type Seat, type TileId } from '@mahjong/engine';
import { discardField, discardHint, waysNote, winningLeft, type DiscardField, type DiscardHint } from '../state/hints.ts';
import { kindNotation, SUIT_NAMES } from '../tiles/names.ts';
import { callWord } from '../state/words.ts';

export interface Advice {
  /** What to do and why. [notation] renders tiles. */
  say: string;
  /** Tile to point at (a discard). */
  tile?: TileId;
  /** Button to point at (action type: 'pon', 'pass', 'tsumo', 'riichi'…). */
  action?: string;
}

const kn = kindNotation;
const tn = (id: TileId) => kn(kindOf(id));

const waitsText = (waits: { kind: number }[]) => waits.map((w) => kn(w.kind)).join(' ');

/** "3 unseen", or what it means when none are. */
const unseenWords = (n: number) => (n === 0 ? 'none left' : `${n} unseen`);

/** What a discard leaves when it does not leave the hand ready to win. */
function distanceText(h: DiscardHint | null): string {
  if (!h) return '';
  if (h.waits.length && h.ways === 'none') {
    // complete in shape, but the rules would not accept the win
    return ` That leaves the hand one tile from complete on ${waitsText(h.waits)}, but ${noWinWords(h.reason)}, so it still has to change.`;
  }
  if (!h.waits.length && h.shanten === 1) return ' That leaves you one tile from ready.';
  return '';
}

/** "you are ready, waiting on ▢ ▢ (5 unseen)", with whatever limits the win. */
function readyClause(h: DiscardHint, field: DiscardField | null): string {
  const left = winningLeft(h);
  const note = waysNote(h);
  if (left === 0) return `you are ready on ${waitsText(h.waits)}, but every copy that wins is already in view, so plan to change your wait.`;
  // only worth saying when another discard would also be ready, and none of them does better
  const best = field && field.readyChoices > 1 && (field.winning ?? 0) <= left ? ' No other discard leaves more winning tiles.' : '';
  return `you are ready, waiting on ${waitsText(h.waits)} (${unseenWords(left)}).${note ? ` ${note}` : best}`;
}

/** Why a complete shape would not be a win, as a clause. */
function noWinWords(reason: string | undefined): string {
  switch (reason) {
    case 'No yaku':
      return 'it has no yaku';
    case 'Needs a flush, All Pungs or Seven Pairs':
      return 'it is not a flush, All Pungs or Seven Pairs';
    case 'Still holding tiles of the missing suit':
      return 'you still hold tiles of your missing suit';
    default:
      return reason ? `it ${reason.charAt(0).toLowerCase()}${reason.slice(1)}` : 'it would not be a legal win';
  }
}

const FLUSHES = ['Half Flush', 'Mixed One Suit', 'Full Flush', 'All One Suit', 'Pure One Suit'];
/** Plans that are a hand a player would know by name (the rest are "whatever wins"). */
const NAMED = [...FLUSHES, 'All Simples', 'All Triplets', 'All Pungs', 'Seven Pairs'];

/** Plain words for the hand the house player would aim for. */
function planWords(label: string, allowed: boolean[]): string {
  const suit = [0, 1, 2].find((s) => allowed[s * 9]);
  const name = suit === undefined ? '' : SUIT_NAMES[suit]!.plural.toLowerCase();
  switch (label) {
    case 'Half Flush':
    case 'Mixed One Suit':
      return `${label} (${name} and honors only)`;
    case 'Full Flush':
    case 'All One Suit':
    case 'Pure One Suit':
      return `${label} (${name} only)`;
    case 'All Simples':
      return `${label} (only tiles 2 to 8)`;
    default:
      return label;
  }
}

/**
 * Whether to speak of the hand as "the hand you're building". A named hand is only an idea until
 * the tiles are nearly there: said on the first turn, it sounds like a rule. Where the rules demand
 * one of a few hands, a flush is the plan from the start.
 */
function committed(plan: PlanInfo | null, x: Explanation): plan is PlanInfo {
  if (!plan || !NAMED.includes(plan.label)) return false;
  // a flush shows in the tiles held; pairs and pungs are a plan only once most of them are made
  return plan.shanten <= 2 || (!x.freeHand && FLUSHES.includes(plan.label));
}

const list = (parts: string[]) => (parts.length <= 2 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);

/** "Madame Fox has declared riichi", "General Tiger has three sets showing, all bamboo". */
function threatWords(view: PlayerView, threats: Threat[], nameOf: (s: Seat) => string): string {
  const number = ['no', 'one', 'two', 'three', 'four'];
  const riichi = threats.filter((t) => view.players[t.seat]!.riichi).map((t) => nameOf(t.seat));
  const parts: string[] = [];
  if (riichi.length) parts.push(`${list(riichi)} ${riichi.length > 1 ? 'have' : 'has'} declared riichi`);
  for (const t of threats) {
    const p = view.players[t.seat]!;
    if (p.riichi) continue;
    const open = p.melds.filter((m) => m.type !== 'ankan');
    const n = number[open.length] ?? `${open.length}`;
    // sets in one suit and none in another is how a flush looks from across the table
    const honors = open.some((m) => kindOf(m.tiles[0]!) >= 27);
    const flush = t.flush !== null ? `, ${honors ? 'only' : 'all'} ${SUIT_NAMES[t.flush]!.plural.toLowerCase()}${honors ? ' and honors' : ''}` : '';
    parts.push(`${nameOf(t.seat)} has ${n} sets showing${flush}`);
  }
  return list(parts);
}

/** Why safety outweighs the hand, by how far the hand is from ready. */
function riskWords(x: Explanation): string {
  const s = x.plan?.shanten ?? 9;
  if (s <= 0) return 'You stay ready without risking it.';
  if (s === 1) return 'Your hand is not ready yet, so the safer tile is the better trade.';
  return 'Your own hand is too far from ready to be worth the risk.';
}

/** How hard a single tile is to match, next to the other single tiles in the hand. */
function hardestSingle(c: number[], unseen: number[], k: number): 'only' | 'tied' | null {
  const others = c.flatMap((n, kind) => (n === 1 && kind !== k ? [unseen[kind] ?? 0] : []));
  if (!others.length) return null;
  const least = Math.min(...others);
  const mine = unseen[k] ?? 0;
  return mine < least ? 'only' : mine === least ? 'tied' : null;
}

/** Why discard this tile? The first fact that applies, said of "it". */
function discardReason(view: PlayerView, tile: TileId, x: Explanation, h: DiscardHint | null, nameOf: (s: Seat) => string): string {
  const me = view.seat!;
  const k = kindOf(tile);
  const missing = view.players[me]!.missingSuit;
  if (missing !== null && missing !== undefined && k < 27 && Math.floor(k / 9) === missing) {
    return `it is in your missing suit, and every one of those must go before you can win.`;
  }
  const held = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])].filter((t) => t < 136);
  const c = countIds(held);
  const all = seenCounts(view).unseen;
  const unseen = all[k] ?? 0;
  const plan = x.plan;

  // safety first, when safety is what decided it
  const threats = x.threats.filter((t) => t.level >= 0.6);
  if (x.defensive && threats.length) {
    const who = threatWords(view, threats, nameOf);
    if (threats.every((t) => t.safe.has(k))) {
      const theirs = threats.every((t) => view.players[t.seat]!.discards.some((d) => kindOf(d.tile) === k));
      const many = threats.length > 1;
      const why = theirs
        ? `${many ? 'they have each' : 'they have'} discarded one, and a player may not win on a tile they have thrown away`
        : `it has gone by since they declared, and a player in riichi may not win on a tile they let pass`;
      return `${who}, and it is safe: ${why}. ${riskWords(x)}`;
    }
    if (k >= 27 && unseen === 0) return `${who}, and every other copy of it is already in view, so it is all but certain to be safe. ${riskWords(x)}`;
    return `${who}, and of your tiles it is among the least likely to be the one they need. ${riskWords(x)}`;
  }

  const copies = unseen === 0 ? 'no more copies are' : unseen === 1 ? 'only one more copy is' : `${unseen} more copies are`;
  if (committed(plan, x)) {
    if (!plan.allowed[k]) return `it doesn’t fit the hand you’re building, ${planWords(plan.label, plan.allowed)}.`;
    if (plan.shape === 'pairs' && c[k]! >= 3) return `Seven Pairs uses two of a kind, so the third copy is spare.`;
    if ((plan.shape === 'pairs' || plan.shape === 'pungs') && c[k] === 1) {
      const rank = hardestSingle(c, all, k);
      const needs = plan.shape === 'pairs' ? 'Seven Pairs needs a partner for every tile' : `${plan.label} needs two more of every single tile`;
      if (unseen === 0) return `${needs}, and this one has none left to find: every other copy is in view.`;
      if (rank === 'only') return `${needs}, and of your single tiles this is the hardest to match: ${copies} unseen.`;
      if (rank === 'tied') return `${needs}, and none of your single tiles is harder to match: ${copies} unseen.`;
    }
  }
  if (plan?.shape !== 'pairs' && plan?.shape !== 'pungs') {
    if (k >= 27 && c[k] === 1) {
      return unseen < 2
        ? `it is a lone honor that can no longer become a set: ${copies} unseen.`
        : `it is a lone honor, and becomes a set only if two more turn up.`;
    }
    if (k < 27 && c[k] === 1) {
      const n = k % 9;
      const near = [-2, -1, 1, 2].some((d) => n + d >= 0 && n + d <= 8 && (c[k + d] ?? 0) > 0);
      if (!near) return `it has no neighbours to build a run with.`;
      if (n === 0 || n === 8) return `it is an end tile, which fits fewer runs than the tiles beside it.`;
    }
  }
  if (h && !h.waits.length && h.improving > 0) return `it costs your hand the least: ${h.improving} unseen tiles would still improve it.`;
  return `it is the tile your hand needs least.`;
}

export function advise(view: PlayerView, nameOf: (s: Seat) => string): Advice | null {
  const o = view.options;
  if (!o || view.seat === null || o.kind === 'continue') return null;
  let x: Explanation;
  try {
    x = explain(view, persona('owl'), () => 0.5);
  } catch {
    return null;
  }
  const a = x.action;
  const v = view.variant;
  switch (a.type) {
    case 'tsumo':
      return { say: `Your hand is complete. Press the ${callWord(v, 'tsumo')} button to win.`, action: 'tsumo' };
    case 'ron':
      return { say: `That tile completes your hand. Press the ${callWord(v, 'ron')} button to win with it.`, action: 'ron' };
    case 'kyuushu':
      return { say: 'You hold nine different terminals and honors: you may call the hand off and redeal.', action: 'kyuushu' };
    case 'ankan':
    case 'kakan':
    case 'minkan':
    {
      const kong = callWord(v, 'kan').toLowerCase();
      const rules = getVariant(v).coreRules(view.config.opts);
      const dora = rules.kanDora ? ' and a new dora indicator is turned over' : '';
      // where a ruleset pays for kongs on the spot, that is the best reason to make one
      const pays = getVariant(v).kanTransfers ? ' At this table a kong is paid for at once.' : '';
      const say =
        (a.type === 'ankan'
          ? `Declare the concealed ${kong}: four of a kind count as one set and your hand stays closed. You draw a replacement tile${dora}.`
          : a.type === 'kakan'
            ? `Add it to your ${callWord(v, 'pon').toLowerCase()} to make a ${kong}: you draw a replacement tile${dora}.`
            : `Take it for a ${kong}: four of a kind count as one set, and you draw a replacement tile${dora}.`) + pays;
      return { say, action: a.type === 'minkan' ? 'minkan' : a.type };
    }
    case 'pon':
    case 'chi': {
      const word = callWord(v, a.type);
      const plan = x.plan;
      // name the aim only when a called set can serve it: never Seven Pairs, never a closed hand
      const aims = a.type === 'pon' ? [...FLUSHES, 'All Simples', 'All Triplets', 'All Pungs'] : [...FLUSHES, 'All Simples'];
      const toward = committed(plan, x) && aims.includes(plan.label) ? planWords(plan.label, plan.allowed) : null;
      const closer = plan && x.before && plan.shanten < x.before.shanten;
      const aim = closer
        ? plan!.shanten === 0
          ? `the set makes your hand ready${toward ? `, as ${toward}` : ''}`
          : `the set brings you a tile closer${toward ? ` to ${toward}` : ' to ready'}`
        : toward
          ? `the set turns your hand toward ${toward}, which is worth more`
          : 'the set makes your hand worth more';
      return { say: `${word} it: ${aim}.`, action: a.type };
    }
    case 'pass': {
      if (o.kind !== 'claim') return null;
      const can = o.ron || o.pon.length || o.chi.length || o.minkan;
      if (!can) return null;
      const threats = x.threats.filter((t) => t.level >= 0.6);
      const closed = view.players[view.seat]!.melds.every((m) => m.type === 'ankan');
      const closer = x.plan && x.before && x.plan.shanten < x.before.shanten;
      const rules = getVariant(v).coreRules(view.config.opts);
      let why: string;
      if (x.defensive && threats.length) why = `${threatWords(view, threats, nameOf)}, so keep your hand whole and your safe tiles rather than commit to a call`;
      else if (!closer) why = 'taking it would not bring you closer to a win';
      else if (rules.riichi && closed) why = 'it would bring you closer, but an open hand cannot declare riichi and scores less; this one is better kept closed';
      else if (x.before && committed(x.before, x)) why = `it would bring you closer, but the hand you are building, ${planWords(x.before.label, x.before.allowed)}, is worth more without it`;
      else if (closed) why = 'it would bring you a tile closer, but it would also show your hand, and this one is worth more kept concealed for now';
      else why = 'it would bring you a tile closer, but on balance the hand does better without it';
      return { say: `Let ${tn(o.tile)} go: ${why}.`, action: 'pass' };
    }
    case 'discard': {
      const me = view.players[view.seat]!;
      if (a.riichi) {
        const h = discardHint(view, a.tile, { riichi: true });
        const plain = discardHint(view, a.tile);
        const field = discardField(view, { riichi: true });
        const gives = plain && plain.ways !== 'any' && !plain.furiten
          ? ' Riichi gives the hand its yaku, so it can win on a discard as well as a draw.'
          : h?.furiten
            ? ''
            : ' Riichi adds a han, and a chance at ura dora.';
        const ready = h && h.waits.length && h.ways !== 'none' ? ` Then ${readyClause(h, field)}` : '';
        return { say: `Declare riichi and discard ${tn(a.tile)}.${ready}${gives}`, tile: a.tile, action: 'riichi' };
      }
      // after riichi the hand is locked: there is nothing to choose
      if (me.riichi && o.kind === 'turn' && o.discard.length === 1) {
        return { say: `You have declared riichi, so your hand is locked: a tile that does not win goes straight back. Discard ${tn(a.tile)}.`, tile: a.tile };
      }
      // while folding, the shape of the hand is beside the point
      const h = x.defensive ? null : discardHint(view, a.tile);
      const missing = me.missingSuit !== null && kindOf(a.tile) < 27 && Math.floor(kindOf(a.tile) / 9) === me.missingSuit;
      if (h && h.waits.length && h.ways !== 'none' && !missing) {
        return { say: `Discard ${tn(a.tile)} and ${readyClause(h, discardField(view))}`, tile: a.tile };
      }
      const reason = discardReason(view, a.tile, x, h, nameOf);
      const after = h && h.waits.length && h.ways !== 'none' ? ` Then ${readyClause(h, discardField(view))}` : distanceText(h);
      return { say: `Discard ${tn(a.tile)}: ${reason}${after}`, tile: a.tile };
    }
    case 'exchange': {
      const suit = SUIT_NAMES[Math.floor(kindOf(a.tiles[0]) / 9)]!.plural.toLowerCase();
      return { say: `Pass ${a.tiles.map(tn).join(' ')}: your weakest suit is ${suit}, so these cost you least.` };
    }
    case 'dingque': {
      const counts = [0, 1, 2].map((s) => view.hand.filter((t) => t < 108 && Math.floor(kindOf(t) / 9) === s).length);
      const name = SUIT_NAMES[a.suit]!.plural.toLowerCase();
      const n = counts[a.suit]!;
      return {
        say: n === 0
          ? `Give up ${name}: you hold none, so you are already free of them.`
          : `Give up ${name}: you hold only ${n === 1 ? 'one' : n} of them, so you have the least to throw away.`,
      };
    }
    default:
      return null;
  }
}
