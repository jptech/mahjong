/** Guide to this table's Wuhan rules. */
import type { VariantGuide } from './content.ts';

export const WUHAN: VariantGuide = {
  id: 'wuhan', name: 'Wuhan', native: '武漢麻將',
  summary: 'Every hand has a new wild tile, and everything doubles. Calls, kongs and Red Dragons raise what you win, but also what you pay when somebody else does. Everyone pays for every win, so a slow hand is an expensive one.',
  facts: [
    '136 tiles. No flowers. The last ten tiles are never drawn.',
    'One tile is turned over each hand, and the next tile in order is wild.',
    'You must chow, pung or make an exposed kong before you can win.',
    'An ordinary hand needs a pair of 2s, 5s or 8s, and can hold one wild tile at most.',
    'You can’t win with a Red Dragon [7z] in your hand. Lay it down as a kong.',
    'Start at 2,000 points and play eight hands by default. The winner deals next. On a draw the dealer stays.',
  ],
  sections: [
    { id: 'wild', title: 'Which tile is wild?', body: [
      'Look at the tile turned over in the wall. The next one up is wild: [4p] makes [5p] wild, and [9s] goes back to [1s]. Winds run East, South, West, North and back to East. White or Red Dragon makes Green wild, and Green makes White wild.',
      'A wild tile can be any tile you need inside your hand, or itself. You can’t use one in a call and nobody can claim one.',
    ] },
    { id: 'solo', title: 'Kongs of a single tile', body: [
      'Red Dragons and wild tiles are never thrown. On your turn, lay one down by itself as a kong and draw a replacement from the far end of the wall. A Red Dragon is worth one double and a wild tile two.',
      'A Red Dragon has no other use, so lay it down straight away. A wild tile is a choice: two doubles and a fresh draw now, or a tile that fits anywhere.',
    ] },
    { id: 'win', title: 'When can I win?', body: [
      'First, open your hand. A chow, a pung or an exposed kong will do. A concealed kong or a single-tile kong won’t.',
      'Then make four sets and a pair. For an ordinary win the pair must be [2m], [5m] or [8m] or the same numbers in another suit, and you may hold no more than one wild tile.',
      'A big win drops the limit on wild tiles. All Pungs, All One Suit, All 2-5-8 and All Honors may have any pair. All 2-5-8 and All Honors need no sets at all: once every tile fits, including your calls, you win.',
      'Passing up a winning discard means you can’t win on another until you next discard.',
    ] },
    { id: 'payments', title: 'Who pays what?', body: [
      'Everyone pays, whoever threw the tile. Work out each payment by itself, because it depends on both players.',
      'An ordinary win starts at 1 point. Double it if you drew the tile yourself, or for the player who discarded it. Double it again between the dealer and the winner. A big win starts at 10 points for each pattern. A self-draw or the discarder pays half as much again, and the dealer makes no difference.',
      'Then double it once for every double the winner has, and once for every double that loser has.',
      'For example, leaving the dealer aside, you win an ordinary hand on a discard with one call and no wild tile. Two doubles make it 4 points. A player with nothing on the table pays 4. One who laid down a Red Dragon pays 8. The discarder pays twice their share.',
      'With the usual limit, nobody pays more than 300. If all three reach it, each pays 400. A player whose added kong is robbed pays all three shares.',
    ] },
  ],
  scoring: [
    { title: 'Ordinary win', items: [
      { name: 'Ordinary Win', native: '屁胡', value: '1 point', description: 'Four sets and a pair of 2s, 5s or 8s, with no more than one wild tile.', example: '123m456m55s789s678p' },
    ] },
    { title: 'Big wins', intro: 'Ten points each, added together before any doubles.', items: [
      { name: 'All Pungs', native: '碰碰胡', value: '10 points', description: 'Four pungs or kongs and any pair.', example: '111m333m777p999s11s' },
      { name: 'All One Suit', native: '清一色', value: '10 points', description: 'Every tile in one suit, including your calls. Any pair.', example: '123456789m11m234m' },
      { name: 'All 2-5-8', native: '將一色', value: '10 points', description: 'Every tile a 2, a 5 or an 8. No sets needed, but your call has to fit.', example: '22558m2285s25p888s' },
      { name: 'All Honors', native: '風一色', value: '10 points', description: 'Every tile a wind or a dragon. No sets needed, but your call has to fit.', example: '11224466125z333z' },
      { name: 'Melded Hand', native: '全求人', value: '10 points', description: 'Call all four sets, then take a discard to finish a pair of 2s, 5s or 8s.' },
      { name: 'After a Kong', native: '槓上開花', value: '10 points', description: 'Win on any kong’s replacement tile, single-tile kongs included.' },
      { name: 'Robbing a Kong', native: '搶槓', value: '10 points', description: 'Win on the tile another player adds to an exposed pung.' },
      { name: 'Last Tile', native: '海底撈', value: '10 points', description: 'Win on the last tile that can be drawn.' },
    ] },
    { title: 'Doubles', intro: 'Losers pay for their own doubles too, apart from No Wild Help, which belongs to the winner.', items: [
      { name: 'Calls', native: '開口', value: '1 double each', description: 'Every chow and pung on the table.' },
      { name: 'Kongs', native: '槓', value: '2 doubles each', description: 'Every kong of four tiles, exposed or concealed.' },
      { name: 'Red Dragon Kongs', native: '紅中槓', value: '1 double each', description: 'Red Dragons laid down by themselves.' },
      { name: 'Wild Kongs', native: '賴子槓', value: '2 doubles each', description: 'Wild tiles laid down by themselves.' },
      { name: 'No Wild Help', native: '硬胡', value: '1 double', description: 'The winning hand has no wild tile standing in for another.' },
    ] },
  ],
  houseRules: [
    'This is the Red Dragon and wild kong game (紅中賴子槓). Wuhan tables vary in what each double is worth, and in the limit. You can set the limit to 100, 300 or 500.',
    'The last four situations in the big win list need a 2, 5 or 8 pair, unless another big win comes with them.',
    'One player wins on each discard: the first in turn order.',
    'Seven Pairs doesn’t count here. Nobody pays extra for having fed a big hand.',
  ],
};
