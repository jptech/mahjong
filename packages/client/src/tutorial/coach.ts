/**
 * Practice coach: during an ordinary game, suggests what the strongest house player would do and
 * explains why in a sentence. The move comes from the AI; the explanation from the same public
 * facts a player can see (what the hand needs, what is still unseen, who is threatening to win).
 */
import { assessThreats, decide, describePlan, persona } from '@mahjong/ai';
import { countIds, kindOf, type Action, type PlayerView, type Seat, type TileId } from '@mahjong/engine';
import { discardHint } from '../state/hints.ts';
import { SUIT_NAMES } from '../tiles/names.ts';
import { callWord } from '../state/words.ts';

export interface Advice {
  /** What to do and why. [notation] renders tiles. */
  say: string;
  /** Tile to point at (a discard). */
  tile?: TileId;
  /** Button to point at (action type: 'pon', 'pass', 'tsumo', 'riichi'…). */
  action?: string;
}

/** Coach-text notation for a tile kind: [5p], [7z]. */
function kn(k: number): string {
  if (k < 27) return `[${(k % 9) + 1}${'mps'[Math.floor(k / 9)]}]`;
  if (k < 34) return `[${k - 26}z]`;
  return k < 38 ? `[${k - 33}f]` : `[${k - 37}y]`;
}
const tn = (id: TileId) => kn(kindOf(id));

const waitsText = (waits: { kind: number }[]) => waits.map((w) => kn(w.kind)).join(' ');

function readyText(h: ReturnType<typeof discardHint>): string {
  if (!h) return '';
  if (h.shanten === 0) {
    const left = h.waits.reduce((a, w) => a + w.left, 0);
    if (left === 0) return ` You would be ready on ${waitsText(h.waits)}, but every copy is already in view, so plan to change your wait.`;
    return ` You would be ready, waiting on ${waitsText(h.waits)} (${left} unseen).`;
  }
  if (h.shanten === 1) return ' That leaves you one tile from ready.';
  return '';
}

const FLUSHES = ['Half Flush', 'Mixed One Suit', 'Full Flush', 'All One Suit', 'Pure One Suit'];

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

/** Why discard this tile? The first fact that applies, said of "it". */
function discardReason(view: PlayerView, tile: TileId, nameOf: (s: Seat) => string): string {
  const me = view.seat!;
  const k = kindOf(tile);
  const missing = view.players[me]!.missingSuit;
  if (missing !== null && missing !== undefined && k < 27 && Math.floor(k / 9) === missing) {
    return `it is in your missing suit, and every one of those must go before you can win.`;
  }
  const held = [...view.hand, ...(view.drawn !== null ? [view.drawn] : [])].filter((t) => t < 136);
  const c = countIds(held);
  const threats = assessThreats(view, me).filter((t) => t.level >= 0.6);
  const safeFrom = threats.filter((t) => t.safe.has(k));
  if (threats.length && safeFrom.length === threats.length) {
    const who = threats.map((t) => nameOf(t.seat)).join(' and ');
    return `${who} ${threats.length > 1 ? 'are' : 'is'} close to winning, and it can’t be their winning tile.`;
  }
  const plan = describePlan(view, persona('owl'));
  if (plan && !plan.allowed[k] && plan.label !== 'Riichi hand' && plan.label !== 'Common hand') {
    return `it doesn’t fit the hand you’re building, ${planWords(plan.label, plan.allowed)}.`;
  }
  if (k >= 27 && c[k] === 1) return `it is a lone honor, and becomes a set only if two more turn up.`;
  if (k < 27 && c[k] === 1) {
    const n = k % 9;
    const near = [-2, -1, 1, 2].some((d) => n + d >= 0 && n + d <= 8 && (c[k + d] ?? 0) > 0);
    if (!near) return `it has no neighbours to build a run with.`;
    if (n === 0 || n === 8) return `it is an end tile, which fits fewer runs than the tiles beside it.`;
  }
  const h = discardHint(view, tile);
  if (h && h.shanten > 0) return `without it your hand keeps the most ways forward: ${h.improving} unseen tiles would improve it.`;
  return `it is the tile your hand needs least.`;
}

export function advise(view: PlayerView, nameOf: (s: Seat) => string): Advice | null {
  const o = view.options;
  if (!o || view.seat === null || o.kind === 'continue') return null;
  let a: Action;
  try {
    a = decide(view, persona('owl'), () => 0.5);
  } catch {
    return null;
  }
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
      const plan = describePlan(view, persona('owl'));
      // name the aim only when a called set can serve it: never Seven Pairs, never a closed hand
      const aims = a.type === 'pon' ? [...FLUSHES, 'All Simples', 'All Triplets', 'All Pungs'] : [...FLUSHES, 'All Simples'];
      const aim = plan && aims.includes(plan.label) ? `the set moves you toward ${planWords(plan.label, plan.allowed)}` : 'the set moves your hand forward';
      return { say: `${word} it: ${aim}.`, action: a.type };
    }
    case 'pass': {
      if (o.kind !== 'claim') return null;
      const can = o.ron || o.pon.length || o.chi.length || o.minkan;
      if (!can) return null;
      const why = view.variant === 'riichi' && view.players[view.seat]!.melds.every((m) => m.type === 'ankan')
        ? 'calling would open your hand and cost it value; it is better kept closed'
        : 'taking it would not bring you closer to a win';
      return { say: `Let ${tn(o.tile)} go: ${why}.`, action: 'pass' };
    }
    case 'discard': {
      const reason = discardReason(view, a.tile, nameOf);
      const h = discardHint(view, a.tile);
      if (a.riichi) {
        return {
          say: `Declare riichi and discard ${tn(a.tile)}.${readyText(h)} Riichi is a yaku, so any of those tiles wins.`,
          tile: a.tile,
          action: 'riichi',
        };
      }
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
