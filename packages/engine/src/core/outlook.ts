/**
 * What a seat's hand could win on, judged by the ruleset's own scorer from that seat's view.
 *
 * A hand one tile from complete is not always a hand that can win: Riichi needs a yaku, Hong Kong
 * a minimum faan, Shanghai a qualifying pattern, Sichuan an empty missing suit. Hints, the coach
 * and the bots ask here instead of re-deriving those rules, so what they say about a wait always
 * agrees with what the engine will offer when the tile arrives. Only the viewer's own tiles and
 * public facts are used.
 */
import { waitsOf } from '../hand/waits.ts';
import type { HandForms } from '../hand/agari.ts';
import { shanten } from '../hand/shanten.ts';
import { countIds, isRedId, JOKER, kindOf, type Kind, type TileId } from '../tiles.ts';
import { Game, variantFor } from './game.ts';
import { lastCopy } from './last-copy.ts';
import { handForms, wildsThrown } from './wild.ts';
import type { GameState } from './state.ts';
import type { Meld, RulesetConfig, WinEvaluation } from './types.ts';
import type { DrawStatus, WinContext } from './variant.ts';
import type { PlayerView } from './view.ts';

/** One started game per ruleset configuration: the scorers read only its options and rules. */
const states = new Map<string, GameState>();

function stateFor(config: RulesetConfig): GameState {
  const key = JSON.stringify(config);
  let s = states.get(key);
  if (!s) {
    const g = Game.create(config, 'outlook');
    g.start();
    s = g.state;
    if (states.size > 32) states.clear();
    states.set(key, s);
  }
  return s;
}

/** What the viewer's hand can win as: the ruleset's forms with this hand's wild tile. */
export function formsOf(view: PlayerView, melds?: readonly Meld[]): HandForms {
  return handForms(stateFor(view.config).rules, view.wild?.kind, melds ?? (view.seat === null ? [] : view.players[view.seat]!.melds));
}

/** What this seat qualifies for if the final discard goes unclaimed. Other hands stay unknown. */
export function drawOutlook(view: PlayerView, discard: TileId): DrawStatus | null {
  const { seat, options } = view;
  const check = variantFor(view.variant).drawStatus;
  if (!check || seat === null || view.wall.remaining || view.fourKansAbort || options?.kind !== 'turn' || !options.discard.includes(discard)) return null;
  const me = view.players[seat]!;
  const tiles = view.drawn === null ? view.hand : [...view.hand, view.drawn];
  const seq = view.players.reduce((n, p) => n + p.discards.length, 0);
  return check(stateFor(view.config), seat, {
    hand: tiles.filter(t => t !== discard), melds: me.melds, missingSuit: me.missingSuit,
    discards: [...me.discards, { tile: discard, tsumogiri: discard === view.drawn, riichi: false, claimed: false, seq }],
  });
}

/** American flowers and seasons form one group of eight, as do the jokers. */
function physicalCopies(kind: Kind): TileId[] {
  if (kind === JOKER || kind === 34) return Array.from({ length: 8 }, (_, i) => (kind === JOKER ? 144 : 136) + i);
  return [0, 1, 2, 3].map((i) => kind * 4 + i);
}

/** Include the full rack: a proposed discard is no longer in the query hand. */
function visibleFive(view: PlayerView, tile: TileId): boolean {
  return view.drawn === tile || view.hand.includes(tile) || view.doraIndicators.includes(tile) ||
    view.players.some(p => p.discards.some(d => d.tile === tile) || p.melds.some(m => m.tiles.includes(tile)));
}

export interface WinQuery {
  /** The concealed tiles held while waiting, three per outstanding set plus one. */
  concealed: readonly TileId[];
  /** The kind that completes it. */
  kind: Kind;
  tsumo: boolean;
  /** Melds to score with, when asking about a call not yet made. Defaults to the viewer's melds. */
  melds?: Meld[];
  /** Score as if riichi had been declared (for a closed hand that could still declare). */
  riichi?: boolean;
  /** Score as if the hand had been laid open. */
  reveal?: boolean;
  /** Discards that would already be face up by the time this proposed hand wins. */
  proposedDiscards?: readonly Kind[];
}

/**
 * The evaluation of a hypothetical win for the viewer. Null if the tiles would not be a complete
 * hand; otherwise check `valid` (and `invalidReason`) before trusting the score. Situational
 * bonuses (last tile, replacement draws, ippatsu, ura dora) are left out, and furiten is not
 * considered: it blocks a win on a discard whatever the hand is worth.
 */
export function previewWin(view: PlayerView, q: WinQuery): WinEvaluation | null {
  const seat = view.seat;
  if (seat === null) return null;
  const me = view.players[seat]!;
  const melds = q.melds ?? me.melds;
  const held = new Set<TileId>(q.concealed);
  for (const m of melds) for (const t of m.tiles) held.add(t);
  const state = stateFor(view.config);
  const rules = state.rules;
  if (rules.excludedKinds?.includes(q.kind) || (!rules.honors && q.kind >= 27) ||
    (q.kind >= 34 && !(rules.cardHand && (q.kind === 34 || q.kind === JOKER)))) return null;
  let copies = physicalCopies(q.kind).filter((t) => !held.has(t));
  // Prefer a plain five when possible, but all three may already be visible.
  // Exhausted waits still matter for furiten, so keep a theoretical score for them.
  if (rules.redFives && copies.some(t => isRedId(t, true))) {
    const unseen = copies.filter(t => !visibleFive(view, t));
    if (unseen.length) copies = unseen;
  }
  const tile = copies.find((t) => !isRedId(t, true)) ?? copies[0];
  if (tile === undefined) return null;
  const riichi = !!me.riichi || !!q.riichi;
  // Each call that interrupts the first go-around leaves a visible meld. For
  // an existing declaration keep its recorded value even after later calls.
  const doubleRiichi = me.riichi?.double ?? (riichi && !me.discards.length && !melds.length && view.players.every((p) => !p.melds.length && (!rules.kita || !p.flowers.length)));
  const ctx: WinContext = {
    seat,
    tile,
    tsumo: q.tsumo,
    from: q.tsumo ? null : (seat + 1) % view.players.length,
    concealed: [...q.concealed, tile],
    melds,
    flowers: me.flowers,
    seatWind: me.wind,
    roundWind: view.roundWind,
    isDealer: view.dealer === seat,
    riichi,
    doubleRiichi,
    ippatsu: false,
    ...(me.reveal || q.reveal ? { revealed: true } : {}),
    rinshan: false,
    flowerReplacement: false,
    chankan: false,
    haitei: false,
    houtei: false,
    lastCopy: !!rules.lastCopy && lastCopy(view.players, q.kind, undefined, melds, q.proposedDiscards),
    afterKanDiscard: false,
    tenhou: false,
    chiihou: false,
    renhou: false,
    doraIndicators: view.doraIndicators,
    uraIndicators: [],
    missingSuit: me.missingSuit,
    priorWins: view.players.filter((p) => p.won).length,
    ...(view.wild ? { wild: view.wild.kind, kongRow: 0, wildsThrown: wildsThrown(me.discards, view.wild.kind, q.proposedDiscards) } : {}),
  };
  return variantFor(view.variant).evaluate(state, ctx);
}

export interface WaitOutlook {
  kind: Kind;
  /** The score if won on a discard, or null when that would not be a legal win. */
  ron: WinEvaluation | null;
  /** The score if self-drawn, or null when that would not be a legal win. */
  tsumo: WinEvaluation | null;
  /** The scorer's reason when a win on a discard (or, failing that, any win) is not legal, e.g. "No yaku". */
  reason?: string;
}

/**
 * Every tile that would complete `concealed` (13 or 16 tiles, fewer with melds), with what each would
 * score. Empty when the hand is not ready. A wait is listed even when winning on it would not be
 * legal: `ron` and `tsumo` say which wins the rules would actually allow.
 */
export function waitOutlook(
  view: PlayerView, concealed: readonly TileId[], o: Pick<WinQuery, 'melds' | 'riichi' | 'reveal' | 'proposedDiscards'> = {},
): WaitOutlook[] {
  const seat = view.seat;
  if (seat === null) return [];
  const melds = o.melds ?? view.players[seat]!.melds;
  const rules = stateFor(view.config).rules;
  const card = variantFor(view.variant).card;
  const tiles = concealed.filter((t) => t >= 0 && (card || t < 136));
  const c = countIds(tiles);
  const held = c.slice();
  if (!card) for (const m of melds) for (const t of m.tiles) held[kindOf(t)]!++;
  const out: WaitOutlook[] = [];
  for (const kind of card?.waits(tiles, melds) ?? waitsOf(c, formsOf(view, melds), held)) {
    if (rules.excludedKinds?.includes(kind)) continue;
    const q = { ...o, concealed: tiles, kind, melds };
    const ron = previewWin(view, { ...q, tsumo: false });
    const tsumo = previewWin(view, { ...q, tsumo: true });
    const w: WaitOutlook = { kind, ron: ron?.valid ? ron : null, tsumo: tsumo?.valid ? tsumo : null };
    if (!w.ron) {
      const reason = kind === JOKER && tsumo?.valid ? 'Discarded jokers cannot be claimed' : ron?.invalidReason ?? tsumo?.invalidReason;
      if (reason) w.reason = reason;
    }
    out.push(w);
  }
  return out;
}

/** Is there a tile, with copies to spare, that would really win? Stops at the first it finds. */
function winsOnSomething(view: PlayerView, concealed: readonly TileId[], unseen: readonly number[], o: { melds: Meld[]; drew: Kind; proposedDiscards: Kind[] }): boolean {
  const c = countIds(concealed);
  const held = c.slice();
  for (const m of o.melds) for (const t of m.tiles) held[kindOf(t)]!++;
  const q = { concealed, melds: o.melds, proposedDiscards: o.proposedDiscards };
  return waitsOf(c, formsOf(view, o.melds), held).some((kind) => (unseen[kind] ?? 0) > Number(kind === o.drew) &&
    (previewWin(view, { ...q, kind, tsumo: true })?.valid || previewWin(view, { ...q, kind, tsumo: false })?.valid));
}

/**
 * Count unseen copies that let a normal draw and discard leave a legal wait with an unseen
 * winning tile. The wall order and other hands are unknown. As with waitOutlook, the win must
 * work without situational bonuses.
 */
export function readyDrawCount(
  view: PlayerView,
  concealed: readonly TileId[],
  unseen: readonly number[],
  o: { melds: Meld[]; discarding: TileId },
): number {
  if (view.seat === null || view.wall.remaining === 0 || view.fourKansAbort) return 0;
  const me = view.players[view.seat]!;
  // A locked hand can only discard the tile just drawn, so cannot change the wait this way.
  if (me.riichi || me.reveal) return 0;
  const rules = stateFor(view.config).rules;
  const { melds } = o;
  if (rules.mustOpen && melds.every((m) => m.type === 'ankan')) return 0;
  const counts = countIds(concealed);
  const card = variantFor(view.variant).card;
  const forms = formsOf(view, melds);
  if ((card?.progress(concealed, melds) ?? shanten(counts, melds.length, forms)) > 1) return 0;

  const held = new Set([...concealed, ...melds.flatMap((m) => m.tiles)]);
  const discards = new Map(concealed.map((t) => [kindOf(t), t]));
  const own = new Set(me.discards.map((d) => kindOf(d.tile)));
  own.add(kindOf(o.discarding));
  let total = 0;
  for (let kind = 0; kind < unseen.length; kind++) {
    if (rules.excludedKinds?.includes(kind)) continue;
    const copies = unseen[kind] ?? 0;
    if (!copies) continue;
    // For win eligibility, all copies of a kind are equivalent. Give the draw an id distinct
    // from the tiles in the hand, including melds.
    const tile = physicalCopies(kind).find((t) => !held.has(t));
    if (tile === undefined) continue;
    if (!card) {
      counts[kind]!++;
      const shapeReady = shanten(counts, melds.length, forms) <= 0;
      counts[kind]!--;
      if (!shapeReady) continue;
    } else if (card.progress([...concealed, tile], melds) > 0) continue;

    // Throwing the draw straight back normally changes nothing. In Competition Rules it
    // can expose the third copy and turn the fourth into a qualifying Last Tile win.
    if (rules.lastCopy && copies === 2) {
      const proposedDiscards = [kindOf(o.discarding), kind];
      if (lastCopy(view.players, kind, undefined, melds, proposedDiscards) &&
          waitOutlook(view, concealed, { melds, proposedDiscards }).some(w => w.kind === kind && (w.ron || w.tsumo))) {
        total += copies;
        continue;
      }
    }
    for (const [discardKind, discard] of discards) {
      if (discardKind === kind) continue;
      if (!card) {
        counts[kind]!++;
        counts[discardKind]!--;
        const shapeReady = shanten(counts, melds.length, forms) === 0;
        counts[discardKind]!++;
        counts[kind]!--;
        if (!shapeReady) continue;
      }

      // In a missing-suit game a discard that breaks the rule would leave a tile of that suit
      // in the hand, and the scorer rejects every wait for that hand.
      const rest = [...concealed.filter((t) => t !== discard), tile];
      if (view.wild && rules.furiten !== 'full') {
        // a wild tile can wait on all 34 kinds: one that wins is enough
        if (!winsOnSomething(view, rest, unseen, { melds, drew: kind, proposedDiscards: [kindOf(o.discarding), discardKind] })) continue;
        total += copies;
        break;
      }
      const waits = waitOutlook(view, rest, {
        melds, ...(rules.lastCopy ? { proposedDiscards: [kindOf(o.discarding), discardKind] } : {}),
      });
      const furiten = rules.furiten === 'full' && waits.some((w) => w.kind === discardKind || own.has(w.kind));
      // The hypothetical draw is now known, whether it stays in the hand or goes to the table.
      if (waits.some((w) => (unseen[w.kind] ?? 0) > Number(w.kind === kind) && (w.tsumo || (!furiten && w.ron)))) {
        total += copies;
        break;
      }
    }
  }
  return total;
}
