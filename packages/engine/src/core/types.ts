/** Shared rules, public decisions and results for every table. */
import type { HandForms } from '../hand/agari.ts';
import type { Kind, Suit, TileId } from '../tiles.ts';

/** Seats are numbered 0..3 counter-clockwise around the table, i.e. in turn order. */
export type Seat = number;

export type VariantId = 'riichi' | 'hk' | 'sichuan' | 'shanghai' | 'taiwan' | 'guangdong' | 'zungjung' | 'classical' | 'american' | 'sanma' | 'kawuxing' | 'mcr' | 'hangzhou' | 'wuhan';

export type MeldType = 'chi' | 'pon' | 'minkan' | 'ankan' | 'kakan' | 'expose';

export interface Meld {
  type: MeldType;
  /** All tiles of the meld in display order (claimed tile included). */
  tiles: TileId[];
  /** The tile claimed from another player's discard (absent for ankan). */
  called?: TileId;
  /** The discarder of the claimed tile (absent for ankan). */
  from?: Seat;
  /** For kakan: the tile added to an existing pon. */
  added?: TileId;
}

export const isKanType = (t: MeldType): boolean => t === 'minkan' || t === 'ankan' || t === 'kakan';
export const isOpenMeld = (m: Meld): boolean => m.type !== 'ankan';

export interface DiscardRecord {
  tile: TileId;
  /** Discarded the tile just drawn. */
  tsumogiri: boolean;
  /** Turned sideways to declare riichi. */
  riichi: boolean;
  /** Taken by another player for a call or a win. */
  claimed: boolean;
  /** Order of this discard among all discards of the hand (0-based). */
  seq: number;
}

// ───────────────────────────── Actions (inputs) ─────────────────────────────

export type Action =
  /** `reveal`: lay the ready hand this leaves face up for everyone (see `CoreRules.reveal`). */
  | { type: 'discard'; tile: TileId; riichi?: boolean; reveal?: boolean }
  | { type: 'tsumo' }
  | { type: 'ankan'; kind: Kind }
  | { type: 'kakan'; tile: TileId }
  | { type: 'kyuushu' }
  | { type: 'ron' }
  | { type: 'chi'; tiles: [TileId, TileId] }
  | { type: 'pon'; tiles: [TileId, TileId] }
  | { type: 'minkan' }
  | { type: 'pass' }
  | { type: 'exchange'; tiles: TileId[]; count?: number }
  | { type: 'expose'; tiles: TileId[] }
  | { type: 'redeem'; tile: TileId; joker: TileId }
  | { type: 'kita'; tile: TileId }
  | { type: 'dingque'; suit: Suit }
  | { type: 'continue' };

export type ActionType = Action['type'];

// ───────────────────────────── Options (what a seat may do) ─────────────────

export interface TurnOptions {
  kind: 'turn';
  /** Tiles that may be discarded. */
  discard: TileId[];
  /** Tiles whose discard may declare riichi. */
  riichi: TileId[];
  /** Tiles whose discard may lay the hand open. Present only where the rules have it. */
  reveal?: TileId[];
  tsumo: boolean;
  ankan: Kind[];
  kakan: TileId[];
  kita?: TileId[];
  redeem?: { tile: TileId; joker: TileId }[];
  kyuushu: boolean;
}

export interface ClaimOptions {
  kind: 'claim';
  tile: TileId;
  from: Seat;
  /** What is being claimed: a discard, or a kan tile (robbing the kan). */
  source: 'discard' | 'kakan' | 'ankan' | 'kita';
  expose?: TileId[][];
  ron: boolean;
  pon: [TileId, TileId][];
  minkan: boolean;
  chi: [TileId, TileId][];
}

export interface ExchangeOptions {
  kind: 'exchange';
  count: number;
  /** The extra Charleston steps are simultaneous. Only the viewer's choices are exposed. */
  charleston?: { round: 1 | 2 | 3; direction: 1 | 2 | 3; stage: 'pass' | 'vote' | 'courtesy' | 'offer'; blind?: number };
}

export interface DingqueOptions {
  kind: 'dingque';
  /** Suggested suit (fewest tiles). */
  suggested: Suit;
}

export interface ContinueOptions {
  kind: 'continue';
}

export type Options = TurnOptions | ClaimOptions | ExchangeOptions | DingqueOptions | ContinueOptions;

export interface Decision {
  seat: Seat;
  options: Options;
}

// ───────────────────────────── Scoring ──────────────────────────────────────

export interface ScoreItem {
  /** Stable identifier, e.g. "riichi", "pinfu", "dora", "flower". */
  key: string;
  /** English display name. */
  name: string;
  /** Native-script name shown alongside (e.g. 立直, 清一色). */
  native?: string;
  /** Value in the variant's unit (han, faan, fan, flowers). For yakuman, the multiple. */
  value: number;
  /** Unit label, e.g. "han", "faan", "fan", "×", "flowers". */
  unit: string;
  /** Limit hand marker. */
  limit?: boolean;
}

/** One group of a winning hand's concealed tiles, by tile kind: a run, a set or a pair. */
export interface HandGroup {
  kinds: number[];
  /** The winning tile completed this group. */
  win?: true;
  /** Places in `kinds` where a wild tile stands in (or its own pair or set, when nothing else is left to fill). */
  wild?: number[];
}

export interface WinEvaluation {
  /** Whether the win is legal (has a yaku, meets minimum faan, no missing-suit tiles...). */
  valid: boolean;
  invalidReason?: string;
  items: ScoreItem[];
  /** Headline numbers, variant-specific (e.g. { han: 3, fu: 40 }). */
  summary: Record<string, number>;
  /**
   * How the scorer read the concealed tiles (winning tile included): sets in tile order, then the
   * pair. Absent for hands that are not sets or pairs (Thirteen Orphans). For display: the way
   * a hand splits can change what it scores, so the sheet shows the split that was scored.
   */
  groups?: HandGroup[];
  /** Riichi minipoints for the selected reading, before rounding. */
  fuDetails?: { name: string; value: number }[];
  /** Short title such as "Mangan", "Limit", "3 faan". */
  title: string;
  /**
   * How big a win this is by the ruleset's own standards, for how much is made of it at the table:
   * 0 everyday, 1 big, 2 rare, 3 a limit hand.
   */
  grade: 0 | 1 | 2 | 3;
  /** Payment basis consumed by the variant's settlement. */
  basePoints: number;
  /** Comparable magnitude, used to choose among interpretations and by AI. */
  value: number;
  /** Variant data needed for settlement (e.g. pao seat). */
  extra?: Record<string, unknown>;
}

export interface Transfer {
  from: Seat | 'pot';
  to: Seat | 'pot';
  amount: number;
  reason: string;
  /** Groups transfers that belong to one event (e.g. the payments for one kong). */
  group?: number;
}

export interface WinRecord {
  seat: Seat;
  from: Seat | null;
  tile: TileId;
  tsumo: boolean;
  /** The winning tile came from a kong declaration, not the discard pile. */
  robbedKong?: boolean;
  robbedKita?: boolean;
  evaluation: WinEvaluation;
  /** The kind that was wild. */
  wild?: Kind;
  hand: TileId[];
  melds: Meld[];
  flowers: TileId[];
  doraIndicators: TileId[];
  uraIndicators: TileId[];
  transfers: Transfer[];
}

export type AbortiveReason = 'kyuushu' | 'suufon' | 'suucha' | 'suukaikan' | 'sanchahou';

export interface HandResult {
  kind: 'win' | 'exhaustive' | 'abortive';
  wins: WinRecord[];
  abortive?: AbortiveReason;
  /** Seats in tenpai at an exhaustive draw. */
  tenpai: Seat[];
  /**
   * Hands laid open at the end: every winner's, and those the draw settlement shows. Concealed
   * tiles in order. A winner's winning tile is not among them: it is in `wins`.
   */
  revealed: { seat: Seat; tiles: TileId[] }[];
  /** End-of-hand settlement (draw payments, nagashi, flower pig...). */
  transfers: Transfer[];
  /** Already settled during play, before wins and any end-of-hand refunds. */
  kongPayments?: Transfer[];
  /** Notes for the result screen, e.g. "Nagashi mangan", "Flower pig". */
  notes: { seat: Seat | null; text: string }[];
  /** Net point change per seat over the whole hand (including mid-hand payments). */
  deltas: number[];
  /** Points after the hand. */
  points: number[];
  /** Whether the dealer keeps the deal. */
  dealerRepeats: boolean;
}

export interface Standing {
  seat: Seat;
  rank: number;
  points: number;
  /** Final score after uma/oka, or table points where placement awards apply. */
  score: number;
}

// ───────────────────────────── Events (outputs) ─────────────────────────────

export type GameEvent =
  | {
      type: 'handStart';
      roundWind: number;
      handNumber: number;
      dealer: Seat;
      honba: number;
      pot: number;
      dice: [number, number];
      wallSize: number;
      points: number[];
      doraIndicators: TileId[];
      /** Initial concealed hands (13 or 16 tiles each, dealer included and before the first draw). */
      hands: TileId[][];
    }
  | { type: 'exchangeDone'; direction: 1 | 2 | 3; given: TileId[][]; received: TileId[][] }
  | { type: 'dingque'; suits: Suit[] }
  | { type: 'draw'; seat: Seat; tile: TileId; tail: boolean }
  | { type: 'flower'; seat: Seat; tile: TileId }
  | { type: 'kita'; seat: Seat; tile: TileId }
  | { type: 'redeem'; seat: Seat; tile: TileId; joker: TileId; owner: Seat }
  /** `reveal`: the hand laid open with this discard, public from now on. */
  | { type: 'discard'; seat: Seat; tile: TileId; tsumogiri: boolean; riichi: boolean; reveal?: TileId[] }
  | { type: 'riichi'; seat: Seat; points: number[]; pot: number }
  | { type: 'call'; seat: Seat; meld: Meld }
  | { type: 'kan'; seat: Seat; meld: Meld; hidden?: boolean }
  | { type: 'dora'; indicator: TileId }
  | { type: 'payment'; transfers: Transfer[]; points: number[]; reason: string }
  | { type: 'win'; win: WinRecord; points: number[] }
  | { type: 'handEnd'; result: HandResult }
  | { type: 'gameEnd'; standings: Standing[] };

// ───────────────────────────── Rules ────────────────────────────────────────

/** Flow-level rules the core game loop understands. Each variant derives these from its options. */
export interface CoreRules {
  playerCount?: 3 | 4;
  kita?: boolean;
  excludedKinds?: Kind[];
  cardHand?: boolean;
  hiddenKongs?: boolean;
  charleston?: boolean;
  honors: boolean;
  bonusTiles: boolean;
  redFives: boolean;
  /** Tiles at the tail that are never drawn as live draws (riichi dead wall = 14). */
  deadWall: number;
  /** A replacement that exhausts the wall earns the final-draw bonus too. */
  lastReplacementCounts?: boolean;
  /** Count earlier exposed copies of the winning tile for scoring. */
  lastCopy?: boolean;
  /** Competition points for each place, in addition to the raw session totals. */
  placementPoints?: number[];
  /** Reveal all hands for scoring at a win (Chinese Classical). */
  scoreAllHands?: boolean;
  forms: HandForms;
  /** A kind that stands in for any tile of a concealed hand, or one set by a tile turned over each hand. */
  wild?: Kind | 'flipped';
  /** After someone throws a wild tile, the others may not call until that player has thrown again. */
  wildStopsCalls?: boolean;
  /** A hand without an exposed chow, pung or kong can't win. The scorer says so; this lets a search stop early. */
  mustOpen?: boolean;
  /** Red Dragons and wild tiles leave the hand one at a time as kongs, and are not discarded. */
  soloKongs?: boolean;
  chi: boolean;
  pon: boolean;
  kan: boolean;
  maxKans: number;
  /** Ordinary discards cannot win. Robbing an added kong is scored separately. */
  noDiscardWins?: boolean;
  /**
   * How many players may win on one discard. headBump: only the first in turn order after the
   * discarder. upToTwo: the first two in turn order (a third claimant is ignored unless
   * `tripleRonAbort`). all: every claimant.
   */
  multiWin: 'headBump' | 'upToTwo' | 'all';
  /** Three simultaneous rons abort the hand (riichi, with `multiWin: 'upToTwo'`). */
  tripleRonAbort: boolean;
  /**
   * none: no furiten. temporary: passing a winning tile blocks ron until your next discard.
   * full: riichi furiten (own discards, temporary, and riichi-permanent).
   */
  furiten: 'none' | 'temporary' | 'full';
  /**
   * A discard that leaves the hand ready may also lay it face up, while at least `minWall` tiles
   * are left to draw. The hand is then locked and public; what it is worth is up to the variant.
   */
  reveal?: { minWall: number };
  riichi: boolean;
  /** Riichi deposit (and minimum points needed to declare). */
  riichiCost: number;
  kuikae: boolean;
  /** Kyuushu kyuuhai, four winds, four riichi, four kans. */
  abortiveDraws: boolean;
  /** Ippatsu / dora bookkeeping. */
  dora: boolean;
  kanDora: boolean;
  uraDora: boolean;
  /** Kokushi may rob a concealed kan. */
  kokushiRobsAnkan: boolean;
  /** Winners leave and play continues (Sichuan). */
  bloodyBattle: boolean;
  missingSuit: boolean;
  exchangeThree: boolean;
  startingPoints: number;
  /** Multiplies every payment between players (absent: 1). Scorers never see it. */
  stakes?: number;
  /** Dollars of play money one point stands for, at a table that shows money. The engine itself counts only points. */
  pointValue?: number;
  /** The match ends after a hand that leaves anyone below zero. */
  bust?: boolean;
}

export type OptionValue = boolean | number | string;

export interface RulesetConfig {
  variant: VariantId;
  /** Variant-specific option values; see the variant's `optionDefs`. */
  opts: Record<string, OptionValue>;
}

export interface OptionDef {
  key: string;
  label: string;
  description?: string;
  type: 'bool' | 'select';
  /** `match`: how long and how much, set by a format. Otherwise a rule of the table, set by a preset. */
  group?: 'match';
  default: OptionValue;
  choices?: { value: OptionValue; label: string }[];
}

export interface SeatInfo {
  /** 0 = East ... 3 = North for the current hand. */
  wind: number;
  isDealer: boolean;
}
