/** The Garden card and its table rules, using the scorer's own examples. */
import { AMERICAN_CARD } from '@mahjong/engine';
import type { VariantGuide } from './content.ts';

const categories = [...new Set(AMERICAN_CARD.map((line) => line.category))];
export const AMERICAN: VariantGuide = {
  id: 'american',
  name: 'American Mahjong',
  native: '美式麻將',
  summary: 'Find a line on the Garden card that suits your rack. Pass unwanted tiles in the Charleston, build matching groups with jokers and call Mahjong when all 14 tiles fit your line.',
  facts: [
    'Four players and 152 tiles',
    'Eight interchangeable flowers and eight jokers',
    AMERICAN_CARD.length + ' lines on the original Garden card',
    'Three opening passes, then an optional second round',
    'Four hands by default, with a new dealer each hand',
  ],
  sections: [
    {
      id: 'card', title: 'Read the Garden card',
      body: [
        'Every tile counts. A winning hand uses exactly 14 tiles including any exposed groups. Follow the description of one line on the card below. Each picture shows one way to make that line.',
        'Open lines let you put groups face up as you go. Concealed lines must stay on the rack until the win. Either way you can take a discard for the last tile.',
        'For Three bridges, try [333m] [333p] [3333s] [11z] [12f]. Change the number or move the kong to a different suit. Keep both pairs, just as the line says.',
        'When a dragon must match a suit, Characters go with Red [7z], Dots with White [5z] and Bamboo with Green [6z].',
      ],
    },
    {
      id: 'pass', title: 'The Charleston',
      body: [
        'East starts with 14 tiles, everyone else with 13. East can win immediately with a complete deal. Otherwise everyone passes at the same time. Keep jokers on your rack.',
        'For the first round, pass three tiles right, then three across, then three left. Look at what you receive between passes and change plans if a better line appears.',
        'After the first round, everyone votes. A single vote to stop skips the second round. If everyone continues, pass left, across, then right.',
        'On the last pass of either round you can pass blind. Choose fewer than three from your rack and the rest go on from the incoming packet unseen. For instance, pass one of your own and forward two blind.',
        'Finish with a courtesy pass across. Each pair of opposite players offers zero to three tiles. Both pass the smaller number. A zero skips this pass for that pair.',
      ],
    },
    {
      id: 'play', title: 'Take a turn',
      body: [
        'East checks for Mahjong after the passes, then discards if play continues. Play moves to the right. On your turn draw a tile, check for a win and discard one tile.',
        'Keep flowers and seasons in your hand. All eight match one another, so [1f] and [3y] together make a pair.',
        'You may call a discard from anyone to expose a matching pung of three, kong of four, quint of five or sextet of six. The group must fit an open line with your earlier exposures. Show the exact size you need and discard without drawing. Exposed groups cannot grow.',
        'Only Mahjong lets you call for a single or pair, or take the last discard after the wall runs out. A win takes priority over an exposure. For equal claims the next player in turn order has priority.',
      ],
    },
    {
      id: 'jokers', title: 'Use and redeem jokers',
      body: [
        'Use [1j] for any tile in a matching group of three or more. A group on the rack can be all jokers. A numbered quint needs at least one joker and a numbered sextet needs at least two.',
        'Singles and pairs must be natural. Four different winds count as four singles. You can discard a joker, but nobody can claim it, even to win.',
        'After you draw or expose, you can swap a matching tile on your rack for a joker in any exposure, including your own. For [44p1j], give [4p] and take the joker. A flower can replace a joker in a flower group.',
        'You can make several swaps before discarding. You cannot take a discard just to redeem a joker. A win by redemption counts as a self-draw.',
      ],
    },
    {
      id: 'payments', title: 'Collect the score',
      body: [
        'Start with the value on the card. If you win without a joker anywhere in your hand, double the value, except in Singles and pairs. Only the highest paying matching line scores.',
        'For a 25-point line with a joker, the winning discard earns you 100 points in total. A self-draw earns 150. Without a joker those totals become 200 and 300.',
        'Everyone starts at 1,000 points. If the wall runs out without a winner, no one pays. East moves to the right after every hand. Highest total wins the match.',
      ],
      table: {
        head: ['How you win', 'Who pays'],
        rows: [
          ['On a discard', 'Discarder pays double. Each other opponent pays once.'],
          ['Self-draw or joker swap', 'All three opponents pay double.'],
        ],
      },
    },
  ],
  scoring: [
    ...categories.map((title) => ({
      title,
      items: AMERICAN_CARD.filter((line) => line.category === title).map((line) => ({
        name: line.name, example: line.example, value: line.value + ' pts · ' + (line.concealed ? 'Concealed' : 'Open'),
        description: line.description,
      })),
    })),
    {
      title: 'Bonus',
      items: [{
        name: 'Jokerless', value: 'Double',
        description: 'No joker in your rack or exposures at the win. Singles and pairs is exempt.',
      }],
    },
  ],
  houseRules: [
    'The Garden card is original to this game. It is independent of annual league cards. Only the lines shown here count.',
    'The table prevents invalid exposures and declarations. There are no manual challenges or penalties for a dead hand.',
    'Choose one, four, eight or sixteen hands. Straight to play skips the Charleston for a single practice hand.',
  ],
};
