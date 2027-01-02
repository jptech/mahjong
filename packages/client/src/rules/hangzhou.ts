/** Guide to this table's Hangzhou rules. */
import type { VariantGuide } from './content.ts';

export const HANGZHOU: VariantGuide = {
  id: 'hangzhou', name: 'Hangzhou', native: '杭州麻將',
  summary: 'White Dragons are wild, and nobody can win on a discard. Any complete hand wins a point, so the skill is in making it worth more: hold a wild tile back until everything else is finished, and any tile you draw will win for double.',
  facts: [
    '136 tiles. No flowers and no dead wall.',
    'White Dragon [5z] stands in for any tile in your hand.',
    'Every win is self-drawn. You can chow, pung and kong as usual.',
    'Four sets and a pair, or Seven Pairs. No minimum score.',
    'The dealer pays and collects at least double.',
    'Start at 200 points and play eight hands by default. The winner deals next. On a draw the dealer stays.',
  ],
  sections: [
    { id: 'wild', title: 'The wild tile', body: [
      'A White Dragon in your hand can be any tile you need. With [45m5z] it is the [3m] or [6m] that finishes the run. With [99p5z] it is the third [9p]. It can also be itself.',
      'It works only inside your hand. You can’t use one to chow, pung or kong, and nobody can claim one you throw.',
      'After somebody throws a wild tile, nobody else can call any discard until that player has thrown again.',
    ] },
    { id: 'open', title: 'The any-tile wait', body: [
      'Finish four sets and keep one wild tile over. In [123m456m789p234s5z] the wild tile pairs with anything, so whatever you draw next wins. That is 爆頭 (baotou), worth a double.',
      'This is why a win is sometimes worth turning down. Holding [123m456m789p34s8p5z], suppose you draw [5s]. You could win now for 1 point, with the wild tile as the second [8p]. Throw [8p] instead and your next draw wins for 2, unless somebody gets there first.',
    ] },
    { id: 'float', title: 'Floating a wild tile', body: [
      'If you are on an any-tile wait and draw a second wild tile, you can throw one and still win on anything. That is 財飄 (caipiao). Each wild tile thrown this way, one turn after another, adds a double on top of the any-tile wait.',
      'It is a gamble: everyone else gets a turn first. They can’t call the discards in between, but they can still draw their own winning tile.',
    ] },
    { id: 'payments', title: 'Who pays?', body: [
      'A hand is worth 1 point, doubled for each double below. Each opponent pays that much.',
      'If the dealer wins, every payment is multiplied. If somebody else wins, only the dealer’s payment is. The multiplier is ×2 the first time a player deals, ×4 the second time running and ×8 from the third. With the Three-deal dealer preset it is always ×8.',
      'For example, an any-tile wait after one kong makes two doubles, or 4 points. A first-time dealer pays 8 and the other two pay 4 each, so the winner collects 16.',
      'Kongs pay nothing by themselves. A draw pays nothing.',
    ] },
  ],
  scoring: [
    { title: 'The hand', items: [
      { name: 'Plain Hand', native: '平胡', value: '1 point', description: 'Any complete hand with no doubles.', example: '123m456m789p11s345s' },
    ] },
    { title: 'Doubles', intro: 'Each one doubles the hand. They all add together.', items: [
      { name: 'Any-Tile Wait', native: '爆頭', value: '1 double', description: 'Before the winning draw, any tile at all would have finished the hand. You need a wild tile to get there.', example: '123m456m789p234s15z' },
      { name: 'Floated Wild', native: '財飄', value: '1 double each', description: 'Wild tiles you threw on your last turns in a row, when you then win on an any-tile wait.' },
      { name: 'After a Kong', native: '槓開', value: '1 double each', description: 'The winning tile is a kong’s replacement. Kongs made one after another in the same turn each add a double.' },
      { name: 'Seven Pairs', native: '七對', value: '1 double', description: 'Seven pairs, without any calls. A wild tile can pair any single tile.', example: '1133m5577p99s2233z' },
      { name: 'No Wild Tile', native: '清七對', value: '1 double', description: 'Seven Pairs without a White Dragon in the hand.', example: '1133m5577p99s2233z' },
      { name: 'Four of a Kind', native: '豪華', value: '1 double each', description: 'Four identical real tiles in Seven Pairs, counted as two pairs.', example: '1111m5577p99s2233z' },
    ] },
  ],
  houseRules: [
    'Hangzhou tables agree on the wild tile and the any-tile wait, and differ on nearly everything else. This is the form played here.',
    'The Strict preset follows the rule 有財必爆頭: if you hold a wild tile when you win, it has to be on an any-tile wait.',
    'Tables elsewhere may make a player who fed somebody three calls pay for the whole hand, or let an added kong be robbed. Neither happens here.',
    'A wild tile counts toward Seven Pairs but never toward Four of a Kind.',
  ],
};
