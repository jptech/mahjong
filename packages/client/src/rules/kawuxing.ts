/** Guide to this table's Xiangyang Kawuxing. docs/rulesets.md lists the sources and where they disagree. */
import type { VariantGuide } from './content.ts';

export const KAWUXING: VariantGuide = {
  id: 'kawuxing', name: 'Xiangyang Kawuxing', native: '襄阳卡五星',
  summary: 'A quick game for three from Hubei, played with two suits and the dragons. When your hand is ready you can reveal it. The others then know what to hold on to, but whatever you win is doubled. The name means “wedged five star”, after the favorite way to win: a 5 between a 4 and a 6.',
  facts: [
    'Three players and 84 tiles: Dots, Bamboo and the three dragons.',
    'Four sets and a pair, or Seven Pairs. Any complete hand wins.',
    'Pungs and kongs are allowed. Nobody can chow.',
    'A ready hand can be revealed with a discard. That doubles what it wins and loses.',
    'Patterns multiply. Each payment stops at 8 points.',
    'Start at 100 points and play eight hands by default. The winner deals next.',
  ],
  sections: [
    { id: 'seats', title: 'Three seats, two suits', body: [
      'Play with [123456789p], [123456789s] and [567z], four copies of each. There are no Characters, winds or flowers. After the deal and the dealer’s first draw, 44 tiles are left, and every one of them is drawn.',
      'With so few kinds of tile, hands are ready early. Make your runs from your own draws. You can pung a discard, or kong it if you hold the other three. You can also win on it.',
      'Two players can win on the same discard, and both are paid. If you let a winning tile go by, you cannot win on a discard until you have discarded again.',
    ] },
    { id: 'reveal', title: 'Revealing a ready hand (亮倒)', body: [
      'When a discard leaves you one tile from winning, press Reveal and then choose that discard. Your hand is laid face up for everyone, and the table shows which tiles you are waiting for. You can do this after a pung too, but only while at least 12 tiles are left in the wall.',
      'From then on every payment to you or from you is doubled, once, for wins and kongs alike. If both players in a payment have revealed, it still doubles only once.',
      'The hand is locked. Each tile you draw goes straight back unless it wins. You cannot pung. You can still kong, if it leaves the tiles you are waiting for unchanged.',
      'A player who has not revealed and throws a tile that completes a revealed hand pays for both opponents. If you have revealed yourself, you have no choice about your discards, so you pay only your own share.',
      'Nobody throws into a revealed hand if they can help it, so expect to draw the tile yourself. A wait on [147s] is worth showing. With only [7s] to hope for, a closed hand is more likely to be given the tile.',
    ] },
    { id: 'payments', title: 'Who pays', body: [
      'Start at 1 point and multiply by every pattern in the hand. The result, up to the limit, is what one player pays. On a self-draw both opponents pay it. On a discard only the player who threw the tile pays.',
      'For example, you reveal and wait for [5p] with [46p]. Five Star is worth ×4 and the revealed hand doubles it to 8 points. Draw the [5p] and each opponent pays 8. If a player with a closed hand throws it, they pay 8 for themselves and 8 more in the other player’s place.',
      'Robbing a kong means winning on the tile another player adds to a pung. They pay as if they had discarded it.',
    ] },
    { id: 'kongs', title: 'Kongs pay at once', body: [
      'A concealed kong collects 2 points from each opponent, and adding to a pung collects 1 from each. For a kong on a discard, the player who threw the tile pays 2. You keep this money even if somebody else wins or the hand is drawn.',
      'A second kong in the same turn pays double, a third four times as much. A kong that is robbed pays nothing.',
    ] },
    { id: 'draws', title: 'When nobody wins', body: [
      'If the wall runs out, the first player who revealed pays each opponent 1 point. Later reveals cost nothing. If nobody revealed, nobody pays.',
      'The dealer stays after a draw. After a win the winner deals next. If two players won on one tile, the player who threw it deals.',
    ] },
  ],
  scoring: [
    { title: 'Patterns', intro: 'Multiply everything that applies. ×4 and ×2 make ×8.', items: [
      { name: 'Basic Hand', native: '屁胡', value: '×1', description: 'A complete hand with no other pattern.', example: '123789p23467855s' },
      { name: 'Five Star', native: '卡五星', value: '×4', description: 'Win on a 5 that fills the gap between a 4 and a 6. An option lowers it to ×2.', example: '123456p22789s666z' },
      { name: 'All Pungs', native: '碰碰胡', value: '×2', description: 'All four sets are pungs or kongs.', example: '222888p33355s777z' },
      { name: 'One in Hand', native: '手抓一', value: '×4', description: 'You have called or declared all four sets and wait for the pair with a single tile. Replaces All Pungs.' },
      { name: 'Open Fourth', native: '明四归一', value: '×2', description: 'The winning tile is the fourth of a kind you have already punged, used here in a run.' },
      { name: 'Hidden Fourth', native: '暗四归一', value: '×4', description: 'The winning tile is the fourth of a kind and the other three are in your hand.', example: '222234789p22s555z' },
      { name: 'All One Suit', native: '清一色', value: '×4', description: 'Only Dots or only Bamboo, without dragons.', example: '11123456788899p' },
      { name: 'Little Three Dragons', native: '小三元', value: '×4', description: 'Two sets of dragons and a pair of the third.', example: '123p456s55566677z' },
      { name: 'Big Three Dragons', native: '大三元', value: '×8', description: 'Three sets of dragons.', example: '123p55s555666777z' },
    ] },
    { title: 'Seven Pairs', intro: 'Only one of these counts, and All One Suit adds nothing to it.', items: [
      { name: 'Seven Pairs', native: '七对', value: '×4', description: 'Seven pairs, without any calls.', example: '1122p3344s556677z' },
      { name: 'Luxury Seven Pairs', native: '龙七对', value: '×8', description: 'Seven Pairs in which two of the pairs are the same tile.', example: '1111p3344s556677z' },
      { name: 'Double Luxury Seven Pairs', native: '双龙七对', value: '×16', description: 'Seven Pairs with two fours of a kind. It pays at least 16, even where the limit is 8.', example: '1111p3333s556677z' },
    ] },
    { title: 'How you won', items: [
      { name: 'Revealed Hand', native: '亮倒', value: '×2', description: 'Win with your hand laid open.' },
      { name: 'Win on a Kong Draw', native: '杠上开花', value: '×2', description: 'Win on the replacement tile after your own kong.' },
      { name: 'Win on a Kong Discard', native: '杠上炮', value: '×2', description: 'Win on the tile another player discards straight after a kong.' },
      { name: 'Robbing a Kong', native: '抢杠胡', value: '×2', description: 'Win on the tile another player adds to a pung.' },
      { name: 'Last Tile', native: '海底捞', value: '×2', description: 'Draw the last tile of the wall and win with it.' },
    ] },
  ],
  houseRules: [
    'Published rules differ from town to town. This table follows descriptions of the Xiangyang game for the limit of 8 points, the patterns, the kongs and the price of throwing into a revealed hand. Some tables pay only ×2 for Five Star, which is an option.',
    'Our own choices: you reveal with at least 12 tiles left, the whole hand is shown, and the doubling covers kongs as well as wins but never counts twice. Some tables show only the tiles that matter, or double wins alone.',
    'Also our own: the payment after a drawn hand is a flat 1 point, and passing up a win blocks you only until your next discard.',
    'In the Two to win preset a discard wins only for a hand worth ×2 or more. Revealing is enough. A basic hand can still win by self-draw.',
    'Variations elsewhere: eight extra Characters, a bonus tile turned up after a win (买马), and stakes raised by each player before the deal (漂). None of these is used here.',
  ],
};
