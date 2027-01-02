/** The rule book's illustrated hands must be legal and score the pattern printed beside them. */
import { expect, test } from 'bun:test';
import { parseTiles, scoreHand, tileToString, VARIANT_LIST, type ScoreItem, type VariantId } from '@mahjong/engine';
import { GUIDES } from '../src/rules/content.ts';
import { patternDescription } from '../src/rules/scoring.ts';

/** Diagrams show the completed hand. Try each possible finish, including pair and inside waits. */
function scoreExample(variant: VariantId, name: string, notation: string): ScoreItem | undefined {
  const tiles = parseTiles(notation).map((id) => tileToString(id));
  const opts = variant === 'hk' && name === 'Seven Pairs' ? { sevenPairs: true } : undefined;
  // Wuhan hands must be opened: take any pung or chow in the picture as the call.
  const calls = variant !== 'wuhan' ? [[]] : [...new Set(tiles)].flatMap((t) => {
    const run = [0, 1, 2].map((i) => `${Number(t[0]) + i}${t[1]}`);
    return [
      ...(tiles.filter((x) => x === t).length >= 3 ? [[t, t, t]] : []),
      ...(t[1] !== 'z' && run.every((x) => tiles.includes(x)) ? [run] : []),
    ];
  });
  for (const call of calls) for (const win of new Set(tiles)) {
    const rest = tiles.slice();
    for (const t of call) rest.splice(rest.indexOf(t), 1);
    if (!rest.includes(win)) continue;
    rest.splice(rest.indexOf(win), 1);
    const open = call.length ? { melds: [`${call[0] === call[1] ? 'pon' : 'chi'}:${call.join('')}`], wild: '3p' } : {};
    for (const tsumo of [false, true]) {
      // The illustrated seat wind is South and the prevailing wind is East.
      const ev = scoreHand({ variant, hand: rest.join(''), win, seatWind: 1, roundWind: 0, tsumo, opts, ...open });
      if (!ev?.valid) continue;
      const item = ev.items.find((i) => i.name === name);
      if (item) return item;
    }
  }
}

for (const { id, name } of VARIANT_LIST) {
  test(`${name} rule book examples agree with the scorer and result sheet`, () => {
    const guide = GUIDES[id];
    expect(guide.id).toBe(id);
    const examples = guide.scoring.flatMap((g) => g.items).filter((i) => i.example);
    expect(examples.length).toBeGreaterThan(0);
    for (const e of examples) {
      const message = `${e.name} (${e.example})`;
      const item = scoreExample(id, e.name, e.example!);
      if (!item) throw new Error(`No legal finish scores ${message}`);
      expect(patternDescription(id, item), message).toBe(e.description);
      if (/yakuman/i.test(e.value)) expect(item.value, message).toBe(e.value === 'Double yakuman' ? 2 : 1);
      else if (/limit|fence/i.test(e.value)) expect(item.limit, message).toBe(true);
      else expect(item.value, message).toBe(parseInt(e.value.replace('×', ''), 10));
    }
  });
}
