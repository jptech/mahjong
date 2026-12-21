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
import { shanten } from '../hand/shanten.ts';
import { countIds, isRedId, kindOf, type Kind, type TileId } from '../tiles.ts';
import { Game, variantFor } from './game.ts';
import type { GameState } from './state.ts';
import type { Meld, RulesetConfig, WinEvaluation } from './types.ts';
import type { WinContext } from './variant.ts';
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

export interface WinQuery {
  /** The 13 concealed tiles (3n+1 with melds) the hand would hold while waiting. */
  concealed: readonly TileId[];
  /** The kind that completes it. */
  kind: Kind;
  tsumo: boolean;
  /** Melds to score with, when asking about a call not yet made. Defaults to the viewer's melds. */
  melds?: Meld[];
  /** Score as if riichi had been declared (for a closed hand that could still declare). */
  riichi?: boolean;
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
  // a copy of the winning kind that the hand does not already hold; a plain five before a red one
  const copies = [0, 1, 2, 3].map((i) => q.kind * 4 + i).filter((t) => !held.has(t));
  const tile = copies.find((t) => !isRedId(t, true)) ?? copies[0];
  if (tile === undefined) return null;
  const riichi = !!me.riichi || !!q.riichi;
  const ctx: WinContext = {
    seat,
    tile,
    tsumo: q.tsumo,
    from: q.tsumo ? null : (seat + 1) % 4,
    concealed: [...q.concealed, tile],
    melds,
    flowers: me.flowers,
    seatWind: me.wind,
    roundWind: view.roundWind,
    isDealer: view.dealer === seat,
    riichi,
    doubleRiichi: riichi && !!me.riichi?.double,
    ippatsu: false,
    rinshan: false,
    flowerReplacement: false,
    chankan: false,
    haitei: false,
    houtei: false,
    afterKanDiscard: false,
    tenhou: false,
    chiihou: false,
    renhou: false,
    doraIndicators: view.doraIndicators,
    uraIndicators: [],
    missingSuit: me.missingSuit,
    priorWins: view.players.filter((p) => p.won).length,
  };
  return variantFor(view.variant).evaluate(stateFor(view.config), ctx);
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
 * Every tile that would complete `concealed` (13 tiles, or fewer with melds), with what each would
 * score. Empty when the hand is not ready. A wait is listed even when winning on it would not be
 * legal: `ron` and `tsumo` say which wins the rules would actually allow.
 */
export function waitOutlook(view: PlayerView, concealed: readonly TileId[], o: { melds?: Meld[]; riichi?: boolean } = {}): WaitOutlook[] {
  const seat = view.seat;
  if (seat === null) return [];
  const melds = o.melds ?? view.players[seat]!.melds;
  const forms = stateFor(view.config).rules.forms;
  const tiles = concealed.filter((t) => t >= 0 && t < 136);
  const c = countIds(tiles);
  const held = c.slice();
  for (const m of melds) for (const t of m.tiles) held[kindOf(t)]!++;
  const out: WaitOutlook[] = [];
  for (const kind of waitsOf(c, forms, held)) {
    const q = { concealed: tiles, kind, melds, ...(o.riichi ? { riichi: true } : {}) };
    const ron = previewWin(view, { ...q, tsumo: false });
    const tsumo = previewWin(view, { ...q, tsumo: true });
    const w: WaitOutlook = { kind, ron: ron?.valid ? ron : null, tsumo: tsumo?.valid ? tsumo : null };
    if (!w.ron) {
      const reason = ron?.invalidReason ?? tsumo?.invalidReason;
      if (reason) w.reason = reason;
    }
    out.push(w);
  }
  return out;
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
  if (view.seat === null || view.wall.remaining === 0) return 0;
  const me = view.players[view.seat]!;
  // A player in riichi can only discard the tile just drawn, so cannot change the wait this way.
  if (me.riichi) return 0;
  const rules = stateFor(view.config).rules;
  const { melds } = o;
  const counts = countIds(concealed);
  if (shanten(counts, melds.length, rules.forms) > 1) return 0;

  const held = new Set([...concealed, ...melds.flatMap((m) => m.tiles)]);
  const discards = new Map(concealed.map((t) => [kindOf(t), t]));
  const own = new Set(me.discards.map((d) => kindOf(d.tile)));
  own.add(kindOf(o.discarding));
  let total = 0;
  for (let kind = 0; kind < (rules.honors ? 34 : 27); kind++) {
    const copies = unseen[kind] ?? 0;
    if (!copies) continue;
    // For win eligibility, all copies of a kind are equivalent. Give the draw an id distinct
    // from the tiles in the hand, including melds.
    const tile = [0, 1, 2, 3].map((i) => kind * 4 + i).find((t) => !held.has(t));
    if (tile === undefined) continue;
    counts[kind]!++;
    const shapeReady = shanten(counts, melds.length, rules.forms) <= 0;
    counts[kind]!--;
    if (!shapeReady) continue;

    for (const [discardKind, discard] of discards) {
      if (discardKind === kind) continue; // the hand would keep the same shape and gain no waits
      counts[kind]!++;
      counts[discardKind]!--;
      const shapeReady = shanten(counts, melds.length, rules.forms) === 0;
      counts[discardKind]!++;
      counts[kind]!--;
      if (!shapeReady) continue;

      // In a missing-suit game a discard that breaks the rule would leave a tile of that suit
      // in the hand, and the scorer rejects every wait for that hand.
      const rest = [...concealed.filter((t) => t !== discard), tile];
      const waits = waitOutlook(view, rest, { melds });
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
