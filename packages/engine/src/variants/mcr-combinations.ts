/** Choose scoring relationships among up to four chows or pungs without reusing whole groups.
 * For example, a duplicate 123 alongside 123/456/789 earns the straight and one extra relation. */
import { suitOf, type Kind } from '../tiles.ts';
import { MCR_PATTERNS, type Fan } from './mcr-fan.ts';

function relation(kinds: Kind[], chows: boolean, pair: Kind): Fan | undefined {
  const n = kinds.length;
  const suits = new Set(kinds.map(suitOf));
  const pure = suits.size === 1;
  const ranks = kinds.map(k => k % 9).sort((a, b) => a - b);
  const steps = (step: number) => ranks.every((r, i) => r === ranks[0]! + step * i);
  if (n === 2) {
    if (!chows) return steps(0) ? 'double_pung' : undefined;
    if (steps(0)) return pure ? 'pure_double' : 'mixed_double';
    if (pure && steps(3)) return 'short';
    if (pure && steps(6)) return 'two_ends';
  }
  if (n === 3 && (pure || suits.size === 3)) {
    if (!chows) {
      if (steps(0)) return 'triple_pung';
      if (steps(1)) return pure ? 'pure_shifted_pungs' : 'mixed_shifted_pungs';
    } else {
      if (steps(0)) return pure ? 'pure_triple' : 'mixed_triple';
      if (steps(3)) return pure ? 'straight' : 'mixed_straight';
      if (steps(1)) return pure ? 'pure_shifted_chows' : 'mixed_shifted_chows';
      if (pure && steps(2)) return 'pure_shifted_chows';
    }
  }
  if (n === 4) {
    if (!chows) return pure && steps(1) ? 'four_shifted_pungs' : undefined;
    if (pure && steps(0)) return 'quadruple';
    if (pure && (steps(1) || steps(2))) return 'four_shifted_chows';
    if (pair < 27 && pair % 9 === 4 && ranks.join() === '0,0,6,6') {
      if (pure && suits.has(suitOf(pair))) return 'pure_ends';
      if (suits.size === 2 && !suits.has(suitOf(pair)) && new Set(kinds).size === 4) return 'mixed_ends';
    }
  }
  return undefined;
}

/** The non-repeat and account-once principles. Start with the strongest relation. Every further
 * relation must bring at least one fresh set and the same fan cannot score twice on one set.
 * Exploring orders matters when four chows can be paired in several ways. */
export function combinations(kinds: Kind[], chows: boolean, pair: Kind): Fan[] {
  const links: { fan: Fan; mask: number; points: number }[] = [];
  for (let mask = 3; mask < 1 << kinds.length; mask++) {
    const selected = kinds.filter((_, i) => mask & (1 << i));
    if (selected.length < 2) continue;
    const fan = relation(selected, chows, pair);
    if (fan) links.push({ fan, mask, points: MCR_PATTERNS[fan][2] });
  }
  const strongest = Math.max(0, ...links.map(l => l.points));
  let best: Fan[] = [], max = 0;
  const path: typeof links = [];
  function visit(used: number, score: number) {
    if (score > max) {
      max = score;
      best = path.map(l => l.fan);
    }
    for (const link of links) {
      if (!used && link.points < strongest) continue;
      const old = used & link.mask;
      if (old & (old - 1)) continue; // no combination of two already-accounted sets
      if (old && path.some(l => l.fan === link.fan && (l.mask & old))) continue;
      path.push(link);
      visit(used | link.mask, score + link.points);
      path.pop();
    }
  }
  visit(0, 0);
  return best;
}
