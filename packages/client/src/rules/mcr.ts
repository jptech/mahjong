/** Competition scoring reference. Each illustrated hand is checked against the engine in tests. */
import { MCR_PATTERNS } from '@mahjong/engine';
import type { ScoringGroup, VariantGuide } from './content.ts';

type Fan = keyof typeof MCR_PATTERNS;
const explanations: Record<Fan, [string, string?]> = {
  big_four: ['Make a pung or kong of each wind. This covers All Pungs and the wind bonuses.', '11122233344455z'],
  big_three: ['Make a pung or kong of each dragon.', '555666777z123m33s'],
  green: ['Use only 2, 3, 4, 6 and 8 Bamboo and the green dragon. The dragon is optional.', '234234666888s66z'],
  gates: ['Hold 1112345678999 in one suit before winning. Any of the nine numbers in that suit can finish it.', '11123455678999m'],
  four_kongs: ['Declare four kongs, then finish the pair. This covers All Pungs and Single Wait.'],
  shifted_pairs: ['Make seven consecutive pairs in one suit.', '11223344556677m'],
  orphans: ['Collect every 1, every 9 and all seven honors, then double any one of those thirteen kinds.', '119m19p19s1234567z'],
  terminals: ['Use only 1s and 9s. Seven Pairs can also qualify.', '111999m111999p99s'],
  little_four: ['Make three wind pungs and a pair of the fourth wind. Seat and round wind bonuses still apply.', '11122233344z234s'],
  little_three: ['Make two dragon pungs and a pair of the third dragon.', '55566677z123m789p'],
  honors: ['Use winds and dragons throughout, including the pair.', '11133355566677z'],
  four_hidden: ['Keep all four pungs or kongs concealed. A winning discard can only finish the pair.', '222666m111p444s22z'],
  pure_ends: ['In one suit make 123 twice, 789 twice and a pair of 5s.', '11223355778899p'],
  quadruple: ['Make the same chow four times in one suit. Do not add Tile Hog for those four copies.', '111122223333m55p'],
  four_shifted_pungs: ['Make four pungs of consecutive numbers in one suit. A pung of 1s or 9s adds one point. Skip All Pungs.', '111222333444m88s'],
  four_shifted_chows: ['Start four chows in one suit one or two numbers apart. Keep the same step throughout.', '123345567789s22z'],
  three_kongs: ['Declare three kongs. Concealed kongs can earn extra points.'],
  mixed_terminals: ['Use both honors and terminals, with no numbers from 2 to 8.', '111999s999p11155z'],
  pairs: ['Keep seven pairs concealed. Four identical tiles may count as two pairs.', '2244m3355p8899s11z'],
  greater: ['Collect all seven honors and seven different tiles from one knitted straight.', '147m258p3s1234567z'],
  even: ['Use only even numbers for every pung, kong and the pair.', '222444m666p888s44s'],
  flush: ['Use one suit and no honors.', '12334566678911m'],
  pure_triple: ['Make the same chow three times in one suit.', '333444555p345m55s'],
  pure_shifted_pungs: ['Make pungs of three consecutive numbers in one suit.', '333444555s789p22m'],
  upper: ['Use only 7s, 8s and 9s.', '789m789p789s999m77p'],
  middle: ['Use only 4s, 5s and 6s.', '456m456p456s666m55p'],
  lower: ['Use only 1s, 2s and 3s.', '123m123p123s111s22m'],
  straight: ['Make 123, 456 and 789 in one suit.', '123456789p444s22m'],
  mixed_ends: ['Make 123 and 789 in each of two suits, with a pair of 5s in the third.', '123789m123789s55p'],
  pure_shifted_chows: ['Make three chows in one suit, starting one or two numbers apart with a constant step.', '123345567m777s88p'],
  fives: ['Every chow, pung, kong and the pair must contain a 5.', '345m456p567s555m55s'],
  triple_pung: ['Make pungs of one number in all three suits.', '333m333p333s456p77z'],
  three_hidden: ['Make three pungs or kongs without claiming their tiles.', '333m444p555s789m77z'],
  lesser: ['Use five or six different honors and enough different tiles from one knitted straight to make fourteen singles.', '147m258p369s12345z'],
  knitted: ['Use 147 in one suit, 258 in another and 369 in the third. Finish with one set and a pair, or five different honors.', '147m258p369s55511z'],
  upper_four: ['Use only numbers from 6 to 9.', '678m789p666s777m88p'],
  lower_four: ['Use only numbers from 1 to 4.', '123m234p111s333m44p'],
  winds: ['Make pungs of three different winds. Seat and round wind bonuses still apply.', '111222444z567m55s'],
  mixed_straight: ['Make 123, 456 and 789, each in a different suit.', '123m456p789s222m33z'],
  reversible: ['Use only 1, 2, 3, 4, 5, 8 and 9 Dots, 2, 4, 5, 6, 8 and 9 Bamboo and white dragons.', '123345p456888s55z'],
  mixed_triple: ['Make the same chow in all three suits. This pattern alone clears the minimum.', '123m123p123s456m55z'],
  mixed_shifted_pungs: ['Make pungs of three consecutive numbers, each in a different suit.', '222m333p444s789m77z'],
  chicken: ['Finish a hand worth exactly zero before flowers. Even a one-point pattern rules this out.'],
  last_draw: ['Draw the final tile of the wall and win. This covers Self-Drawn.'],
  last_claim: ['Win on the final discard after the wall runs out.'],
  replacement: ['Win directly on a kong replacement. If it is a flower, the next replacement cannot earn this bonus.'],
  rob: ['Win on a tile another player adds to an exposed pung. Do not add Last Tile.'],
  two_hidden_kongs: ['Declare two concealed kongs. They already include Two Concealed Pungs.'],
  pungs: ['Make four pungs or kongs and a pair. A discard can finish a pung.', '222888m444p666s55z'],
  half: ['Use one suit with one or more honors.', '123456789m55511z'],
  mixed_shifted_chows: ['Start three chows one number apart, each in a different suit.', '234m345p456s777m88s'],
  types: ['Include all three suits, at least one wind and at least one dragon.', '123m456p789s11155z'],
  melded: ['Call all four sets, then take a discard to finish the pair. This covers Single Wait.'],
  dragons: ['Make pungs of two different dragons.', '555777z123m456p11s'],
  outside: ['Include a 1, a 9 or an honor in every set and the pair.', '123789m123p999s22z'],
  fully_closed: ['Win by self-draw without exposing any sets. Concealed kongs are fine.', '123m123p123s456m55z'],
  two_kongs: ['Declare two exposed kongs. With one exposed and one concealed, add Concealed Kong for a total of six.'],
  last_copy: ['Win when the other three copies of that tile are already visible in discards or exposed sets.'],
  dragon: ['Make one dragon pung or kong.', '123m456p789s55522z'],
  prevalent: ['Make a pung or kong of the round wind. If it is also your wind, score both.', '123m456p789s11155z'],
  seat: ['Make a pung or kong of your seat wind.', '123m456p789s22255z'],
  closed: ['Win on a discard without showing a set. Concealed kongs are fine.', '123m123p123s456m55z'],
  chows: ['Make four chows and a numbered pair. A knitted straight can take the place of three chows.', '123m123p123s456m55p'],
  hog: ['Use all four copies of a tile across different groups. A kong does not count.', '111123m456p789s55z'],
  double_pung: ['Make pungs of the same number in two suits.', '333m333p111s678m66z'],
  two_hidden: ['Make two pungs or kongs without claiming any of their tiles.', '333m333p123456s77z'],
  hidden_kong: ['Declare a kong from four tiles you drew yourself.'],
  simples: ['Use only numbers from 2 to 8, including the pair.', '234m234p234s567m66s'],
  pure_double: ['Repeat a chow in the same suit.', '123123456789p55m'],
  mixed_double: ['Make matching chows in two suits.', '123456789m123p55s'],
  short: ['Join two chows in one suit into six consecutive numbers.', '123m123p123s456m55z'],
  two_ends: ['Make 123 and 789 in the same suit.', '123789m123p999s22z'],
  terminal_pung: ['Make a pung or kong of a 1, a 9 or a wind that earns no other wind points.', '123m456p789s999m44z'],
  melded_kong: ['Declare an exposed kong, including by adding to an exposed pung.'],
  void: ['Use exactly two of the three suits. Honors are optional.', '123456789m123p55m'],
  no_honors: ['Use no winds or dragons. Skip this if another pattern already requires it.', '123456789m444p55s'],
  edge: ['Wait only for 3 to finish 12 or only for 7 to finish 89.', '123m123p123s456m55z'],
  gap: ['Wait only for the middle tile of a chow, such as 5 between 4 and 6.', '123m123p123s456m55z'],
  single: ['Wait only for the tile that completes your pair.', '123m123p123s456m55z'],
  draw: ['Win on your own draw. Fully Concealed Hand, Last Tile Draw and Out with Replacement Tile already include this.'],
  flowers: ['Each flower or season adds one point after the hand qualifies for a win.'],
};

function chart(): ScoringGroup[] {
  const groups = new Map<number, ScoringGroup>();
  for (const key of Object.keys(explanations) as Fan[]) {
    const [name, native, n] = MCR_PATTERNS[key];
    const [description, example] = explanations[key];
    const group = groups.get(n) ?? { title: n + ' fan', items: [] };
    group.items.push({ name, native, value: String(n), description, example });
    groups.set(n, group);
  }
  return [...groups.values()];
}

export const MCR: VariantGuide = {
  id: 'mcr', name: 'Mahjong Competition Rules', native: '國標麻將',
  summary: 'Plan for eight fan before you call. A single Mixed Triple Chow gets you there. Smaller patterns can work together, and a concealed hand leaves more ways to qualify.',
  facts: [
    '144 tiles including flowers and seasons. Play to the end of the wall.',
    'Reach eight fan before counting your flowers. There are 81 scoring patterns.',
    'Chow from the left. Pung, kong or win from any seat. The first winner in turn order takes the discard.',
    'Start at zero points. East moves on every hand, even on a draw.',
    'A standard match is sixteen hands. Shorter and longer ones are available.',
  ],
  sections: [
    { id: 'eight', title: 'Can I win yet?', body: [
      'First complete four sets and a pair, Seven Pairs, Thirteen Orphans or a knitted hand. Then add up the fan. The same hand may qualify on a self-draw and fall short on a discard.',
      'Try [123m123p12s456m55z]. Take [3s] on a discard without exposing a set. Mixed Triple Chow earns 8, Concealed Hand earns 2, Short Straight earns 1 and Edge Wait earns 1. That makes 12 fan.',
      'A flower is set aside and replaced from the back of the wall. Seven fan plus a flower still falls short. A hand with no fan at all before flowers is the special eight-point Chicken Hand.',
    ] },
    { id: 'knit', title: 'How to knit a hand', body: [
      'Assign [147m], [258p] and [369s] to three different suits in any order. Keep all nine tiles concealed. Add one set and a pair, as in [147m258p369s55511z]. You can call the extra set.',
      'Another route uses fourteen different tiles. Take five to seven distinct honors and fill the other spaces from one knitted straight. With all seven honors you earn 24 fan. Five or six honors earn 12, plus 12 more if you have all nine suited tiles.',
    ] },
    { id: 'combine', title: 'Which patterns add together?', body: [
      'The game chooses the highest scoring split. A group cannot count as both a pung and part of a chow. A stronger pattern replaces the smaller patterns it includes, so Full Flush already covers No Honors.',
      'When comparing chows, each new comparison needs a fresh chow. In [123123456789m55p] take Pure Straight, then use the spare 123 for Pure Double Chow. You cannot reuse those same chows for Short Straight too.',
      'A pung or kong can earn both Seat Wind and Prevalent Wind. A concealed kong counts as a concealed pung and stays hidden until settlement. A pung completed by a winning discard counts as exposed for concealed pung bonuses.',
    ] },
    { id: 'payments', title: 'Who pays?', body: [
      'Each opponent pays the winner eight points. On a discard the player who threw it also pays the hand value, including flowers. For 12 fan with no flowers that makes 20 + 8 + 8, or 36 points.',
      'On a self-draw each opponent adds the full hand value. A 12-fan self-draw earns 20 from each opponent, or 60 points. East pays and receives the usual amounts. A draw pays nothing.',
      'After a match of sixteen hands or more, rank the players by total points. First place earns 4 table points, second 2, third 1 and fourth 0. Tied players share the awards for those places equally. Matches of four or eight hands show the totals only.',
    ] },
  ],
  scoring: chart(),
  houseRules: [
    'This table uses the World Mahjong Organization scoring chart. The engine counts the highest legal score and resolves claims automatically.',
    'The same four players stay at their seats. Winds rotate through each round. Flowers are always replaced. There are no tournament time penalties.',
    'There is no starting stack, stakes option or going broke. The competition format fixes what each hand pays.',
  ],
};
