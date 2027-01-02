/** Rules and scoring reference for the five-set Taiwanese table. */
import type { ScoringItem, VariantGuide } from './content.ts';

const tai = (name: string, native: string, n: number | string, description: string, example?: string): ScoringItem =>
  ({ name, native, value: `${n} tai`, description, example });

export const TAIWAN: VariantGuide = {
  id: 'taiwan', name: 'Taiwanese 16-Tile', native: '台灣十六張',
  summary: 'Everyone starts with 16 tiles. Aim for five sets and a pair. With an extra set to build, a useful chow or pung can save you a whole turn.',
  facts: [
    '144 tiles including flowers and seasons. Keep 16 tiles in reserve.',
    'Five sets and a pair win. There is no minimum tai.',
    'Chow from the left. Pung, kong or win from any seat. The first winner in turn order takes a contested discard.',
    'Start at 500 points and play four wind rounds by default. The dealer repeats after winning or a draw.',
  ],
  sections: [
    { id: 'extra', title: 'Count to five', body: [
      'In [123m555m456p234s777z11p] the three runs and two pungs make five sets. The [11p] is the pair. Each kong still counts as one set and brings a replacement draw.',
      'Each flower or season goes on the table. Draw a replacement from the back of the wall. The seat numbers are East 1, South 2, West 3 and North 4.',
    ] },
    { id: 'pay', title: 'Add tai to the base', body: [
      'Add the tai for the patterns below to the base payment of 3. On a discard, just the discarder pays. When you rob an added kong, only its owner pays. On a self-draw, each opponent pays.',
      'A payment involving East costs 1 extra, plus 2 more for each consecutive repeat. For example, on a first deal a non-dealer who self-draws with 4 tai receives 7 from two opponents and 8 from East, for 22 total.',
      'A draw pays nothing. The next hand has a larger dealer bonus.',
    ] },
    { id: 'wait', title: 'Check every possible finish', body: [
      'Suppose you have exposed four sets in Characters and hold [35s88p]. Only [4s] finishes, so this is a Single Wait. With [34s88p] instead, [2s] or [5s] can win. The shape still has two waits even if all four copies of one tile have been discarded.',
      'If all five sets are exposed and only [8p] is in your hand, winning on a discarded [8p] scores both Fully Exposed and Single Wait. Drawing it yourself scores Self-Drawn and Single Wait.',
    ] },
  ],
  scoring: [
    { title: 'Ways to win', items: [
      tai('Concealed Hand', '門清', 1, 'Win on a discard or rob an added kong with no exposed sets. A concealed kong keeps the hand closed.'),
      tai('Self-Drawn', '自摸', 1, 'Draw your winning tile with an open hand.'),
      tai('Concealed Self-Draw', '門清一摸三', 3, 'Draw your winning tile with a closed hand. Replaces the two individual bonuses.'),
      tai('Heavenly Hand', '天胡', 24, 'East wins on the initial deal. Replaces Concealed Self-Draw.'),
      tai('Earthly Hand', '地胡', 16, 'A non-dealer wins on their first draw before a call or kong. Replaces Concealed Self-Draw.'),
      tai('Single Wait', '獨聽', 1, 'Only one tile kind completes the hand, by finishing a pair, filling a gap or completing an edge such as [12m].'),
      tai('Fully Exposed', '全求', 1, 'Expose five sets and win on a discard for your pair.'),
      tai('Kong Replacement', '槓上開花', 1, 'Win on a replacement drawn directly after a kong. A flower replacement does not count.'),
      tai('Robbing a Kong', '搶槓', 1, 'Win on the fourth tile added to an exposed pung.'),
      tai('Last Draw', '海底撈月', 1, 'Win on the final live draw. Replacement draws do not count.'),
    ] },
    { title: 'Sets and suits', items: [
      tai('Flat Hand', '平胡', 2, 'Win on a discard or rob an added kong with five runs, no honors or bonus tiles, and more than one possible winning tile.', '123456m234567p345s88m'),
      tai('Exposed Kongs', '明槓', 1, 'For each called or added kong.'),
      tai('Concealed Kongs', '暗槓', 2, 'For each kong declared from your own tiles.'),
      tai('Concealed Pungs', '暗刻', '2 / 5 / 8', 'For three, four or five concealed pungs, including concealed kongs. A pung finished on a discard is exposed.', '222555m444p123789s66z'),
      tai('All Pungs', '碰碰胡', 4, 'Five pungs or kongs and a pair.', '222555m444p333777s66z'),
      tai('Mixed One Suit', '混一色', 4, 'One suit with honors.', '123456789s11155522z'),
      tai('All One Suit', '清一色', 8, 'Only one suit, no honors.', '12312345645678999p'),
      tai('All Honors', '字一色', 8, 'Only winds and dragons.', '11122233355566677z'),
    ] },
    { title: 'Honors and bonus tiles', intro: 'Kongs count as pungs. The larger dragon and wind patterns replace individual bonuses for that group.', items: [
      tai('Seat Wind', '門風', 1, 'A pung of your own wind.'),
      tai('Round Wind', '圈風', 1, 'A pung of the prevailing wind. Both wind bonuses apply if the winds match.'),
      tai('Dragon Sets', '三元牌', 1, 'For each dragon pung.'),
      tai('Small Three Dragons', '小三元', 4, 'Two dragon pungs and a pair of the third.', '123m456p789s55566677z'),
      tai('Big Three Dragons', '大三元', 8, 'Three dragon pungs.'),
      tai('Small Four Winds', '小四喜', 8, 'Three wind pungs and a pair of the fourth.'),
      tai('Big Four Winds', '大四喜', 16, 'Four wind pungs.', '123m11122233344455z'),
      tai('Bonus Tiles', '花牌', 1, 'Each seat flower and seat season, or each bonus tile with the all-flowers option.'),
      tai('Eight Immortals', '八仙過海', 8, 'All eight bonus tiles in a winning hand. Replaces individual bonuses.'),
    ] },
  ],
  houseRules: [
    'This table uses a base of 3 with dealer bonuses and seat flowers. Choose a base of 1, 3, 5 or 10. Dealer bonuses and counting every flower are separate options.',
    'All flowers counts every flower and season and disables dealer bonuses. There are no special winning shapes or automatic flower wins.',
  ],
};
