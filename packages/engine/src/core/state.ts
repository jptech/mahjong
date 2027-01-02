import type { RngState } from '../rng.ts';
import type { Kind, Suit, TileId } from '../tiles.ts';
import type {
  Action,
  ClaimOptions,
  CoreRules,
  DiscardRecord,
  HandResult,
  Meld,
  RulesetConfig,
  Seat,
  Standing,
  Transfer,
  WinRecord,
} from './types.ts';

export interface RiichiState {
  /** Index into the player's discards of the declaring tile. */
  discardIndex: number;
  double: boolean;
  ippatsu: boolean;
  /** The deposit was paid (the declaring discard was not robbed). */
  accepted: boolean;
}

export interface PlayerState {
  /** Concealed tiles, including the drawn tile. */
  hand: TileId[];
  /** The tile drawn this turn (also present in `hand`). */
  drawn: TileId | null;
  melds: Meld[];
  flowers: TileId[];
  discards: DiscardRecord[];
  riichi: RiichiState | null;
  /** Hand laid open (`CoreRules.reveal`), with the index of the discard that did it. */
  reveal?: { discardIndex: number };
  /** Temporary furiten: passed a winning tile since own last discard. */
  furitenTemp: boolean;
  /** Passed a winning tile while in riichi: furiten for the rest of the hand. */
  furitenRiichi: boolean;
  missingSuit: Suit | null;
  /** Bloody battle: this seat has won and left the hand. */
  won: boolean;
}

export interface CallContext {
  type: 'chi' | 'pon' | 'expose';
  /** Kinds that may not be discarded this turn (swap-calling restriction). */
  forbidden: number[];
}

export type Phase =
  | { t: 'exchange'; picks: (TileId[] | null)[]; charleston?: { step: number; counts: number[] } }
  | { t: 'dingque'; picks: (Suit | null)[] }
  | {
      t: 'turn';
      seat: Seat;
      afterCall: CallContext | null;
      /** How this turn's tile arrived: a live draw, a kan replacement, a flower replacement, or none (after a call). */
      draw: 'live' | 'kan' | 'flower' | null;
    }
  | {
      t: 'claim';
      from: Seat;
      tile: TileId;
      source: 'discard' | 'kakan' | 'ankan' | 'kita';
      /** The discard was made right after a kan replacement draw. */
      afterKan: boolean;
      options: (ClaimOptions | null)[];
      responses: (Action | null)[];
      /** The kan being robbed (already applied; reverted if someone robs it). */
      kan?: { seat: Seat; type: 'kakan' | 'ankan'; meldIndex: number };
    }
  | { t: 'handEnd'; acks: boolean[] }
  | { t: 'gameEnd' };

export interface HandState {
  /** The prevailing wind, 0 = East … 3 = North. */
  roundWind: number;
  /** Times the match has already been around all four winds (absent the first time). */
  lap?: number;
  /** 0-based hand index within the round wind (riichi "East 1" = 0). */
  handNumber: number;
  dealer: Seat;
  honba: number;
  /** The whole wall, indexed by ring position (2·stack + layer, layer 0 = top). */
  wall: TileId[];
  dice: [number, number];
  /** Next ring position for a live draw (positions below it are gone). */
  head: number;
  /** Cursor into the tail draw sequence (replacement draws come from the far end). */
  tailCursor: number;
  /** Ring positions taken by replacement draws. */
  tailTaken: number[];
  /** Total tiles drawn from the wall (live + replacement, including the deal). */
  drawn: number;
  /** Revealed dora indicators. */
  doraRevealed: number;
  /** The kind that is wild this hand, where the rules have one. */
  wild?: Kind;
  /** Replacement draws in a row after kongs, up to the tile just drawn. */
  kongRow?: number;
  /** Kan dora waiting to be revealed after the next discard. */
  pendingDora: number;
  players: PlayerState[];
  phase: Phase;
  /** Total discards made this hand. */
  discardCount: number;
  /** Any call or kan has happened (ends the uninterrupted first go-around). */
  interrupted: boolean;
  /** Seats that declared each kan, in order. */
  kans: Seat[];
  /** Kans paid for since the last discard (absent when none), for tables where a run of them pays more. */
  kanStreak?: number;
  wins: WinRecord[];
  /** Mid-hand payments (e.g. Sichuan kong payments), before stakes: what the scorers settle with. */
  transfers: Transfer[];
  startPoints: number[];
  /** Wind discards on the first go-around, for four-winds abort. */
  firstWinds: number[];
}

export interface GameState {
  config: RulesetConfig;
  rules: CoreRules;
  seed: string;
  rng: RngState;
  points: number[];
  /** Riichi deposits on the table. */
  pot: number;
  /** Wind rounds completed. It keeps counting past North in a longer match. */
  roundWind: number;
  handNumber: number;
  dealer: Seat;
  honba: number;
  initialDealer: Seat;
  handsPlayed: number;
  hand: HandState | null;
  lastResult: HandResult | null;
  standings: Standing[] | null;
  over: boolean;
  /** Variant bookkeeping that persists across hands. */
  variantState: Record<string, unknown>;
  /** Prepared walls by hand number (lessons and tests); absent for ordinary games. */
  walls?: TileId[][];
}

export const NO_TRANSFERS: Transfer[] = [];
