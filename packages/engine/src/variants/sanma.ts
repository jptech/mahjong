/**
 * Three-player Japanese mahjong. The shared Riichi scorer and settlements use the actual number
 * of seats for tsumo loss, honba, drawn hands, dealer rotation and final scores.
 */
import type { OptionDef } from '../core/types.ts';
import type { Variant } from '../core/variant.ts';
import { roundHands, startingPoints } from './match.ts';
import { riichi } from './riichi.ts';

const points = [
  { value: 35000, label: '35,000' },
  { value: 40000, label: '40,000' },
];
const stacks = startingPoints(35000, [35000, 40000, 70000, 100000]);

const optionDefs = riichi.optionDefs.filter((d) => d.key !== 'tripleRonAbort').map((d): OptionDef => {
  switch (d.key) {
    case 'startingPoints': return stacks;
    case 'returnPoints': return { ...d, description: 'With 70,000 points or more to start, the target is the starting stack.', default: 40000, choices: points };
    case 'uma':
      return {
        ...d, default: '15',
        choices: [
          { value: 'none', label: 'None' },
          { value: '15', label: '+15 / 0 / −15' },
          { value: '20', label: '+20 / 0 / −20' },
        ],
      };
    case 'redFives': return { ...d, description: 'One red 5 Dots and one red 5 Bamboo each count as a bonus dora.' };
    case 'abortiveDraws': return { ...d, description: 'Nine terminals and honors, or four kans by more than one player.' };
    default: return d;
  }
});

export const sanma: Variant = {
  ...riichi,
  id: 'sanma',
  name: 'Three-player Riichi',
  native: '三人麻雀',
  tagline: 'Sanma for three, with North bonuses and no Chi',
  description:
    'Play Riichi with just the 1 and 9 of Characters. On your draw, set a North aside for a bonus and draw again, or keep it for your hand. You can call Pon and Kan. Build sequences by drawing them yourself.',
  optionDefs,
  presets: [
    { id: 'standard', name: 'Standard', description: 'Two red fives, North bonuses and tsumo loss.', opts: {} },
    { id: 'classic', name: 'No red fives', description: 'Keep North bonuses and play with plain fives. First and last get ±20 uma.', opts: { redFives: false, uma: '20' } },
  ],
  // The same matches as at four seats, from Sanma's bigger stack.
  formats: riichi.formats.filter((f) => f.id !== 'tournament').map((f) => (
    f.id === 'long' ? { ...f, opts: { ...f.opts, startingPoints: 70000 } } : f)),
  matchHands: (opts) => roundHands(opts, 3),
  coreRules(opts) {
    return {
      ...riichi.coreRules(opts),
      playerCount: 3,
      excludedKinds: [1, 2, 3, 4, 5, 6, 7],
      chi: false,
      kita: true,
      deadWall: 18,
      tripleRonAbort: false,
    };
  },
};
