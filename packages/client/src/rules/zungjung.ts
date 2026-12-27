/** In-game reference for Alan Kwan's Zung Jung v3.3 scoring system. */
import { ZJ_PATTERNS } from '@mahjong/engine';
import type { ScoringItem, VariantGuide } from './content.ts';

function pattern(key: keyof typeof ZJ_PATTERNS, description: string, example?: string): ScoringItem {
  const [name, native, n] = ZJ_PATTERNS[key];
  return { name, native, value: key === 'honor' ? '10 each' : String(n), description, example };
}

export const ZUNGJUNG: VariantGuide = {
  id: 'zungjung', name: 'Zung Jung', native: '中庸麻雀',
  summary: 'Alan Kwan’s Zung Jung rewards combining several patterns in one hand. The player who first throws a winning tile can be responsible even when someone else throws it again.',
  facts: [
    '136 tiles, no flowers. Keep 14 tiles in reserve.',
    'Win with four sets and a pair, Seven Pairs or Thirteen Orphans.',
    'Chow from the left. Pung, kong or win from any seat. First in turn order wins a tie.',
    'Start at 2,000 points. Play 16 hands, or four in Quick. East always moves on.',
  ],
  sections: [
    { id: 'adding', title: 'Choose one reading', body: [
      'Find the split into sets that pays the most. Add every matching pattern, counting each once. Value Honors score for each qualifying set. For related patterns such as two and three kongs, use only the highest one.',
      'A total of 320 or more stops at 320. If a single pattern is worth at least 320, take the highest such pattern alone, even if it exceeds 320.',
      'For example, [123m123p123s789p55s] has All Chows (5) and Three Similar Chows (35). With none of the sets exposed it also earns Concealed Hand (5), for 45 points.',
      'With [112233m445566p77z] closed, Seven Pairs would score 30. Splitting into four chows gives 60 for two pairs of identical chows, 5 for All Chows and 5 for Concealed Hand. Use the 70, without adding Seven Pairs.',
    ] },
    { id: 'pay', title: 'Who pays for a big hand?', body: [
      'The winner receives three times the hand value. Everyone pays one share on a self-draw or for a hand worth at most 25. For a larger discard win, two opponents pay 25 each and the responsible player covers the rest. For the 45-point example, that is 25 + 25 + 85 = 135.',
      'Look back as far as the winner’s previous discard, including that discard. Whoever first threw the winning tile in this interval is responsible. If the winner threw it first, split the cost equally. When someone robs an added kong, its owner is responsible.',
      'A draw pays nothing. There is no penalty for winning on a tile you discarded before.',
      'Suppose North and East each throw a wind, then South and West each throw [3s]. If North wins on West’s tile, South is responsible. If North had thrown [3s] instead of a wind, everyone would pay equally.',
    ] },
  ],
  scoring: [
    { title: 'Shape and suits', items: [
      pattern('plain', 'A complete hand without another pattern. For example, as South with [333z] exposed and [123m456p789s55m] otherwise. The five-point option disallows it.'),
      pattern('chows', 'Four runs, with any pair. Calls are fine.', '123m456p234789s55z'),
      pattern('closed', 'A four-set hand without exposed calls. Concealed kongs and winning on a discard are fine.'),
      pattern('simples', 'Only suit tiles numbered 2 through 8.'),
      pattern('mixed', 'One suit plus honors.', '123456789s11155z'),
      pattern('pure', 'One suit without honors.', '12334455678999p'),
      pattern('gates', 'Start with exactly [1112345678999m] in any one suit and win on any rank in that suit.'),
      pattern('pairs', 'Seven pairs including an undeclared four of a kind as two pairs. No Concealed Hand bonus.', '111144m6677p8899s'),
      pattern('orphans', 'Every terminal and honor, plus a duplicate. No Concealed Hand or Terminals and Honors bonus.', '19m19p19s12345677z'),
    ] },
    { title: 'Dragons and winds', intro: 'Value Honors can add to a larger wind or dragon pattern. A kong counts as a pung here and below.', items: [
      pattern('honor', 'Each pung of a dragon or your seat wind. The round wind gives no bonus.', '123m456p789s55522z'),
      pattern('small_dragons', 'Two dragon pungs and a pair of the third.', '123m789s55566677z'),
      pattern('dragons', 'Three dragon pungs. Add 30 for the three Value Honors.', '123m22p555666777z'),
      pattern('small_three', 'Two wind pungs and a pair of another wind.', '234m789p11133344z'),
      pattern('three_winds', 'Three wind pungs.'),
      pattern('small_four', 'Three wind pungs and a pair of the fourth.'),
      pattern('four_winds', 'Four wind pungs. This scores 400 on its own.', '111222333444z55m'),
      pattern('honors', 'Only winds and dragons.'),
    ] },
    { title: 'Pungs and kongs', intro: 'A pung finished with a winning discard counts as exposed. Count only the best concealed-pung bonus and the best kong bonus.', items: [
      pattern('pungs', 'All four sets are pungs or kongs.'),
      pattern('two_hidden', 'Two pungs made entirely with your own draws.'),
      pattern('three_hidden', 'Three concealed pungs.'),
      pattern('four_hidden', 'Four concealed pungs. You can still win on a discard if it completes your pair.', '111m333p555777s22z'),
      pattern('one_kong', 'One declared kong, open or concealed.'),
      pattern('two_kongs', 'Two declared kongs.'),
      pattern('three_kongs', 'Three declared kongs.'),
      pattern('four_kongs', 'Four declared kongs.'),
    ] },
    { title: 'Repeated and consecutive sets', intro: 'Use the best identical-chow pattern, the best similar-pung pattern and the longest consecutive pung run.', items: [
      pattern('double', 'The same run twice in one suit.', '123123m555p789s44z'),
      pattern('twice', 'Two different runs, each repeated.', '123123m456456s77p'),
      pattern('triple', 'Three copies of one run.'),
      pattern('quad', 'Four copies of one run.', '111122223333m55p'),
      pattern('similar', 'The same run in all three suits.', '123m123789p123s55s'),
      pattern('small_similar', 'Pungs of the same rank in two suits and that rank as the pair in the third.', '333m333p33s456789m'),
      pattern('similar_pungs', 'A pung of the same rank in each suit.'),
      pattern('straight', 'Three runs covering 1 through 9 in one suit.', '123456789m234p66s'),
      pattern('three_run', 'Pungs of three consecutive ranks in one suit.', '222333444m123p88s'),
      pattern('four_run', 'Pungs of four consecutive ranks in one suit.', '222333444555m88p'),
    ] },
    { title: 'Terminals', intro: 'Only the best qualifying pattern from this group counts.', items: [
      pattern('mixed_out', 'Every set and the pair include a 1, 9 or honor.', '123789m999p111s55z'),
      pattern('pure_out', 'Every set and the pair include a 1 or 9.'),
      pattern('mixed_ends', 'Only terminals and honors in All Pungs or Seven Pairs.', '1199m1199p1199s77z'),
      pattern('ends', 'Every tile is a 1 or 9.', '111999m111p999s11s'),
    ] },
    { title: 'Timing', items: [
      pattern('last', 'Win on the final draw. This also applies to a kong replacement that exhausts the wall.'),
      pattern('river', 'Win on the last discard.'),
      pattern('replacement', 'Win on a kong replacement.'),
      pattern('rob', 'Win on the tile added to an open pung.'),
      pattern('heaven', 'East wins directly on the initial deal.'),
      pattern('earth', 'Win on East’s very first discard before any kong.'),
    ] },
  ],
  houseRules: [
    'Standard allows a one-point win. The Five points preset sets a minimum of five.',
    'This table uses the formal payoff scheme in Zung Jung v3.3. It scores the best reading automatically.',
  ],
};
