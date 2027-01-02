/**
 * The match around the hands: how long it lasts, what everyone starts with, how much changes hands
 * and whether going broke ends it. Every ruleset builds these options and its formats from here, so
 * they mean the same thing at every table. None of them changes how a hand scores.
 */
import type { GameState } from '../core/state.ts';
import type { CoreRules, HandResult, OptionDef, OptionValue } from '../core/types.ts';
import type { Format, MatchHands } from '../core/variant.ts';

type Opts = Record<string, OptionValue>;

const WINDS = ['East', 'South', 'West', 'North'];
const ROUNDS: Record<string, number> = { east: 1, south: 2, full: 4, double: 8 };

/** Wind rounds in a `length` option. Anything unknown (an old or hand-written config) is a full game. */
export const roundsOf = (opts: Opts): number => ROUNDS[String(opts.length)] ?? 4;

export const windLength: OptionDef = {
  key: 'length', group: 'match', type: 'select', label: 'Match length', default: 'full',
  choices: [
    { value: 'east', label: 'One wind round' },
    { value: 'south', label: 'Two wind rounds' },
    { value: 'full', label: 'Four wind rounds' },
    { value: 'double', label: 'Eight wind rounds' },
  ],
};

export const handsLength = (by: number, choices: number[]): OptionDef => ({
  key: 'hands', group: 'match', type: 'select', label: 'Match length', default: by,
  choices: choices.map((value) => ({ value, label: value === 1 ? 'One hand' : `${value} hands` })),
});

export const startingPoints = (by: number, choices: number[]): OptionDef => ({
  key: 'startingPoints', group: 'match', type: 'select', label: 'Starting points', default: by,
  choices: choices.map((value) => ({ value, label: value.toLocaleString('en-US') })),
});

export const stakes: OptionDef = {
  key: 'stakes', group: 'match', type: 'select', label: 'Stakes', default: 1,
  description: 'Multiplies every payment. Hands score the same as ever.',
  choices: [1, 2, 5, 10].map((value) => ({ value, label: value === 1 ? '×1 (normal)' : `×${value}` })),
};

export const bust: OptionDef = {
  key: 'bust', group: 'match', type: 'bool', label: 'Going broke ends the match', default: false,
  description: 'Play stops after a hand that leaves anyone below zero. Exactly zero plays on.',
};

/** The part of `CoreRules` the options above decide. */
export const matchRules = (opts: Opts): Pick<CoreRules, 'startingPoints' | 'stakes' | 'bust'> => ({
  startingPoints: Number(opts.startingPoints), stakes: Number(opts.stakes ?? 1), bust: !!opts.bust,
});

/** At least one deal each per round, and exactly one where the deal always passes. */
export const roundHands = (opts: Opts, seats = 4, exact = false): MatchHands => ({ hands: roundsOf(opts) * seats, exact });
export const fixedHands = (opts: Opts): MatchHands => ({ hands: Number(opts.hands), exact: true });

interface Tuning {
  /** The bigger stack that goes with ×10 stakes. */
  high: number;
  /**
   * A stack and stakes that leave somebody broke before the cap in about nine bot matches out of ten.
   * An ordinary stack at ordinary stakes outlasts eight wind rounds at most tables.
   */
  knockout: Opts;
}

export const windFormats = ({ high, knockout }: Tuning): Format[] => [
  { id: 'quick', name: 'Quick', description: 'One wind round, with a turn as dealer for everyone.', opts: { length: 'east' } },
  { id: 'half', name: 'Half', description: 'Two wind rounds, East and South.', opts: { length: 'south' } },
  { id: 'standard', name: 'Standard', description: 'The full game: East, South, West and North.', opts: {} },
  { id: 'marathon', name: 'Marathon', description: 'Two full games in one. All four winds, twice.', opts: { length: 'double' } },
  { id: 'high', name: 'High stakes', description: 'The full game with a bigger stack, and ten times as much changing hands.', opts: { stakes: 10, startingPoints: high } },
  { id: 'knockout', name: 'Knockout', description: 'Play until somebody goes broke, or for eight wind rounds at most.', opts: { length: 'double', bust: true, ...knockout } },
];

export const handFormats = ({ high, knockout }: Tuning): Format[] => [
  { id: 'quick', name: 'Quick', description: 'A short match of four hands.', opts: { hands: 4 } },
  { id: 'standard', name: 'Standard', description: 'Eight hands, the usual match here.', opts: {} },
  { id: 'long', name: 'Long', description: 'Sixteen hands, twice the usual match.', opts: { hands: 16 } },
  { id: 'marathon', name: 'Marathon', description: 'Thirty-two hands. Plenty of time to come back.', opts: { hands: 32 } },
  { id: 'high', name: 'High stakes', description: 'The usual match with a bigger stack, and ten times as much changing hands.', opts: { stakes: 10, startingPoints: high } },
  { id: 'knockout', name: 'Knockout', description: 'Play until somebody goes broke, or for 32 hands at most.', opts: { hands: 32, bust: true, ...knockout } },
];

/**
 * Safety valve: no match runs forever, whatever the deal-repeat rules. Repeats take a normal table to
 * about six hands a round, so a match meets this only if the same dealer keeps on dealing. The cap
 * never drops below the 96 hands that matches have always been allowed.
 */
export const handCap = (rounds: number): number => Math.max(96, 24 * rounds);

export function windRoundAdvance(game: GameState, result: HandResult): { over: boolean } {
  const rounds = roundsOf(game.config.opts);
  if (game.handsPlayed + 1 >= handCap(rounds)) return { over: true };
  if (result.dealerRepeats) {
    game.honba++;
    return { over: false };
  }
  game.honba = 0;
  game.dealer = (game.dealer + 1) % 4;
  game.handNumber++;
  if (game.handNumber === 4) {
    game.handNumber = 0;
    game.roundWind++;
  }
  return { over: game.roundWind >= rounds };
}

/** "East 1", and in a match that goes around the winds again, "East 1 (round 5)". */
export const windLabel = (g: { roundWind: number; handNumber: number; lap?: number }): string =>
  `${WINDS[g.roundWind]} ${g.handNumber + 1}${g.lap ? ` (round ${4 * g.lap + g.roundWind + 1})` : ''}`;
