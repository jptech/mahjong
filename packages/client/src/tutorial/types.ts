/**
 * Lessons are real hands on the real engine. Each one deals a prepared wall (so every tile is
 * known in advance), scripts the other players, and walks the player through a sequence of
 * beats: a line of coaching plus the one thing to do next.
 */
import type { RulesetConfig, Seat, Suit, VariantId } from '@mahjong/engine';

export type Track = 'basics' | 'strategy' | VariantId;

/** A move the learner might make at a decision, and what to say about it. */
export interface Choice {
  /** The move, as in any other beat. A discard may list several kinds ("3z4z"). */
  move: Expect;
  right?: true;
  /** Why it falls short, or why it is good. Counts are checked by test/strategy.test.ts. */
  say: string;
}

/** One answer to a question on the card. */
export interface Answer {
  /** May hold [notation] for tiles. */
  label: string;
  right?: true;
  say: string;
}

/** What the player does to finish a beat. Tiles are given as kinds in notation ("5p", "46p"). */
export type Expect =
  /** Read, then press Next. The table waits. */
  | { do: 'next' }
  | { do: 'discard'; tile?: string }
  | { do: 'riichi'; tile?: string }
  /** Lay the ready hand open with a discard, where the rules have it. */
  | { do: 'reveal'; tile?: string }
  | { do: 'tsumo' }
  | { do: 'ron' }
  | { do: 'pon' }
  /** `tiles`: the two tiles from your hand, when more than one chow is possible. */
  | { do: 'chi'; tiles?: string }
  /** A kong: from a discard, concealed, or added to a pung. */
  | { do: 'kan' }
  /** Set North aside (three-player Riichi), or lay a tile down as a kong of its own (Wuhan: say which). */
  | { do: 'kita'; tile?: string }
  /** Expose the listed tiles along with the claimed discard. */
  | { do: 'expose'; tiles: string }
  /** Trade a matching natural for a visible joker. */
  | { do: 'redeem'; tile: string }
  | { do: 'pass' }
  | { do: 'exchange'; tiles?: string; count?: number }
  | { do: 'dingque'; suit?: Suit }
  /**
   * The learner decides. Every legal move is on offer. A right one is played, then the table waits
   * while they read why; any other is explained and can be tried again. `other` covers the moves
   * not listed.
   */
  | { do: 'decide'; choices: Choice[]; other: string }
  /** A question answered on the card. The table waits. */
  | { do: 'ask'; answers: Answer[] }
  /** The learner plays the rest of the hand, with each move judged by `judge.ts`. */
  | { do: 'play' };

/**
 * When a beat starts. 'now': straight after the previous one. 'turn': your next turn. 'claim':
 * the next time you can claim a discard (of kind `on`, if given; other offers are passed for you).
 * 'setup': the exchange or missing-suit choice. 'end': the hand is over for you.
 */
export type When = 'now' | 'turn' | 'claim' | 'setup' | 'end';

/** Parts of the screen a beat can point at. */
export type Point = 'dora' | 'round' | 'plates' | 'actions' | 'menu';

export interface Beat {
  when?: When;
  /** For when: 'claim', the kind being discarded. */
  on?: string;
  /** Coaching text. [notation] renders tiles inline. */
  say: string;
  expect: Expect;
  /** Shown while this beat waits for its moment (defaults depend on `when`). */
  wait?: string;
  point?: Point;
  /** Tiles in your hand to pulse, as kinds (defaults to the tile the beat asks for). */
  show?: string;
}

export interface BotScript {
  /** Exchange-three picks (Sichuan), as kinds; the bot must hold them. */
  exchange?: string;
  /** First Charleston round, right, across, left. Scripted players then stop and offer zero. */
  passes?: [string, string, string];
  dingque?: Suit;
  /** Kinds this player pungs, and the tile thrown after each call in turn. */
  calls?: string;
  sheds?: string;
  /** Declares riichi on drawing this tile, by throwing it. */
  riichi?: string;
  /** Takes a win on a discard. */
  wins?: boolean;
}

export interface WallPlan {
  /** Starting tiles per seat (up to 13 or 16 each). Seat 0 is you. */
  hands: (string | null)[];
  /**
   * Live draws in order, one entry per draw: the dealer's 14th tile first, then each turn in
   * order. The other players discard what they draw unless the rules make them do otherwise.
   */
  draws?: string[];
  /** Replacement draws from the tail (kongs, flowers, Norths). */
  tail?: string;
  dora?: string;
  ura?: string;
  /** The tile turned over to set the wild. */
  flip?: string;
}

export interface Lesson {
  id: string;
  track: Track;
  title: string;
  /** One line for the lesson list. */
  blurb: string;
  config: RulesetConfig;
  /** Defaults to you (seat 0). */
  dealer?: Seat;
  /** Fixes everything random that the wall does not (dice, exchange direction, filler). */
  seed: string;
  wall: WallPlan;
  bots?: Partial<Record<1 | 2 | 3, BotScript>>;
  beats: Beat[];
  /** How the hand should end: your win, unless the point is that somebody else pays. */
  ending?: 'win' | 'safe';
  /** Shown when the lesson is complete. */
  done: string;
}
