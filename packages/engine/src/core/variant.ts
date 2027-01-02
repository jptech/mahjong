import type { Kind, Suit, TileId } from '../tiles.ts';
import type { GameState, PlayerState } from './state.ts';
import type {
  CoreRules,
  HandResult,
  Meld,
  OptionDef,
  OptionValue,
  Seat,
  Standing,
  Transfer,
  VariantId,
  WinEvaluation,
} from './types.ts';

/** Everything a variant needs to judge and score a winning hand. */
export interface WinContext {
  seat: Seat;
  /** The winning tile. */
  tile: TileId;
  tsumo: boolean;
  from: Seat | null;
  /** Concealed tiles including the winning tile. */
  concealed: TileId[];
  melds: Meld[];
  flowers: TileId[];
  seatWind: number;
  roundWind: number;
  isDealer: boolean;
  riichi: boolean;
  doubleRiichi: boolean;
  ippatsu: boolean;
  /** The hand lies face up (`CoreRules.reveal`). */
  revealed?: boolean;
  /** Won on a replacement tile after a kan. */
  rinshan: boolean;
  /** Won on a flower replacement tile. */
  flowerReplacement: boolean;
  /** Robbed a kan. */
  chankan: boolean;
  /** Self-drawn on the last live tile. */
  haitei: boolean;
  /** Won on the very last discard. */
  houtei: boolean;
  /** The other three copies were face up before this win. */
  lastCopy?: boolean;
  /** Won on a discard made right after the discarder's kan. */
  afterKanDiscard: boolean;
  /** Win on East's opening discard before any interruption. */
  openingDiscard?: boolean;
  tenhou: boolean;
  chiihou: boolean;
  /** Ron before the winner's own first draw with no calls. */
  renhou: boolean;
  doraIndicators: TileId[];
  uraIndicators: TileId[];
  missingSuit: Suit | null;
  /** The kind that is wild this hand. */
  wild?: Kind;
  /** Kongs declared in a row before this replacement tile. */
  kongRow?: number;
  /** Wild tiles the winner threw on their last turns in a row. */
  wildsThrown?: number;
  /** Number of wins already scored this hand (bloody battle). */
  priorWins: number;
}

export interface WinSettlement {
  seat: Seat;
  from: Seat | null;
  tsumo: boolean;
  evaluation: WinEvaluation;
}

/** One seat's qualification at exhaustion, independent of who else qualifies. */
export type DrawHand = Pick<PlayerState, 'hand' | 'melds' | 'discards' | 'missingSuit'>;
export interface DrawStatus {
  ready: boolean;
  nagashi?: boolean;
  flowerPig?: boolean;
  readyValue?: number;
}

export interface DrawSettlement {
  transfers: Transfer[];
  notes: { seat: Seat | null; text: string }[];
  tenpai: Seat[];
  /** Seats whose hands are shown. */
  reveal: Seat[];
  dealerRepeats: boolean;
}

export interface Preset {
  id: string;
  name: string;
  description: string;
  opts: Record<string, OptionValue>;
}

/** A ready-made match, how long and for how much. It sets only options in the `match` group. */
export type Format = Preset;

/** How many hands a match takes if nobody goes broke: exactly `hands`, or at least that many. */
export interface MatchHands {
  hands: number;
  exact: boolean;
}

export interface Variant {
  id: VariantId;
  name: string;
  /** Native-script name, e.g. 立直麻雀. */
  native: string;
  tagline: string;
  description: string;
  optionDefs: OptionDef[];
  /** Ready-made rules. One that follows a set standard may fix the match options too. */
  presets: Preset[];
  formats: Format[];
  /** Takes complete options, as `coreRules` does. */
  matchHands(opts: Record<string, OptionValue>): MatchHands;
  /** Unit label for headline scores ("pts"). */
  pointsLabel: string;
  coreRules(opts: Record<string, OptionValue>): CoreRules;

  /** An exact card replaces conventional set/pair decomposition for this table. */
  card?: {
    waits(tiles: readonly TileId[], melds: readonly Meld[]): Kind[];
    progress(tiles: readonly TileId[], melds: readonly Meld[]): number;
    exposures(tiles: readonly TileId[], melds: readonly Meld[], called: TileId): TileId[][];
  };

  /** Score a hand. Returns null when the tiles are not a complete hand. */
  evaluate(game: GameState, ctx: WinContext): WinEvaluation | null;

  /**
   * Payments for each win, before stakes (the game multiplies every payment). `index`/`count` locate this
   * win among simultaneous wins on one discard.
   */
  winTransfers(game: GameState, win: WinSettlement, index: number, count: number): Transfer[];

  /** Tables that check individual hands at a draw use the same test for last-discard advice. */
  drawStatus?(game: GameState, seat: Seat, player: DrawHand): DrawStatus;

  /** Exhaustive draw settlement. */
  exhaustiveDraw(game: GameState): DrawSettlement;

  /** Rules where the first win or simultaneous winners decide who deals next. */
  dealerRepeatsAfterWin?(game: GameState): boolean;

  /** Immediate kan payments (Sichuan "wind and rain"). */
  kanTransfers?(game: GameState, seat: Seat, meld: Meld): Transfer[];

  /**
   * Advance round/dealer/honba after a hand and decide whether the game is over. Not called when
   * somebody going broke has already ended it (`CoreRules.bust`).
   * Mutates game.dealer/roundWind/handNumber/honba/pot.
   */
  advance(game: GameState, result: HandResult): { over: boolean };

  standings(game: GameState): Standing[];

  /** Human-readable hand label, e.g. "East 1", "Hand 5". */
  handLabel(game: { roundWind: number; handNumber: number; handsPlayed: number; lap?: number }): string;
}
