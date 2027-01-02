/** Chinese Classical house rules and the names used on the four-hand settlement sheet. */
import type { VariantGuide } from './content.ts';

export const CLASSICAL: VariantGuide = {
  id: 'classical',
  name: 'Chinese Classical',
  native: '中國古典麻將',
  summary: 'You can still earn points when somebody else wins. Each opponent pays the winner first, then the other three compare their hands in pairs. Keep an eye on East, who pays and collects double.',
  facts: [
    '144 tiles with flowers and seasons by default',
    'Four sets and a pair, or Thirteen Orphans',
    'No minimum score, no Seven Pairs and no furiten',
    'Add points, then apply doubles up to a 1,000-point limit',
    '2,000 points each to start by default. Play continues below zero unless you choose otherwise.',
  ],
  sections: [
    {
      id: 'play', title: 'Taking turns',
      body: [
        'Each player starts with 13 tiles. East draws first. Set aside flowers and seasons immediately and draw replacements from the back of the wall. Keep a reserve of 14 tiles out of ordinary play.',
        'Chow the previous player’s discard, or pung, kong or win on any player’s discard. You may also win by drawing the tile yourself. When several players want to win, the first in turn order after the discarder wins.',
        'An added kong can be robbed for a win. Only Thirteen Orphans may rob a concealed kong. Once the live wall runs out, the final discard can only be claimed to win.',
        'East deals again after winning or after a draw. Nobody pays on a draw. Otherwise the deal passes to the right. Play all four winds by default, or choose one, two or eight wind rounds.',
      ],
    },
    {
      id: 'count', title: 'How to count a hand',
      body: [
        'When someone wins, all four hands are shown. Count the points in each hand. One double multiplies the total by two, two doubles by four, and so on. Cap each hand at the table limit before making payments.',
        'If the winning tiles fit more than one pattern of sets, the game shows a named limit hand first. Otherwise it shows the split earning the most points before the cap.',
        'A pung completed by a winning discard scores as exposed. A kong made by claiming the fourth tile also scores exposed points, but it keeps the original concealed pung for doubles. Adding a fourth tile to an exposed pung does not.',
        'In unfinished hands, count each pung, kong and value pair once. Four identical tiles kept in hand count as a pung. You can still score several different pairs.',
      ],
      table: {
        head: ['Set', 'Exposed', 'Concealed'],
        rows: [
          ['Chow', '0', '0'],
          ['Pung of 2–8', '2', '4'],
          ['Pung of 1s, 9s or honors', '4', '8'],
          ['Kong of 2–8', '8', '16'],
          ['Kong of 1s, 9s or honors', '16', '32'],
        ],
      },
    },
    {
      id: 'payments', title: 'Who pays whom',
      body: [
        'Each opponent pays the winner the full value of the winning hand. Each pair of non-winners then compares scores. The lower hand pays the higher hand the difference. Ties cost nothing. Double each payment that East makes or receives.',
        'Suppose South wins on a discard with [123m456p789s234s77m], completing [23s] with [4s]. Winning earns 10 points. All Chows doubles that to 20. East pays 40, West and North pay 20 each. South collects 80.',
        'Now suppose East has 12, West has 8 and North has 0. West pays East 8, twice the 4-point difference. North pays East 24 and West 8. The table shows the net changes below.',
      ],
      table: {
        head: ['Seat', 'Win payments', 'Differences', 'Net'],
        rows: [['East', '−40', '+32', '−8'], ['South', '+80', '0', '+80'], ['West', '−20', '0', '−20'], ['North', '−20', '−32', '−52']],
      },
    },
  ],
  scoring: [
    {
      title: 'Points for everyone',
      items: [
        { name: 'Pungs', native: '刻子', value: '2–8 each', description: 'Start at 2 for an exposed pung of 2–8. Double for terminals or honors and double for concealment.' },
        { name: 'Kongs', native: '槓子', value: '8–32 each', description: 'Four times the points of the corresponding pung. A declared concealed kong of [1111z] earns 32.' },
        { name: 'Value Pairs', native: '將眼', value: '2 or 4', description: 'Each dragon pair, seat wind pair or round wind pair earns 2. A pair that matches both winds earns 4.' },
        { name: 'Bonus Tiles', native: '花牌', value: '4 each', description: 'Each flower and season adds 4 points before doubles.' },
      ],
    },
    {
      title: 'Extra points for winning',
      items: [
        { name: 'Winning', native: '胡牌', value: '10 or 20', description: 'Start with 10 by default. The 20-point option gives more weight to winning early.' },
        { name: 'Self-Drawn', native: '自摸', value: '2', description: 'Draw your winning tile. A last draw earns a double instead.' },
        { name: 'Pair Finish', native: '單吊', value: '2', description: 'The winning tile completes your pair.' },
        { name: 'Terminal or Honor Finish', native: '么九單吊', value: '2', description: 'Finish a pair of 1s, 9s or honors. Add this to Pair Finish.' },
        { name: 'Single Wait', native: '獨聽', value: '2', description: 'Exactly one kind of tile completes the hand. For example [46p] needs [5p]. This can add to a pair finish.' },
      ],
    },
    {
      title: 'Doubles for everyone',
      items: [
        { name: 'Dragon Sets', native: '三元牌', value: '1 each', description: 'Count a double for each dragon pung or kong, unless you have one of the two dragon patterns below.' },
        { name: 'Little Three Dragons', native: '小三元', value: '3', description: 'Two dragon sets and a pair of the third replace the individual Dragon Sets doubles.', example: '123m789p55566677z' },
        { name: 'Big Three Dragons', native: '大三元', value: '5', description: 'Three dragon sets replace the individual Dragon Sets doubles. Win without a chow for Three Great Scholars.', example: '123m55p555666777z' },
        { name: 'Seat Wind', native: '門風', value: '1', description: 'A pung or kong of your seat wind. This can add to Round Wind.' },
        { name: 'Round Wind', native: '圈風', value: '1', description: 'A pung or kong of the current round wind.' },
        { name: 'Little Four Winds', native: '小四喜', value: '1', description: 'Three wind sets with a pair of the fourth. Also count Seat Wind and Round Wind as applicable.', example: '123s11122233344z' },
        { name: 'Big Four Winds', native: '大四喜', value: '4 or limit', description: 'Four wind sets earn the limit for the winner. For anyone else they earn four doubles in place of individual wind doubles.', example: '22p111222333444z' },
        { name: 'Three Concealed Pungs', native: '三暗刻', value: '1', description: 'At least three concealed pungs, including concealed kongs and kongs claimed directly from a discard.' },
        { name: 'Seat Flower and Season', native: '正花', value: '1', description: 'Hold both bonuses with your seat number. East is 1, South 2, West 3 and North 4.' },
        { name: 'All Flowers', native: '一台花', value: '1', description: 'Collect [1234f]. All eight bonus tiles together earn three doubles.' },
        { name: 'All Seasons', native: '一台季', value: '1', description: 'Collect [1234y].' },
      ],
    },
    {
      title: 'Extra doubles for winning',
      items: [
        { name: 'Concealed Self-Draw', native: '門清自摸', value: '1', description: 'Draw your winning tile with no called sets except kongs made directly on a discard.' },
        { name: 'All Chows', native: '平胡', value: '1', description: 'Four chows and a pair worth no points.', example: '123m456p234789s77m' },
        { name: 'All Pungs', native: '碰碰胡', value: '1', description: 'No chows. Kongs also count.', example: '222m555p888s11777z' },
        { name: 'Terminals and Honors', native: '混老頭', value: '1', description: 'Only 1s, 9s and honors. Also count All Pungs.', example: '111m999p111s11555z' },
        { name: 'Mixed One Suit', native: '混一色', value: '1', description: 'One suit with honors.', example: '123456789m33355z' },
        { name: 'All One Suit', native: '清一色', value: '3', description: 'One suit without honors. A concealed self-draw earns the limit.', example: '12334455678999p' },
        { name: 'Last Draw', native: '海底撈月', value: '1', description: 'Win on a draw that empties the live wall, including a replacement.' },
        { name: 'Last Discard', native: '河底撈魚', value: '1', description: 'Win on the final discard after the wall runs out.' },
        { name: 'Kong Replacement', native: '槓上開花', value: '1', description: 'Win on the replacement for a kong. Flower and season replacements do not earn this double.' },
        { name: 'Robbing a Kong', native: '搶槓', value: '1', description: 'Win on a tile added to an exposed pung.' },
      ],
    },
    {
      title: 'Limit hands',
      intro: 'The winner receives the full limit with no other points added. Big Four Winds also qualifies.',
      items: [
        { name: 'Thirteen Orphans', native: '十三么', value: 'Limit', description: 'All thirteen terminals and honors plus a duplicate. This hand can rob a concealed kong.', example: '19m19p19s12345677z' },
        { name: 'All Honors', native: '字一色', value: 'Limit', description: 'Only winds and dragons.', example: '11122255566677z' },
        { name: 'All Terminals', native: '清老頭', value: 'Limit', description: 'Only 1s and 9s.', example: '111999m11199p999s' },
        { name: 'All Green', native: '綠一色', value: 'Limit', description: 'Use only [23468s] and [6z].', example: '223344666888s66z' },
        { name: 'Four Kongs', native: '十八羅漢', value: 'Limit', description: 'Four declared kongs and a pair.' },
        { name: 'Three Great Scholars', native: '大三元碰碰胡', value: 'Limit', description: 'Pungs or kongs of all three dragons and a fourth pung or kong.', example: '222m55p555666777z' },
        { name: 'Hidden Treasure', native: '四暗刻', value: 'Limit', description: 'Four concealed pungs or qualifying kongs, won by self-draw.', example: '111m333p555777s22z' },
        { name: 'Concealed One Suit', native: '門清清一色', value: 'Limit', description: 'Combine All One Suit with Concealed Self-Draw.', example: '12334455678999p' },
        { name: 'Nine Gates', native: '九蓮寶燈', value: 'Limit', description: 'A concealed [1112345678999m] and one more tile in that suit. Any suit works.', example: '11123455678999m' },
        { name: 'Heavenly Hand', native: '天胡', value: 'Limit', description: 'East starts with a winning hand before any kong.' },
        { name: 'Earthly Hand', native: '地胡', value: 'Limit', description: 'Win on East’s very first discard before any kong.' },
        { name: 'Moon from the Sea', native: '海底撈月', value: 'Limit', description: 'Win on [1p] as the last draw or discard.' },
        { name: 'Plum Blossom on the Roof', native: '梅花落頂', value: 'Limit', description: 'Win on [5p] drawn as a kong replacement.' },
        { name: 'Robbing the Bamboo Pole', native: '搶槓', value: 'Limit', description: 'Rob an added kong of [2s] to win.' },
      ],
    },
  ],
  houseRules: [
    'This house table uses a 14-tile reserve. All replacements come from the back.',
    'Single Wait depends on the shape alone. Other players’ visible tiles do not change it.',
    'No rounding, first-turn ready declaration, dealer streak bonus or extra limit for successive kongs.',
    'Lower limit caps every hand at 500 points. No flowers uses 136 tiles and awards 20 points for winning.',
  ],
};
