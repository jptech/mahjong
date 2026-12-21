/**
 * Practice coach: during an ordinary game, suggests what the strongest house player would do and
 * explains why in a sentence. The move comes from the AI; the explanation from the same public
 * facts a player can see (what the hand needs, what is still unseen, who is threatening to win).
 */
import { explain, persona, seenCounts, type Explanation, type Threat } from '@mahjong/ai';
import { countIds, kindOf, type Action, type PlayerView, type Seat, type TileId } from '@mahjong/engine';
import { discardHint, waysNote, type DiscardHint } from '../state/hints.ts';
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

function readyText(h: DiscardHint | null): string {
  if (!h) return '';
  if (h.waits.length && h.ways !== 'none') {
    const winning = h.waits.filter((w) => w.ron || w.tsumo);
    const left = winning.reduce((a, w) => a + w.left, 0);
    const note = waysNote(h);
    if (left === 0) return ` You would be ready on ${waitsText(h.waits)}, but every copy that wins is already in view, so plan to change your wait.`;
    return ` You would be ready, waiting on ${waitsText(h.waits)} (${left} unseen).${note ? ` ${note}` : ''}`;
  }
  if (h.waits.length) {
    // complete in shape, but the rules would not accept the win
    return ` That leaves the hand one tile from complete on ${waitsText(h.waits)}, but ${noWinWords(h.reason)}, so it still has to change.`;
  }
  if (h.shanten === 1) return ' That leaves you one tile from ready.';
  return '';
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

/** "Madame Fox has declared riichi", "General Tiger has three sets showing". */
function threatWords(view: PlayerView, threats: Threat[], nameOf: (s: Seat) => string): string {
  const number = ['no', 'one', 'two', 'three', 'four'];
  const parts = threats.map((t) => {
    const p = view.players[t.seat]!;
    if (p.riichi) return `${nameOf(t.seat)} has declared riichi`;
    const open = p.melds.filter((m) => m.type !== 'ankan');
    const suits = new Set(open.flatMap((m) => m.tiles.map(kindOf)).filter((k) => k < 27).map((k) => Math.floor(k / 9)));
    const n = number[open.length] ?? `${open.length}`;
    if (open.length === 2 && suits.size === 1) return `${nameOf(t.seat)} has two sets of ${SUIT_NAMES[[...suits][0]!]!.plural.toLowerCase()} showing`;
    return `${nameOf(t.seat)} has ${n} sets showing`;
  });
  if (parts.length <= 2) return parts.join(' and ');
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/** Why safety outweighs the hand, by how far the hand is from ready. */
function riskWords(x: Explanation): string {
  const s = x.plan?.shanten ?? 9;
  if (s <= 0) return 'You stay ready without risking it.';
  if (s === 1) return 'Your hand is not ready yet, so the safer tile is the better trade.';
  return 'Your own hand is too far from ready to be worth the risk.';
}

/** Why discard this tile? The first fact that applies, said of "it". */
function discardReason(view: PlayerView, tile: TileId, x: Explanation, nameOf: (s: Seat) => string): string {
  const me = view.seat!;
  const k = kindOf(tile);
  const missing = view.players[me]!.missingSuit;
  if (missing !== null && missing !== undefined && k < 27 && Math.floor(k / 9) === missing) {
    return `it is in your missing suit, and every one of those must go before you can win.`;
  }
  const held = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])].filter((t) => t < 136);
  const c = countIds(held);
  const unseen = seenCounts(view).unseen[k] ?? 0;
  const plan = x.plan;

  // safety first, when safety is what decided it
  const threats = x.threats.filter((t) => t.level >= 0.6);
  if (x.defensive && threats.length) {
    const who = threatWords(view, threats, nameOf);
    if (threats.every((t) => t.safe.has(k))) {
      return `${who}, and it cannot be the tile they win on: they have already discarded it or let it pass. ${riskWords(x)}`;
    }
    return `${who}, and of your tiles it is among the least likely to be the one they need. ${riskWords(x)}`;
  }

  if (plan && !plan.allowed[k] && NAMED.includes(plan.label)) return `it doesn’t fit the hand you’re building, ${planWords(plan.label, plan.allowed)}.`;
  const copies = unseen === 0 ? 'no more copies are' : unseen === 1 ? 'only one more copy is' : `${unseen} more copies are`;
  if (plan?.shape === 'pairs') {
    if (c[k]! >= 3) return `Seven Pairs uses two of a kind, so the third copy is spare.`;
    if (c[k] === 1) return `Seven Pairs needs it to pair up, and ${copies} left to find.`;
  }
  if (plan?.shape === 'pungs' && c[k] === 1) return `${plan.label} is made of pairs and three of a kind, and of your single tiles it is the hardest to match: ${copies} unseen.`;
  if (plan?.shape !== 'pairs' && plan?.shape !== 'pungs') {
    if (k >= 27 && c[k] === 1) return `it is a lone honor, and becomes a set only if two more turn up.`;
    if (k < 27 && c[k] === 1) {
      const n = k % 9;
      const near = [-2, -1, 1, 2].some((d) => n + d >= 0 && n + d <= 8 && (c[k + d] ?? 0) > 0);
      if (!near) return `it has no neighbours to build a run with.`;
      if (n === 0 || n === 8) return `it is an end tile, which fits fewer runs than the tiles beside it.`;
    }
  }
  const h = discardHint(view, tile);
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
      return { say: `Make the ${callWord(v, 'kan').toLowerCase()}: it is a set, and you draw a replacement tile.`, action: a.type === 'minkan' ? 'minkan' : a.type };
    case 'pon':
    case 'chi': {
      const word = callWord(v, a.type);
      const plan = x.plan;
      // name the aim only when a called set can serve it: never Seven Pairs, never a closed hand
      const aims = a.type === 'pon' ? [...FLUSHES, 'All Simples', 'All Triplets', 'All Pungs'] : [...FLUSHES, 'All Simples'];
      const toward = plan && aims.includes(plan.label) ? planWords(plan.label, plan.allowed) : null;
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
      let why: string;
      if (x.defensive && threats.length) why = `${threatWords(view, threats, nameOf)}, so keep your hand whole and your safe tiles rather than commit to a call`;
      else if (!closer) why = 'taking it would not bring you closer to a win';
      else if (v === 'riichi' && closed) why = 'it would bring you closer, but an open hand cannot declare riichi and scores less; this one is better kept closed';
      else if (x.before && NAMED.includes(x.before.label)) why = `it would bring you closer, but the hand you are building, ${planWords(x.before.label, x.before.allowed)}, is worth more without it`;
      else why = 'it would bring you a tile closer, but on balance the hand does better without it';
      return { say: `Let ${tn(o.tile)} go: ${why}.`, action: 'pass' };
    }
    case 'discard': {
      if (a.riichi) {
        const h = discardHint(view, a.tile, { riichi: true });
        const plain = discardHint(view, a.tile);
        const gives = plain && plain.ways !== 'any' && !plain.furiten
          ? ' Riichi gives the hand its yaku, so it can win on a discard as well as a draw.'
          : h?.furiten
            ? ''
            : ' Riichi adds a han, and a chance at ura dora.';
        return { say: `Declare riichi and discard ${tn(a.tile)}.${readyText(h)}${gives}`, tile: a.tile, action: 'riichi' };
      }
      const reason = discardReason(view, a.tile, x, nameOf);
      // while folding, the shape of the hand is beside the point
      const h = x.defensive ? null : discardHint(view, a.tile);
      return { say: `Discard ${tn(a.tile)}: ${reason}${readyText(h)}`, tile: a.tile };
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
