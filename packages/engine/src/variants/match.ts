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
  choices: [1, 2, 5, 10, 20, 50, 100].map((value) => ({ value, label: value === 1 ? '×1 (normal)' : `×${value}` })),
};

export const bust: OptionDef = {
  key: 'bust', group: 'match', type: 'bool', label: 'Going broke ends the match', default: false,
  description: 'Play stops after a hand that leaves anyone below zero. Exactly zero plays on.',
};

/** Roughly what everyone sits down with, in dollars of play money. Every ruleset has this option. */
export const money: OptionDef = {
  key: 'money', group: 'match', type: 'select', label: 'Play for', default: 0,
  description: 'Shows every score in play money. It has no real value and can’t be bought or cashed in.',
  choices: [
    { value: 0, label: 'Points' },
    { value: 100_000, label: 'Money, about $100,000 each' },
    { value: 1_000_000, label: 'Money, about $1 million each' },
    { value: 100_000_000, label: 'Money, about $100 million each' },
    { value: 1_000_000_000, label: 'Money, about $1 billion each' },
  ],
};

/** Stands in for the stack at a table that has none (Competition Rules): points that often change hands in a match. */
const NOMINAL_STACK = 200;

/**
 * What a point is worth when everyone should start with about `opts.money`. It is kept to a round
 * number, since people multiply by it in their heads, so the stack can land a little off the target.
 */
export function pointValue(opts: Opts, stack: number): Pick<CoreRules, 'pointValue'> {
  const target = Number(opts.money ?? 0) / (stack || NOMINAL_STACK);
  if (!target) return {};
  const unit = 10 ** Math.floor(Math.log10(target));
  const off = (n: number) => Math.abs(Math.log(n / target));
  const round = [1, 1.5, 2, 2.5, 3, 4, 5, 10].map((m) => m * unit).filter((n) => n >= 1 && Number.isInteger(n));
  return { pointValue: round.reduce((best, n) => (off(n) < off(best) ? n : best), Math.max(1, 10 * unit)) };
}

/** The part of `CoreRules` the options above decide. */
export const matchRules = (opts: Opts): Pick<CoreRules, 'startingPoints' | 'stakes' | 'bust' | 'pointValue'> => ({
  startingPoints: Number(opts.startingPoints), stakes: Number(opts.stakes ?? 1), bust: !!opts.bust,
  ...pointValue(opts, Number(opts.startingPoints)),
});

/** At least one deal each per round, and exactly one where the deal always passes. */
export const roundHands = (opts: Opts, seats = 4, exact = false): MatchHands => ({ hands: roundsOf(opts) * seats, exact });
export const fixedHands = (opts: Opts): MatchHands => ({ hands: Number(opts.hands), exact: true });

interface Tuning {
  /**
   * Stakes for the High stakes match, on an ordinary stack. Tuned in bot matches so that about half
   * of a stack changes hands and somebody is broke before the end in a quarter to two thirds of them.
   */
  high: number;
  /**
   * A stack and stakes that leave somebody broke before the cap in about nine bot matches out of ten.
   * An ordinary stack at ordinary stakes outlasts eight wind rounds at most tables.
   */
  knockout: Opts;
}

export const HIGH = 'A million dollars each in play money, and payments big enough to break somebody.';
const highStakes = (by: number): Opts => ({ money: 1_000_000, bust: true, ...(by > 1 ? { stakes: by } : {}) });

export const windFormats = ({ high, knockout }: Tuning): Format[] => [
  { id: 'quick', name: 'Quick', description: 'One wind round, with a turn as dealer for everyone.', opts: { length: 'east' } },
  { id: 'half', name: 'Half', description: 'Two wind rounds, East and South.', opts: { length: 'south' } },
  { id: 'standard', name: 'Standard', description: 'The full game: East, South, West and North.', opts: {} },
  { id: 'marathon', name: 'Marathon', description: 'Two full games in one. All four winds, twice.', opts: { length: 'double' } },
  { id: 'high', name: 'High stakes', description: HIGH, opts: highStakes(high) },
  { id: 'knockout', name: 'Knockout', description: 'Play until somebody goes broke, or for eight wind rounds at most.', opts: { length: 'double', bust: true, ...knockout } },
];

export const handFormats = ({ high, knockout }: Tuning): Format[] => [
  { id: 'quick', name: 'Quick', description: 'A short match of four hands.', opts: { hands: 4 } },
  { id: 'standard', name: 'Standard', description: 'Eight hands, the usual match here.', opts: {} },
  { id: 'long', name: 'Long', description: 'Sixteen hands, twice the usual match.', opts: { hands: 16 } },
  { id: 'marathon', name: 'Marathon', description: 'Thirty-two hands. Plenty of time to come back.', opts: { hands: 32 } },
  { id: 'high', name: 'High stakes', description: HIGH, opts: highStakes(high) },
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
