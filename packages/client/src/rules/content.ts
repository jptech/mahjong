/**
 * In-game rules guide.
 *
 * Every rule here describes what the engine actually does (packages/engine/src/variants/*.ts and
 * core/game.ts), including option defaults. Where real-world tables commonly differ, a short
 * "Variations elsewhere" note says so. If you change an engine rule or an option default, update
 * the matching text here.
 *
 * Tile notation inside square brackets (e.g. [123m], [555z], [0p], [1234f]) is rendered as small
 * tile images. `example` fields hold bare notation (no brackets) for a representative hand.
 */
import { getVariant, type VariantId } from '@mahjong/engine';
import { matchFacts } from '../state/match.ts';
import { TAIWAN } from './taiwan.ts';
import { AMERICAN } from './american.ts';
import { MCR } from './mcr.ts';
import { sanmaGuide } from './sanma.ts';
import { KAWUXING } from './kawuxing.ts';
import { CLASSICAL } from './classical.ts';
import { GUANGDONG } from './guangdong.ts';
import { HANGZHOU } from './hangzhou.ts';
import { WUHAN } from './wuhan.ts';
import { ZUNGJUNG } from './zungjung.ts';

export interface RuleTable {
  caption?: string;
  head: string[];
  rows: string[][];
}

export interface RuleSection {
  id: string;
  title: string;
  body: string[];
  table?: RuleTable;
}

export interface ScoringItem {
  name: string;
  native?: string;
  value: string;
  description: string;
  example?: string;
}

export interface ScoringGroup {
  title: string;
  intro?: string;
  items: ScoringItem[];
}

export interface VariantGuide {
  id: VariantId;
  name: string;
  native: string;
  /** One paragraph: what makes this style distinctive and who it suits. */
  summary: string;
  /** Quick facts shown as a compact list, e.g. ['136 tiles, no flowers', 'Need at least one yaku to win']. 4–7 items. */
  facts: string[];
  sections: RuleSection[];
  scoring: ScoringGroup[];
  /** Where this implementation makes a choice among regional variations. */
  houseRules: string[];
}

// ───────────────────────────── Basics ─────────────────────────────

export const BASICS: RuleSection[] = [
  {
    id: 'tiles',
    title: 'The tiles',
    body: [
      'Each suit runs from 1 to 9. In tile notation, m stands for characters, p for dots and s for bamboo. Honors have no numbers. There are four copies of each suited tile and honor.',
      'The winds are East, South, West and North. The dragons are White, Green and Red, in that order.',
      'The 1s and 9s are terminals and the 2s to 8s are simples. Terminals and honors together matter for many scoring patterns.',
      'Hong Kong, Shanghai, Taiwanese and Chinese Classical games usually add eight bonus tiles, the flowers [1234f] and the seasons [1234y]. Riichi marks one five of each suit red by default ([0m], [0p], [0s]). Each red five is an ordinary five with a scoring bonus.',
    ],
    table: {
      caption: 'Tiles used by each style',
      head: ['Style', 'Tiles', 'What is in the set'],
      rows: [
        ['Three-player Riichi', '108', 'No 2–8 Characters. Set North aside for a bonus or keep it.'],
        ['Xiangyang Kawuxing', '84', 'Dots, Bamboo and the three dragons'],
        ['American', '152', 'Eight interchangeable flowers and seasons plus eight jokers [1j]. Match a line on the Garden card.'],
        ['Competition Rules', '144', 'All suits, honors, flowers and seasons. Flowers do not count toward the eight fan minimum.'],
        ['Riichi', '136', 'Suits and honors, with red fives by default'],
        ['Hong Kong Old Style and Chinese Classical', '144 or 136', 'Suits and honors. Flowers and seasons are on by default.'],
        ['Sichuan and Guangdong', '108', 'Suits only'],
        ['Shanghai and Taiwanese', '144', 'Suits, honors, flowers and seasons'],
        ['Zung Jung', '136', 'Suits and honors'],
      ],
    },
  },
  {
    id: 'sets',
    title: 'Sets and pairs',
    body: [
      'A chow (順子, chi in Riichi) is three tiles in a row in one suit, like [345p]. Runs never wrap around, so [891m] is not a chow, and honors cannot form chows.',
      'A pung (刻子, pon in Riichi) is three identical tiles, like [777s] or [555z]. A kong (槓子, kan in Riichi) is four identical tiles, like [4444m]. A kong counts as one set, and you draw a replacement tile to make up for the extra tile.',
      'A pair, like [99p], is two identical tiles. Every standard winning hand needs exactly one.',
      'Sets you build from tiles you drew yourself are concealed. Sets you complete with another player’s discard are exposed (open) and laid face up.',
    ],
  },
  {
    id: 'complete-hand',
    title: 'A complete hand',
    body: [
      'Most winning hands have four sets and a pair, such as [234m567p22789s555z]. Taiwanese hands need five sets and a pair. Count an extra tile for each kong in a hand of sets.',
      'American Mahjong uses an exact 14-tile card line, including any exposed groups. Competition Rules also allow special hands with three suits of spaced numbers, called knitted hands.',
      'Some styles also accept two special shapes. Seven Pairs is seven different pairs, like [1199m3344p5566s77z]. Thirteen Orphans is one of every terminal and honor plus a second copy of any one of them, like [19m19p19s12345677z].',
      'The tiles that would complete your hand are your waits. A complete shape may still need a scoring pattern, a minimum score or a self-draw to win. Check the ready card at the table.',
    ],
    table: {
      caption: 'Winning shapes by style',
      head: ['Style', 'Sets plus one pair', 'Seven Pairs', 'Thirteen Orphans'],
      rows: [
        ['American', 'Follow the Garden card', 'Only card lines', 'No'],
        ['Competition Rules', '4', 'Yes, quads count twice', 'Yes'],
        ['Riichi and Three-player Riichi', '4', 'Yes', 'Yes'],
        ['Xiangyang Kawuxing', '4', 'Yes, quads count twice', 'No'],
        ['Hong Kong', '4', 'Off by default', 'Yes'],
        ['Sichuan', '4', 'Yes, quads count twice', 'No'],
        ['Shanghai', '4', 'On by default', 'On by default'],
        ['Taiwanese', '5', 'No', 'No'],
        ['Guangdong', '4', 'On by default, quads count twice', 'No'],
        ['Zung Jung', '4', 'Yes, quads count twice', 'Yes'],
        ['Chinese Classical', '4', 'No', 'Yes'],
      ],
    },
  },
  {
    id: 'turns',
    title: 'Taking turns',
    body: [
      'Everyone receives 13 tiles, or 16 in Taiwanese play. The dealer (East) draws first. Play then moves counter-clockwise, with the player on your right going after you.',
      'On your turn you draw a tile from the wall. If your hand is now complete you may declare a win (a self-draw). You may also declare a kong. Then you discard one tile face up.',
      'When a style gives replacement tiles for kongs or flowers, they come from the back of the wall. American flowers stay in your hand. If the wall runs out with no winner, the hand ends in an exhaustive draw.',
    ],
  },
  {
    id: 'calling',
    title: 'Calling discards',
    body: [
      'A chow can take a discard only from the player on your left. Sichuan, Guangdong, American, Three-player Riichi and Xiangyang Kawuxing allow no chow calls. Pungs and kongs can take discards from any seat. Every style except Guangdong allows winning on an ordinary discard.',
      'In a hand of sets, discard after calling a chow or pung. You cannot declare a win or a kong on that same turn. Play continues to your right, skipping anyone in between.',
      'In American play, discard after making an exposure, even a kong. You may exchange jokers first. In the other styles you draw a replacement after an exposed kong, then discard. On your own turn you can also declare a concealed kong from four tiles in your hand, or add the fourth tile from your hand to one of your exposed pungs (an added kong).',
      'Taking the tile added to a pung to win is called robbing the kong. Guangdong lets you switch this off. Nobody may call the very last discard of a hand except to win on it.',
    ],
  },
  {
    id: 'priority',
    title: 'Who gets a discard',
    body: [
      'If several players want the same discard, a win beats a pung or kong, and a pung or kong beats a chow.',
      'What happens when more than one player can win on the same discard depends on the style.',
    ],
    table: {
      head: ['Style', 'Several players win on one discard'],
      rows: [
        ['Riichi', 'Up to two may win (double ron). Three winners abort the hand. Option: head bump.'],
        ['Hong Kong Old Style', 'Head bump: only the first player in turn order after the discarder wins.'],
        ['Sichuan', 'All of them win, and the discarder pays each one.'],
        ['Three-player Riichi', 'Both opponents may win by default. Head bump limits it to the first.'],
        ['Xiangyang Kawuxing', 'Both opponents may win, and the discarder pays each one.'],
        ['American, Competition Rules, Shanghai, Taiwanese, Zung Jung and Chinese Classical', 'First winner in turn order after the discarder.'],
        ['Guangdong', 'First in turn order when robbing a kong. No ordinary discard wins.'],
      ],
    },
  },
  {
    id: 'glossary',
    title: 'Useful terms',
    body: ['These words come up throughout the guide. Riichi has Japanese terms for most of them, and the Chinese styles their own.'],
    table: {
      head: ['Term', 'Meaning'],
      rows: [
        ['Dealer', 'The East seat for this hand. The dealer draws first, and seat winds are counted from the dealer.'],
        ['Seat wind', 'Your own wind this hand: East for the dealer, then South, West and North in turn order. In three-player play, stop at West.'],
        ['Prevailing wind', 'The wind of the current round. Games start in the East round. Riichi calls it the prevalent or round wind.'],
        ['Concealed (closed)', 'You have not claimed any discard to make a set. Concealed kongs keep a hand concealed.'],
        ['Exposed (open)', 'You have called at least one chow, pung or exposed kong.'],
        ['Ready (tenpai)', 'One tile away from a complete hand.'],
        ['Wait', 'A tile that would complete your hand.'],
        ['Self-draw (tsumo, 自摸)', 'Winning on a tile you drew yourself.'],
        ['Win on a discard (ron, 栄和 / 点炮)', 'Winning on a tile another player discarded.'],
        ['Head bump (截和)', 'When several players could win on one discard, only the first in turn order after the discarder wins.'],
        ['Exhaustive draw (流局)', 'The wall runs out before anyone wins.'],
        ['Limit', 'The highest score a single hand can earn in that style.'],
      ],
    },
  },
  {
    id: 'styles',
    title: 'Choose a style',
    body: [
      'New to mahjong? Try the basics lessons, then the Casual preset in Hong Kong Old Style. Any complete hand can win there. For other tables, compare the default rules below.',
    ],
    table: {
      head: ['Style', 'What to aim for', 'How it scores'],
      rows: [
        ['Riichi', 'At least one yaku. Watch for furiten.', 'Han and fu'],
        ['Hong Kong', 'At least 3 faan', 'Faan and a payout table'],
        ['Sichuan', 'Clear the missing suit. Play continues after a win.', 'Fan and kong payments'],
        ['Shanghai', 'A flush, All Pungs, Seven Pairs or a limit hand', 'Flowers and fan, capped by the fence'],
        ['Taiwanese', 'Five sets and a pair', 'Base plus tai'],
        ['Guangdong', 'A self-draw or a robbed kong', 'Units and kong payments'],
        ['Zung Jung', 'Combine matching patterns', 'Add points, then collect three shares'],
        ['Three-player Riichi', 'Get a yaku and consider extracting North', 'Han and fu, two opponents pay on self-draw'],
        ['American', 'Follow one of the Garden card lines', 'Card value with doubles for qualifying jokerless wins and self-draws'],
        ['Competition Rules', 'Reach eight fan before flowers', 'Eight points from each opponent, plus the value of the hand from the discarder or everyone on a self-draw'],
        ['Chinese Classical', 'Build valuable sets even if someone else wins', 'Points and doubles for all four hands'],
      ],
    },
  },
];

// ───────────────────────────── Riichi ─────────────────────────────

const RIICHI: VariantGuide = {
  id: 'riichi',
  name: 'Riichi',
  native: '立直麻雀',
  summary:
    'In Japanese mahjong every win needs a yaku (scoring pattern). Keep your hand closed and you can declare riichi once you are ready. That gives you a yaku, but it locks your hand. Before declaring, check your own discards and consider how safe your next discard might be.',
  facts: [
    '136 tiles, no flowers; one red five per suit by default',
    'You need at least one yaku. Dora add points once you have one.',
    'Scoring in han and fu, with limits from mangan to yakuman',
    'Furiten blocks wins on discards but allows self-draws',
    '14-tile dead wall; up to four kans per hand',
    'East and South rounds by default, 25,000 points each. Other matches are listed under Match formats.',
    'Up to two players can win on one discard',
  ],
  sections: [
    {
      id: 'hand-flow',
      title: 'How a hand goes',
      body: [
        'Each player is dealt 13 tiles and the dealer draws first. The last 14 tiles of the wall form the dead wall: they are never drawn as normal draws, but supply replacement tiles after a kan and hold the dora indicators.',
        'Play continues until someone wins or the live wall runs out. The first win ends the hand, although two players may win on the same discard (double ron).',
        'Everyone starts with 25,000 points by default. Every payment, including riichi deposits, moves points between players.',
      ],
    },
    {
      id: 'presets',
      title: 'Choosing a table',
      body: [
        'Standard plays with red fives and open All Simples. Classic removes red fives and double yakuman and rounds borderline hands up to mangan.',
        'Tournament uses our house competition rules and brings its own match format. Play out East and South, even if a player goes below zero. Start and return on 30,000 with +15 / +5 / −5 / −15 uma. The first winning claim in turn order takes the discard.',
        'Tournament rounds up to mangan, counts Blessing of Man as a mangan and awards 2 fu for a double-wind pair. It turns off red fives, double yakuman, nagashi mangan, abortive draws, the early finish for a leading dealer and sudden death.',
      ],
    },
    {
      id: 'yaku',
      title: 'Yaku (役): you need one to win',
      body: [
        'A complete hand is not enough to win: it must also contain at least one yaku, a scoring pattern from the lists below. Dora add han but are not yaku, so a hand with only dora cannot win.',
        'Many yaku need a closed hand, meaning you have not called any discard; concealed kans are fine. Others are worth one han less once your hand is open.',
        'If a hand can be read in more than one way, it is scored the way that pays most. The app only offers you a win when your hand has a yaku, so you can never make a false win.',
      ],
    },
    {
      id: 'calls',
      title: 'Calling in Riichi',
      body: [
        'You may call chi (a chow) only from the player on your left, and pon (a pung) or kan (an exposed kong) from anyone. Any of these calls opens your hand.',
        'Swap-calling (喰い替え) is not allowed. After a pon you may not discard the same tile that turn. After a chi you may not discard the called tile, or the tile that would extend the new run at its other end: after calling [4m] with [56m], you may not discard [4m] or [7m].',
        'Each kan draws a replacement tile from the dead wall and reveals a new dora indicator. A hand allows four kans in total.',
      ],
    },
    {
      id: 'riichi',
      title: 'Declaring riichi (立直)',
      body: [
        'When your closed hand is ready (tenpai), you may declare riichi as you discard. You need at least 1,000 points, at least four tiles left to draw in the live wall, and the discard must leave you ready.',
        'Your declaring discard is turned sideways. If nobody wins on it, you put a 1,000-point deposit (a riichi stick) on the table. If someone wins on that very tile, you do not pay the deposit. If it is called for a chi, pon or kan instead, your riichi stands and the deposit is paid: the call only ends your chance of Ippatsu.',
        'After riichi your hand is locked. You must discard each tile you draw unless you win with it, and you cannot call chi, pon or kan on discards. You may still make a concealed kan with the tile you just drew, but only if it changes neither your waits nor how your hand is read.',
        'Riichi is worth 1 han and opens two bonuses: Ippatsu, for winning before your next discard with no call in between, and ura dora. Declaring on your very first discard, before any call, is Double Riichi (2 han).',
      ],
    },
    {
      id: 'furiten',
      title: 'Furiten (振聴)',
      body: [
        'Furiten stops you winning on a discard. You can always still win by self-draw. There are three kinds, and the app tracks all of them for you.',
        'If [34s] waits on [2s] and [5s], an earlier [2s] in your own discards blocks a win on either discard. Drawing either tile yourself still works if you have a yaku.',
        'Temporary furiten applies even if your hand would have had no yaku. What matters is that a tile you were waiting on went by.',
      ],
      table: {
        head: ['Kind', 'When it applies', 'How long it lasts'],
        rows: [
          ['Discard furiten', 'Any tile you are waiting on is in your own discards, even one another player called.', 'Until your waits change so that none of them is in your discards'],
          ['Temporary furiten', 'You let a discard that completes your hand go by, or pass a chance to rob a kan.', 'Until your next draw or call'],
          ['Riichi furiten', 'You let a winning tile go by after declaring riichi.', 'For the rest of the hand'],
        ],
      },
    },
    {
      id: 'dora',
      title: 'Dora (ドラ), ura dora and red fives',
      body: [
        'A dora indicator is turned face up in the dead wall. It points to the next tile in sequence, and every copy of that tile in your hand is worth 1 han. Numbers wrap from 9 to 1, winds run East, South, West, North and back to East, and dragons run White, Green, Red and back to White.',
        'Each kan adds another indicator, up to four more. A concealed kan reveals it at once; an exposed or added kan reveals it after the kan-maker’s next discard. If they win on the replacement tile instead, it is revealed then and counts for that win.',
        'If you win with riichi, you also count ura dora: the tile beneath each indicator works as an extra indicator. By default each suit has one red five ([0m], [0p], [0s]), worth 1 han each.',
        'Dora of every kind only add value to a hand that already has a yaku.',
      ],
      table: {
        caption: 'Indicator and the dora it shows',
        head: ['Indicator', 'Dora'],
        rows: [
          ['[3p]', '[4p]'],
          ['[9m]', '[1m]'],
          ['[4z] North', '[1z] East'],
          ['[7z] Red', '[5z] White'],
        ],
      },
    },
    {
      id: 'fu',
      title: 'Fu (符) basics',
      body: [
        'Fu measure the finer details of a hand. Every hand starts at 20 fu, adds the items below, and is rounded up to the next 10. Fu only matter below 5 han; from 5 han a hand is a limit hand.',
        'A few hands ignore the table. Seven Pairs is always 25 fu, and Pinfu won by self-draw is always 20 fu. An open hand that would add up to only 20 fu counts as 30.',
        'A pung completed with another player’s discard counts as exposed.',
      ],
      table: {
        caption: 'Common fu',
        head: ['Item', 'Fu'],
        rows: [
          ['Base, every hand', '20'],
          ['Closed hand won on a discard', '+10'],
          ['Self-draw (except Pinfu)', '+2'],
          ['Pung of 2–8: exposed / concealed', '+2 / +4'],
          ['Pung of terminals or honors: exposed / concealed', '+4 / +8'],
          ['Kan of 2–8: exposed / concealed', '+8 / +16'],
          ['Kan of terminals or honors: exposed / concealed', '+16 / +32'],
          ['Pair of dragons, your seat wind or the prevalent wind', '+2'],
          ['Pair of a wind that is both your seat and the prevalent wind', '+4 (option: +2)'],
          ['Closed wait ([46s] for [5s]), edge wait ([12p] for [3p]) or pair wait', '+2'],
        ],
      },
    },
    {
      id: 'points',
      title: 'From han and fu to points',
      body: [
        'Below mangan, a hand’s base points are fu × 2^(han + 2). A non-dealer who wins on a discard collects 4 × base from the discarder; the dealer collects 6 × base. Every payment is rounded up to the next 100.',
        'A self-draw shares the cost. When a non-dealer wins, the dealer pays 2 × base and the other two pay 1 × base each. When the dealer wins, everyone pays 2 × base.',
        'Example: a non-dealer self-draws with Riichi, Pinfu, Fully Concealed Self-Draw and one dora. That is 4 han 20 fu, base 1,280, so the dealer pays 2,600 and the other two 1,300 each: 5,200 in all.',
        'By default 4 han 30 fu and 3 han 60 fu pay 7,700 (11,600 for the dealer). The round-up mangan option pays them as mangan instead.',
      ],
      table: {
        caption: 'Common hands won on a discard',
        head: ['Hand', 'Non-dealer', 'Dealer'],
        rows: [
          ['1 han 30 fu', '1,000', '1,500'],
          ['1 han 40 fu', '1,300', '2,000'],
          ['2 han 25 fu (Seven Pairs)', '1,600', '2,400'],
          ['2 han 30 fu', '2,000', '2,900'],
          ['2 han 40 fu', '2,600', '3,900'],
          ['3 han 30 fu', '3,900', '5,800'],
          ['3 han 40 fu', '5,200', '7,700'],
          ['4 han 30 fu', '7,700', '11,600'],
        ],
      },
    },
    {
      id: 'limits',
      title: 'Limit hands',
      body: [
        'From 5 han, or once base points would reach 2,000 (4 han with 40 fu or more, 3 han with 70 fu or more), fu no longer count and the hand pays a fixed limit.',
        'With counted yakuman on (the default), 13 han or more from ordinary yaku and dora pays as a yakuman. Yakuman hands add up: two different yakuman in one hand pay double, and a few count double on their own (see the yakuman list).',
      ],
      table: {
        caption: 'Self-draw columns show what each non-dealer / the dealer pays',
        head: ['Limit', 'Han', 'Non-dealer ron', 'Non-dealer self-draw', 'Dealer ron', 'Dealer self-draw'],
        rows: [
          ['Mangan (満貫)', '5', '8,000', '2,000 / 4,000', '12,000', '4,000 each'],
          ['Haneman (跳満)', '6–7', '12,000', '3,000 / 6,000', '18,000', '6,000 each'],
          ['Baiman (倍満)', '8–10', '16,000', '4,000 / 8,000', '24,000', '8,000 each'],
          ['Sanbaiman (三倍満)', '11–12', '24,000', '6,000 / 12,000', '36,000', '12,000 each'],
          ['Yakuman (役満)', '13+, or a yakuman hand', '32,000', '8,000 / 16,000', '48,000', '16,000 each'],
          ['Double yakuman', '—', '64,000', '16,000 / 32,000', '96,000', '32,000 each'],
        ],
      },
    },
    {
      id: 'liability',
      title: 'Liability (pao 包)',
      body: [
        'If a player has already called two dragon sets and your discard lets them call the third (Big Three Dragons), you become liable for that yakuman. The same applies to feeding the fourth called wind set (Big Four Winds). A concealed kan counts as one of those sets, so an earlier one does not cancel liability; nobody is liable only when the set that completes the yakuman is itself a concealed kan or stays hidden in the hand.',
        'If they then win by self-draw, you pay that yakuman on your own. If they win on another player’s discard, you and the discarder split it. Any other yakuman in the same hand is paid normally.',
      ],
    },
    {
      id: 'exhaustive-draw',
      title: 'Exhaustive draw (流局)',
      body: [
        'If the live wall runs out with no winner, every hand is checked. Any ready shape counts as ready, even with no yaku, but a hand waiting only on a tile you already hold all four of does not.',
        'Players who are not ready (noten, 不聴) pay 3,000 points in total to those who are, as shown below. Ready hands are shown to the table.',
        'Nagashi mangan (流し満貫, on by default): if every one of your discards is a terminal or honor and nobody called any of them, you are paid a mangan as if by self-draw. When anyone scores nagashi mangan, there are no noten payments that hand.',
      ],
      table: {
        head: ['Ready players', 'Each not-ready player pays', 'Each ready player receives'],
        rows: [
          ['1', '1,000', '3,000'],
          ['2', '1,500', '1,500'],
          ['3', '3,000', '1,000'],
          ['0 or 4', 'Nothing', 'Nothing'],
        ],
      },
    },
    {
      id: 'abortive-draws',
      title: 'Abortive draws (途中流局)',
      body: [
        'With abortive draws on (the default), a hand can also end early with no payments. The dealer keeps the deal, a honba is added, and any riichi deposits stay on the table.',
      ],
      table: {
        head: ['Draw', 'When'],
        rows: [
          ['Nine terminals (九種九牌)', 'On your first turn, before any call, you hold nine or more different terminals and honors. You may choose to end the hand.'],
          ['Four winds (四風連打)', 'The first four discards are all the same wind, with no calls.'],
          ['Four riichi (四家立直)', 'All four players have declared riichi.'],
          ['Four kans (四槓散了)', 'More than one player has made the four kans. You may still win on the replacement tile or the next discard. Otherwise the hand ends.'],
          ['Triple ron (三家和)', 'Three players win on the same discard. This has its own option (on by default) and applies only while double ron is allowed.'],
        ],
      },
    },
    {
      id: 'sticks',
      title: 'Honba and riichi sticks',
      body: [
        'The honba counter (本場) goes up by one after every draw and whenever the dealer wins, and goes back to zero when a non-dealer wins. Each honba adds 300 to a win on a discard, paid by the discarder, or 100 from each player on a self-draw. On a double ron, both winners collect it.',
        'Riichi deposits (供託) stay on the table until someone wins, and the winner collects all of them. On a double ron they go to the winner who comes first in turn order after the discarder. Deposits still on the table when the game ends go to the player in first place.',
      ],
    },
    {
      id: 'dealer',
      title: 'Dealer rotation (連荘)',
      body: [
        'The dealer keeps the deal after winning (including as one of two winners on a double ron), after being ready at an exhaustive draw, and after any abortive draw. Otherwise the deal passes to the right.',
        'Once all four players have dealt and lost the deal, the prevalent wind moves on: East round, then South round, then West and North in a longer match.',
      ],
    },
    {
      id: 'game-end',
      title: 'End of the game',
      body: [
        'A game is the East and South rounds (hanchan, 半荘) by default, only the East round (tonpuusen, 東風戦), or four or eight wind rounds. It ends after a hand that leaves anyone’s points below zero (going broke, or bust, on by default). Exactly zero plays on.',
        'In the very last hand (all-last), if the dealer keeps the deal by winning or by being ready at an exhaustive draw while alone in first place with at least 30,000 points, the game ends there instead of continuing (agari-yame, on by default). After an abortive draw the hand is simply replayed.',
        'If nobody has reached 30,000 when the last hand ends, play goes on into the next wind (sudden-death extension, on by default). It stops after the first hand that leaves anyone on 30,000 or more, or at the end of that wind. Sudden death never goes past North, so matches of four rounds or more have none.',
        'Final scores: leftover deposits go to first place. Each player scores (points − 30,000) ÷ 1,000 plus the uma for their place, and first place also takes the oka of 4 × (30,000 − 25,000) ÷ 1,000 = 20. Ties are broken by seat order starting from the first dealer.',
        'With 50,000 or 100,000 points to start, the target is the starting stack instead of 30,000, and there is no oka.',
        'Example with the defaults: 42,300 / 28,000 / 20,700 / 9,000 points finish as +52.3 / +8.0 / −19.3 / −41.0.',
      ],
      table: {
        caption: 'Uma options (the default is +20 / +10)',
        head: ['Option', '1st', '2nd', '3rd', '4th'],
        rows: [
          ['None', '0', '0', '0', '0'],
          ['+10 / +5', '+10', '+5', '−5', '−10'],
          ['+15 / +5', '+15', '+5', '−5', '−15'],
          ['+20 / +10', '+20', '+10', '−10', '−20'],
          ['+30 / +10', '+30', '+10', '−10', '−30'],
        ],
      },
    },
  ],
  scoring: [
    {
      title: '1 han',
      items: [
        { name: 'Riichi', native: '立直', value: '1 han (closed only)', description: 'Declare riichi on a closed ready hand.' },
        { name: 'Ippatsu', native: '一発', value: '1 han (riichi only)', description: 'After declaring riichi, win before your next discard with no call or completed kan in between. Robbing a kan preserves Ippatsu.' },
        { name: 'Fully Concealed Self-Draw', native: '門前清自摸和', value: '1 han (closed only)', description: 'Win by self-draw with a closed hand.' },
        {
          name: 'Pinfu',
          native: '平和',
          value: '1 han (closed only)',
          description: 'Four chows and a pair that is not a dragon, your seat wind or the prevalent wind, won on a two-sided wait such as [34m] waiting on [2m] or [5m].',
          example: '23499m567p234789s',
        },
        { name: 'Pure Double Sequence', native: '一盃口', value: '1 han (closed only)', description: 'Two identical chows in the same suit, like [223344m].', example: '112233m456p78999s' },
        { name: 'All Simples', native: '断幺九', value: '1 han', description: 'Only tiles 2 to 8: no terminals or honors. Also counts in an open hand (open tanyao, on by default).', example: '234m55678p345678s' },
        { name: 'White Dragon', native: '役牌 白', value: '1 han', description: 'A pung or kan of White Dragons [555z].', example: '123m456p78999s555z' },
        { name: 'Green Dragon', native: '役牌 發', value: '1 han', description: 'A pung or kan of Green Dragons [666z].', example: '123m456p78999s666z' },
        { name: 'Red Dragon', native: '役牌 中', value: '1 han', description: 'A pung or kan of Red Dragons [777z].', example: '123m456p78999s777z' },
        { name: 'Seat Wind', native: '役牌 自風', value: '1 han', description: 'A pung or kan of your own seat wind. For South, this means [222z].', example: '123m456p78999s222z' },
        {
          name: 'Prevalent Wind',
          native: '役牌 場風',
          value: '1 han',
          description: 'A pung or kan of the round wind: East in the East round, South in the South round. If it is also your seat wind, you score both for 2 han.',
          example: '123m456p78999s111z',
        },
        { name: 'Under the Sea', native: '海底摸月', value: '1 han', description: 'Win by self-draw on the last tile of the live wall.' },
        { name: 'Under the River', native: '河底撈魚', value: '1 han', description: 'Win on the very last discard of the hand.' },
        { name: 'After a Kan', native: '嶺上開花', value: '1 han', description: 'Win by self-draw on the replacement tile after your own kan.' },
        { name: 'Robbing a Kan', native: '槍槓', value: '1 han', description: 'Win on the tile another player adds to an exposed pung to make a kan.' },
      ],
    },
    {
      title: '2 han',
      items: [
        { name: 'Double Riichi', native: 'ダブル立直', value: '2 han (closed only)', description: 'Declare riichi on your first discard, with no call or kan before it. Replaces Riichi.' },
        { name: 'Seven Pairs', native: '七対子', value: '2 han (closed only)', description: 'Seven different pairs. Always scored at 25 fu.', example: '1199m3344p5566s77z' },
        { name: 'Mixed Triple Sequence', native: '三色同順', value: '2 han (1 open)', description: 'The same chow in all three suits, like [345m345p345s].', example: '345m345789p345s11z' },
        { name: 'Pure Straight', native: '一気通貫', value: '2 han (1 open)', description: 'The chows 1-2-3, 4-5-6 and 7-8-9 in one suit, like [123456789m].', example: '123456789m234p55s' },
        {
          name: 'Half Outside Hand',
          native: '混全帯幺九',
          value: '2 han (1 open)',
          description: 'Every set and the pair include a terminal or honor, with at least one chow and at least one honor tile.',
          example: '123m789p999s11777z',
        },
        { name: 'All Triplets', native: '対々和', value: '2 han', description: 'Four pungs or kans and a pair.', example: '222m555p888s11777z' },
        {
          name: 'Three Concealed Triplets',
          native: '三暗刻',
          value: '2 han',
          description: 'Three pungs or kans made without calling. A pung completed with another player’s discard does not count.',
          example: '222m555p234888s11z',
        },
        { name: 'Triple Triplets', native: '三色同刻', value: '2 han', description: 'Pungs or kans of the same number in all three suits.', example: '333m333p333567s11z' },
        { name: 'Three Kans', native: '三槓子', value: '2 han', description: 'Three kans of any kind, exposed or concealed.' },
        {
          name: 'Little Three Dragons',
          native: '小三元',
          value: '2 han',
          description: 'Pungs or kans of two dragons and a pair of the third. The two dragon pungs also score 1 han each.',
          example: '123m456p55566677z',
        },
        {
          name: 'All Terminals and Honors',
          native: '混老頭',
          value: '2 han',
          description: 'Only terminals and honors, with at least one of each. Comes with All Triplets or Seven Pairs.',
          example: '111m999p111s11555z',
        },
      ],
    },
    {
      title: '3 han or more',
      items: [
        { name: 'Half Flush', native: '混一色', value: '3 han (2 open)', description: 'Tiles from one suit plus honors.', example: '12334578999m777z' },
        {
          name: 'Terminals in All Sets',
          native: '純全帯幺九',
          value: '3 han (2 open)',
          description: 'Every set and the pair include a 1 or a 9, with no honors and at least one chow.',
          example: '123789m11123p999s',
        },
        {
          name: 'Twice Pure Double Sequence',
          native: '二盃口',
          value: '3 han (closed only)',
          description: 'Two pairs of identical chows, even four copies of the same chow. Replaces Pure Double Sequence. A Seven Pairs reading is scored separately and the better result wins.',
          example: '223344m556677p11s',
        },
        { name: 'Full Flush', native: '清一色', value: '6 han (5 open)', description: 'Tiles from one suit only, with no honors.', example: '12334455678999p' },
        {
          name: 'Blessing of Man',
          native: '人和',
          value: 'Option',
          description: 'A non-dealer wins on a discard before their own first discard, with no call or kan before it. Not counted by default. As an option it is worth either a mangan (on its own, without other yaku or dora; a hand worth more without it scores that instead) or a yakuman.',
        },
      ],
    },
    {
      title: 'Yakuman (役満)',
      intro: 'Each yakuman pays a full limit on its own (32,000, or 48,000 for the dealer). Different yakuman in one hand add up. Hands marked as double count twice while the double yakuman option is on (the default); otherwise they count once.',
      items: [
        { name: 'Thirteen Orphans', native: '国士無双', value: 'Yakuman', description: 'One of each terminal and honor plus one duplicate. It may even rob a concealed kan.', example: '19m19p19s12345677z' },
        {
          name: 'Thirteen Orphans (13-sided)',
          native: '国士無双十三面',
          value: 'Double yakuman',
          description: 'Thirteen Orphans while waiting on all thirteen tiles, i.e. holding one of each before the winning tile.',
          example: '119m19p19s1234567z',
        },
        {
          name: 'Four Concealed Triplets',
          native: '四暗刻',
          value: 'Yakuman',
          description: 'Four pungs or kans made without calling. Winning on a discard that completes a pung makes that pung exposed, so this usually needs a self-draw.',
          example: '111m333p555777s22z',
        },
        { name: 'Four Concealed Triplets (single wait)', native: '四暗刻単騎', value: 'Double yakuman', description: 'Four Concealed Triplets won on the pair (waiting on a single tile).', example: '111m333p555777s22z' },
        { name: 'Big Three Dragons', native: '大三元', value: 'Yakuman', description: 'Pungs or kans of all three dragons. Liability applies.', example: '123m55p555666777z' },
        { name: 'Little Four Winds', native: '小四喜', value: 'Yakuman', description: 'Pungs or kans of three winds and a pair of the fourth.', example: '123m11122233344z' },
        { name: 'Big Four Winds', native: '大四喜', value: 'Double yakuman', description: 'Pungs or kans of all four winds. Liability applies.', example: '55m111222333444z' },
        { name: 'All Honors', native: '字一色', value: 'Yakuman', description: 'Only winds and dragons.', example: '11122255566677z' },
        { name: 'All Terminals', native: '清老頭', value: 'Yakuman', description: 'Only 1s and 9s.', example: '111999m11199p999s' },
        { name: 'All Green', native: '緑一色', value: 'Yakuman', description: 'Only [23468s] and the Green Dragon [6z]. The Green Dragon is not required.', example: '223344666888s66z' },
        { name: 'Four Kans', native: '四槓子', value: 'Yakuman', description: 'Four kans of any kind.' },
        {
          name: 'Nine Gates',
          native: '九蓮宝燈',
          value: 'Yakuman',
          description: 'A closed hand of [1112345678999m] (or the same in dots or bamboo) plus any tile of that suit.',
          example: '11122345678999m',
        },
        { name: 'True Nine Gates', native: '純正九蓮宝燈', value: 'Double yakuman', description: 'Nine Gates while waiting on all nine tiles of the suit.', example: '11122345678999m' },
        { name: 'Blessing of Heaven', native: '天和', value: 'Yakuman', description: 'The dealer’s starting 14 tiles are already a winning hand.' },
        { name: 'Blessing of Earth', native: '地和', value: 'Yakuman', description: 'A non-dealer wins by self-draw on their first draw, with no call or kan before it.' },
      ],
    },
    {
      title: 'Dora (bonus han)',
      intro: 'Dora are not yaku: they only add to a hand that already has one.',
      items: [
        { name: 'Dora', native: 'ドラ', value: '1 han each', description: 'Each copy of the tile after an indicator earns one bonus han.' },
        { name: 'Red Five', native: '赤ドラ', value: '1 han each', description: 'Each red five [0m], [0p] or [0s] (on by default).', example: '234m406p78999s555z' },
        { name: 'Ura Dora', native: '裏ドラ', value: '1 han each', description: 'After a riichi win, the hidden indicators also award one han for each copy of the next tile.' },
      ],
    },
  ],
  houseRules: [
    'Red fives: one per suit, on by default.',
    'Open tanyao (kuitan): All Simples counts in open hands, on by default.',
    'Double yakuman for 13-sided Thirteen Orphans, single-wait Four Concealed Triplets, True Nine Gates and Big Four Winds, on by default. Different yakuman in one hand add up.',
    'Counted yakuman: 13 han or more pays as yakuman, on by default. With it off, 13 han or more is sanbaiman.',
    'No round-up mangan by default: 4 han 30 fu and 3 han 60 fu pay 7,700 for a non-dealer.',
    'Double ron is allowed and three rons abort the hand (both defaults). With the head bump option, only the first player in turn order after the discarder wins.',
    'On a double ron, both winners collect the honba bonus and the riichi sticks go to the winner first in turn order after the discarder.',
    'Blessing of Man is not counted by default. Options: mangan (not added to other yaku or dora; a hand worth more scores its own value), or yakuman.',
    'A pair of a double wind (your seat wind and the prevalent wind) is worth 4 fu. Option: 2 fu.',
    'Nagashi mangan is on by default.',
    'Abortive draws (nine terminals, four winds, four riichi, four kans) are on by default. Triple ron has its own separate option.',
    'Swap-calling (kuikae) is never allowed.',
    'Kan dora: a concealed kan reveals its indicator at once; exposed and added kans reveal it after the next discard, or at once (and counting) on a win with the replacement tile.',
    'A riichi stands, and its deposit is paid, when the declaring discard is called. Only a win on that tile cancels it.',
    'Up to four kans per hand. Only Thirteen Orphans may rob a concealed kan.',
    'Liability (pao) applies to Big Three Dragons and Big Four Winds.',
    'Any ready shape counts as ready at an exhaustive draw, even without a yaku.',
    'The match ends after a hand that leaves a player below zero (bust), on by default. Exactly zero does not end it.',
    'Agari-yame and sudden-death extension are on by default. The target is 30,000.',
    'Starting points 25,000 and return points 30,000 by default; oka goes to first place. A starting stack of 50,000 or more is its own target.',
    'There is no stakes option: riichi deposits, honba and uma are fixed amounts. Choose a bigger stack instead, or play for money.',
    'Variations elsewhere: some rule sets pay the honba only to the first of two winners, count Blessing of Man as a fixed mangan, or end the game at zero points.',
  ],
};

// ───────────────────────────── Hong Kong Old Style ─────────────────────────────

const HK: VariantGuide = {
  id: 'hk',
  name: 'Hong Kong Old Style',
  native: '香港古典麻雀',
  summary:
    'The classic Cantonese game, played with flowers and seasons. There is no riichi, no furiten and no dora: you build towards valuable patterns such as flushes, All Pungs and dragon pungs, and you need a minimum number of faan (scoring points) to win. Bigger hands pay far more, so it suits players who like bold, flashy hands and a quick, straightforward flow.',
  facts: [
    '144 tiles by default, or 136 without flowers and seasons',
    'You need at least 3 faan to win (default)',
    'Faan limit of 13; limit hands score the limit',
    'Half-spicy payout table by default',
    'The discarder pays for a discard win; on a self-draw everyone pays half',
    'No riichi, no furiten, no dora',
    'Only one player can win on a discard',
  ],
  sections: [
    {
      id: 'hand-flow',
      title: 'How a hand goes',
      body: [
        'Each player is dealt 13 tiles and the dealer draws first. Chow, pung and kong are all allowed, and there is no limit on kongs.',
        'There is no dead wall: every tile can be drawn. If the wall runs out with no winner, the hand is a draw and nobody pays.',
        'You may win on any discard that completes your hand, even a tile you passed earlier or threw yourself. You may also discard any tile after a call.',
      ],
    },
    {
      id: 'flowers',
      title: 'Flowers and seasons (花)',
      body: [
        'The bonus tiles are the flowers [1234f] (plum, orchid, chrysanthemum, bamboo) and the seasons [1234y] (spring, summer, autumn, winter). They never form part of a set.',
        'Whenever you draw a bonus tile, including in your starting hand, it is set aside face up and you draw a replacement from the back of the wall. Winning on that replacement scores Win on a Bonus Tile.',
        'Each bonus tile is numbered 1 to 4 to match a seat: East (the dealer) is 1, South 2, West 3 and North 4. The flower or season with your own number scores a faan.',
        'The Club preset removes all eight bonus tiles. No Bonus Tiles earns nothing in a game without flowers.',
      ],
    },
    {
      id: 'minimum',
      title: 'Minimum faan (起糊)',
      body: [
        'Choose a minimum of 0, 1, 2 or 3 faan. The default is 3. A self-draw or another bonus for how you won can help you qualify.',
        'By default, flower and season scores count toward the minimum. With “Score only after qualifying”, you must reach the minimum before adding No Bonus Tiles, a matching flower or season, or a full set.',
        'For example, a concealed hand of four chows with no bonus tiles earns 3 faan on a discard. If flowers count only after qualifying, it has just 2 toward the minimum. Draw the winning tile yourself and the extra faan qualifies you, for 4 faan in all.',
        'If your hand is complete but under the minimum, the app does not offer the win. Limit hands always qualify.',
      ],
    },
    {
      id: 'claims',
      title: 'Calls and claims',
      body: [
        'You may chow only from the player on your left, and pung, kong or win on anyone’s discard. A win beats a pung or kong, which beats a chow.',
        'Only one player may win on a discard. If several can, the first in turn order after the discarder takes it (head bump).',
        'You may rob a kong: when a player adds a fourth tile to an exposed pung, you can win on that tile. Concealed kongs cannot be robbed.',
      ],
    },
    {
      id: 'faan-table',
      title: 'From faan to points',
      body: [
        'Faan convert to points through a payout table, and each unit in the table pays 4 points. Faan above the limit (13 by default; 8 or 10 as options) count as the limit, and every limit hand scores exactly the limit.',
        'The half-spicy table (半辣, the default) doubles up to 4 faan, then rises alternately by a half and by a third (64, 96, 128, 192 and so on). The full-spicy table (全辣) doubles with every faan, so big hands pay far more.',
      ],
      table: {
        caption: 'Value of a hand (what the discarder pays by default)',
        head: ['Faan', 'Half-spicy', 'Full-spicy'],
        rows: [
          ['0', '4', '4'],
          ['1', '8', '8'],
          ['2', '16', '16'],
          ['3', '32', '32'],
          ['4', '64', '64'],
          ['5', '96', '128'],
          ['6', '128', '256'],
          ['7', '192', '512'],
          ['8', '256', '1,024'],
          ['9', '384', '2,048'],
          ['10', '512', '4,096'],
          ['11', '768', '8,192'],
          ['12', '1,024', '16,384'],
          ['13', '1,536', '32,768'],
        ],
      },
    },
    {
      id: 'payments',
      title: 'Who pays',
      body: [
        'If you win on a discard, the discarder pays the full value from the table by default. With the “discarder pays half” option, the discarder pays half and the other two players a quarter each.',
        'If you self-draw, each of the other three players pays half the value, so you collect one and a half times the table value.',
        'The dealer pays and receives the same as everyone else. A 3-faan hand on the half-spicy table is worth 32. On a discard, the discarder usually pays 32. On a self-draw, each opponent usually pays 16.',
        'Points can go below zero and play continues, unless the option to end the match when somebody goes broke is on.',
      ],
    },
    {
      id: 'liability',
      title: 'Liability payments (包牌)',
      body: [
        'The Club preset turns liability on. If your discard gives another player their fourth meld or third dragon pung or kong, you cover all three shares if they later self-draw. For a 3-faan win that costs you 48 points.',
        'Concealed kongs count toward the number of declared sets but create no liability themselves. Adding a tile to a pung keeps its original supplier. If two calls create liability, the later one takes priority.',
        'If someone robs an added kong, the player who added the tile pays all three shares. The winner gets the Robbing the Kong faan. Ordinary discard wins still use the selected discard payment rule.',
      ],
    },
    {
      id: 'dealer',
      title: 'Dealer rotation and game length',
      body: [
        'The dealer keeps the deal after winning, and after a drawn hand (an option, on by default). Otherwise the deal passes to the next player in turn order.',
        'When all four players have dealt and lost the deal, the prevailing wind moves on. A standard match plays the East, South, West and North rounds. You can also play one, two or eight rounds.',
        'Everyone starts with 2,000 points by default, and the final ranking is by points. Ties are broken by seat order starting from the first dealer.',
      ],
    },
  ],
  scoring: [
    {
      title: 'Hand patterns',
      items: [
        { name: 'Common Hand', native: '平糊', value: '1 faan', description: 'All four sets are chows.', example: '123456m789p23455s' },
        { name: 'All Pungs', native: '對對糊', value: '3 faan', description: 'Four pungs or kongs and a pair.', example: '222m555p888s11777z' },
        { name: 'Mixed One Suit', native: '混一色', value: '3 faan', description: 'Tiles from one suit plus honors.', example: '12334578999m777z' },
        { name: 'All One Suit', native: '清一色', value: '7 faan', description: 'Tiles from one suit only, with no honors.', example: '12334455678999p' },
        { name: 'Seven Pairs', native: '七對子', value: '4 faan', description: 'Seven different pairs. Only when the Seven Pairs option is on (off by default).', example: '1199m3344p5566s77z' },
        { name: 'Mixed Orphans', native: '花么九', value: '1 faan', description: 'Only terminals and honors, with at least one of each.', example: '111m999p111s11555z' },
        { name: 'Concealed Hand', native: '門前清', value: '1 faan', description: 'No called sets (concealed kongs are fine). Scores whether you win on a discard or by self-draw.' },
      ],
    },
    {
      title: 'Dragons and winds',
      items: [
        { name: 'White Dragon', native: '白', value: '1 faan', description: 'A pung or kong of White Dragons [555z].', example: '123m456p78999s555z' },
        { name: 'Green Dragon', native: '發', value: '1 faan', description: 'A pung or kong of Green Dragons [666z].', example: '123m456p78999s666z' },
        { name: 'Red Dragon', native: '中', value: '1 faan', description: 'A pung or kong of Red Dragons [777z].', example: '123m456p78999s777z' },
        { name: 'Seat Wind', native: '門風', value: '1 faan', description: 'A pung or kong of your own seat wind. For South, this means [222z].', example: '123m456p78999s222z' },
        {
          name: 'Prevailing Wind',
          native: '圈風',
          value: '1 faan',
          description: 'A pung or kong of the round’s wind. If it is also your seat wind, you score both.',
          example: '123m456p78999s111z',
        },
        {
          name: 'Small Dragons',
          native: '小三元',
          value: '5 faan',
          description: 'Pungs or kongs of two dragons and a pair of the third. Includes the faan for the two dragon pungs.',
          example: '123m456p55566677z',
        },
        { name: 'Great Dragons', native: '大三元', value: '8 faan', description: 'Pungs or kongs of all three dragons. Includes their dragon faan. Optionally scores the limit on its own.', example: '123m55p555666777z' },
        {
          name: 'Small Winds',
          native: '小四喜',
          value: '6 faan',
          description: 'Pungs or kongs of three winds and a pair of the fourth. Add your seat and prevailing wind faan unless the option makes this a limit hand.',
          example: '123m11122233344z',
        },
      ],
    },
    {
      title: 'How you won',
      items: [
        { name: 'Self-Drawn', native: '自摸', value: '1 faan', description: 'You draw the winning tile yourself.' },
        { name: 'Robbing the Kong', native: '搶槓', value: '1 faan', description: 'Win on the tile another player adds to an exposed pung.' },
        { name: 'Win on a Kong', native: '槓上開花', value: '1 faan', description: 'Win on the replacement tile after your own kong.' },
        { name: 'Win on a Bonus Tile', native: '花上自摸', value: '1 faan', description: 'Win on the replacement tile after drawing a flower or season.' },
        { name: 'Moon from the Sea Bottom', native: '海底撈月', value: '1 faan', description: 'Win by self-draw on the last tile of the wall, whether drawn in turn or as a replacement.' },
        { name: 'Fish from the River', native: '河底撈魚', value: '1 faan', description: 'Win on the discard made after the last tile was drawn.' },
      ],
    },
    {
      title: 'Flowers and seasons',
      intro: 'Your seat’s number is 1 for East (the dealer), 2 for South, 3 for West and 4 for North.',
      items: [
        { name: 'No Bonus Tiles', native: '無花', value: '1 faan', description: 'You have no flowers or seasons at all.' },
        { name: 'Seat Flower', native: '正花', value: '1 faan', description: 'You hold the flower with your seat’s number.' },
        { name: 'Seat Season', native: '正花', value: '1 faan', description: 'You hold the season with your seat’s number.' },
        { name: 'Full Set of Flowers', native: '一台花', value: '2 faan', description: 'All four flowers [1234f]. Scored instead of Seat Flower.' },
        { name: 'Full Set of Seasons', native: '一台季', value: '2 faan', description: 'All four seasons [1234y]. Scored instead of Seat Season.' },
      ],
    },
    {
      title: 'Limit hands',
      intro: 'A limit hand scores the faan limit (13 by default) on its own; nothing else is added, and only one limit counts.',
      items: [
        { name: 'Thirteen Orphans', native: '十三么', value: 'Limit', description: 'One of each terminal and honor plus one duplicate.', example: '19m19p19s12345677z' },
        { name: 'Heavenly Hand', native: '天糊', value: 'Limit', description: 'The dealer’s starting 14 tiles are already a winning hand.' },
        { name: 'Earthly Hand', native: '地糊', value: 'Limit', description: 'A non-dealer wins on the dealer’s very first discard, before any call.' },
        { name: 'All Honors', native: '字一色', value: 'Limit', description: 'Only winds and dragons.', example: '11122255566677z' },
        { name: 'Great Winds', native: '大四喜', value: 'Limit', description: 'Pungs or kongs of all four winds.', example: '55m111222333444z' },
        { name: 'All Terminals', native: '清么九', value: 'Limit', description: 'Only 1s and 9s.', example: '111999m11199p999s' },
        { name: 'Eighteen Arhats (Four Kongs)', native: '十八羅漢', value: 'Limit', description: 'Four kongs of any kind.' },
        {
          name: 'All Concealed Pungs',
          native: '坎坎糊',
          value: 'Limit',
          description: 'Four pungs or kongs made without calling. A pung completed with a discard does not count as concealed.',
          example: '111m333p555777s22z',
        },
        { name: 'Nine Gates', native: '九子連環', value: 'Limit', description: 'A closed hand of [1112345678999m] (or the same in dots or bamboo) plus any tile of that suit.', example: '11122345678999m' },
        {
          name: 'Eight Immortals (All Bonus Tiles)',
          native: '八仙過海',
          value: 'Limit',
          description: 'You hold all eight flowers and seasons when you win. You still need a complete hand.',
        },
      ],
    },
  ],
  houseRules: [
    'Minimum 3 faan to win, faan limit 13, half-spicy table: all defaults.',
    'The discarder pays the whole hand by default. Option: the discarder pays half and the other two a quarter each.',
    'On a self-draw each opponent pays half the table value. The dealer pays and receives no extra.',
    'Head bump: only one player can win on a discard.',
    'The dealer keeps the deal after a drawn hand (option, on by default).',
    'Seven Pairs is off by default (strict Old Style); when on it scores 4 faan.',
    'Great Dragons is 8 faan, Small Winds 6 faan and Small Dragons 5 faan. An option makes Great Dragons and Small Winds limit hands.',
    'Flower scores count toward the minimum by default. You can also count them only for payment, or remove the eight bonus tiles.',
    'Liability is off by default. The Club preset enables it, removes flowers, caps hands at 10 faan and passes the deal on a draw.',
    'Common Hand only needs four chows; flowers and the pair do not matter.',
    'Concealed Hand scores 1 faan on both discard wins and self-draws.',
    'Earthly Hand means winning on the dealer’s first discard.',
    'Eight Immortals is a limit only as part of a complete winning hand; collecting all eight bonus tiles is not an instant win.',
    'Only one limit hand counts, and limit hands ignore flowers and other faan.',
    'There is no dead wall, no furiten and no swap-calling restriction.',
    'There are no false-win penalties, because the app only offers you a win when your hand qualifies.',
    'Each unit in the payout table pays 4 points.',
    'Starting points 2,000, ordinary stakes and no end for going broke: all defaults, and all options.',
    'Some other tables only award Common Hand without flowers, or let eight bonus tiles win at once.',
  ],
};

// ───────────────────────────── Sichuan ─────────────────────────────

const SICHUAN: VariantGuide = {
  id: 'sichuan',
  name: 'Sichuan Bloody Battle',
  native: '四川血战到底',
  summary:
    'A fast, fierce style from south-west China, played with only the three suits and no chows. You pass three tiles, abandon one suit, and when someone wins the others keep fighting until three players have won or the wall is gone. Kongs pay at once and everyone still in settles up at a draw, so it suits players who like quick, aggressive hands and constant action.',
  facts: [
    '108 tiles: three suits, no honors or flowers',
    'No chow: pung, kong or win only',
    'Pass three tiles, then abandon one suit',
    'Winners leave and play goes on until three have won',
    'Kongs pay at once; everyone still in settles up at a draw',
    'Hand value = 10 × 2^fan, capped at 4 fan by default',
  ],
  sections: [
    {
      id: 'hand-flow',
      title: 'How a hand goes',
      body: [
        'Sichuan uses only the 108 suit tiles: characters, dots and bamboo, with no honors and no flowers. Each player is dealt 13 tiles.',
        'Before play starts you pass three tiles (exchange three) and then choose a suit to abandon (missing suit). The dealer then draws first.',
        'You can pung, kong and win on discards, but you can never chow. There is no dead wall: the whole wall is played.',
      ],
    },
    {
      id: 'exchange',
      title: 'Exchange three (换三张)',
      body: [
        'Right after the deal, each player picks three tiles of one suit to pass on. All four players pass at the same time, in a direction chosen at random: to the next player, across the table, or to the previous player.',
        'The exchange is on by default. The No exchange and Three fan presets turn it off.',
      ],
    },
    {
      id: 'missing-suit',
      title: 'Missing suit (定缺)',
      body: [
        'Next, every player chooses one suit to abandon, and the choices are revealed together. The app suggests the suit you hold fewest of.',
        'While you still hold any tile of your missing suit, those are the only tiles you can discard. You cannot pung or kong a tile of your missing suit.',
        'You cannot win while holding a tile of your missing suit, so every winning hand uses at most two suits. Anyone still holding one when the wall runs out is a flower pig (花猪) and pays heavily.',
      ],
    },
    {
      id: 'bloody-battle',
      title: 'Bloody battle (血战到底)',
      body: [
        'A win does not end the hand. The winner is paid, leaves the table with their hand, and the others play on.',
        'The hand ends when three players have won or the wall runs out. After a win, play resumes with the next player still in after the winner (after the last winner, if several won on one discard).',
        'Several players may win on the same discard (一炮多响), and the discarder pays each of them. Once you have won you stop paying: later wins and kongs are paid only by players still in.',
      ],
    },
    {
      id: 'furiten',
      title: 'Passing on a win',
      body: [
        'If you let a tile you are waiting on go by without winning, you cannot win on a discard until after your own next discard. You can still win by self-draw.',
        'There is no other furiten: you may win on a tile that is in your own discards.',
      ],
    },
    {
      id: 'kongs',
      title: 'Kong payments (刮风下雨)',
      body: [
        'Kongs pay as soon as they are made, from the players still in the hand. This is called wind and rain (刮风下雨): exposed kongs are the wind, concealed kongs the rain.',
        'An added kong that is robbed pays nothing. With call transfer (呼叫转移, on by default), if you discard right after making a kong and someone wins on that discard, they also take what that kong earned you. With several winners, only the first in turn order after you gets it.',
        'Kong income can be clawed back at a draw; see the settlement below.',
      ],
      table: {
        head: ['Kong', 'Who pays', 'Amount'],
        rows: [
          ['Concealed kong (暗杠)', 'Every other player still in', '20 each'],
          ['Added kong (加杠)', 'Every other player still in', '10 each'],
          ['Exposed kong from a discard (直杠)', 'The discarder', '20'],
        ],
      },
    },
    {
      id: 'payments',
      title: 'Win payments',
      body: [
        'A hand is worth 10 × 2^fan points, so each fan doubles it. Fan above the cap (4 by default; 3 to 6 as options) are ignored.',
        'If you win on a discard, the discarder pays that value. If you self-draw, every player still in the hand pays it, plus 10 each (自摸加底, the default). With the self-draw option set to +1 fan (自摸加番), a self-draw scores one extra fan instead.',
        'A Pure One Suit hand with All Pungs is 3 fan, worth 80. On a discard, the discarder pays 80. On a self-draw, each remaining opponent pays 90. With two earlier winners, only one player pays.',
        'The Three fan preset caps a hand at 80 points before the self-draw bonus. It turns off four extra patterns. All 2-5-8 Pungs scores as ordinary All Pungs, and Terminals in Every Set, Heavenly Hand and Earthly Hand earn no special bonus.',
      ],
      table: {
        head: ['Fan', 'Value'],
        rows: [
          ['0', '10'],
          ['1', '20'],
          ['2', '40'],
          ['3', '80'],
          ['4', '160'],
          ['5', '320'],
          ['6', '640'],
        ],
      },
    },
    {
      id: 'draw-settlement',
      title: 'Settlement at a draw',
      body: [
        'If the wall runs out, the players still in the hand settle up in three checks. Players who have already won are not involved.',
        'A hand counts as ready if one more tile would complete it. Its value is the most it could score from its patterns and Roots; bonuses for how you win (self-draw, kongs, last tile) are not counted.',
      ],
      table: {
        head: ['Check', 'Who pays', 'To whom', 'How much'],
        rows: [
          ['Flower pig (查花猪)', 'Anyone still holding a tile of their missing suit', 'Every other player still in who is not a flower pig', 'The cap value (160 at the default 4-fan cap)'],
          ['Not ready (查大叫)', 'Anyone else who is not ready', 'Each ready player', 'That ready player’s best possible hand value'],
          ['Kong refund (退税)', 'Flower pigs and players who are not ready', 'Whoever paid them for kongs this hand', 'The kong income they received, except any already passed on by call transfer'],
        ],
      },
    },
    {
      id: 'dealer',
      title: 'Dealer and game length',
      body: [
        'The first player to win in a hand deals the next one. If that first win was several players winning on the same discard, the discarder deals next. If nobody won, the same dealer deals again.',
        'A game is a fixed number of hands: 8 by default, or 4, 16 or 32. Everyone starts with 1,000 points by default, and the final ranking is by points. Points can go below zero. An option ends the match when somebody goes broke.',
      ],
    },
  ],
  scoring: [
    {
      title: 'Hand patterns',
      items: [
        { name: 'Basic Win', native: '平胡', value: '0 fan', description: 'A complete hand with no other pattern. Worth 10 points.', example: '123456m23455789p' },
        { name: 'All Pungs', native: '对对胡', value: '1 fan', description: 'Four pungs or kongs and a pair.', example: '222555m33388899p' },
        { name: 'Golden Hook', native: '金钩钓', value: '1 fan', description: 'You have made four pungs or kongs (concealed kongs included) and win on your single remaining tile.' },
        {
          name: 'Seven Pairs',
          native: '七对',
          value: '2 fan',
          description: 'Seven pairs. Four identical tiles may count as two pairs, and each such four also scores a Root.',
          example: '11223355m446688p',
        },
        { name: 'Pure One Suit', native: '清一色', value: '2 fan', description: 'Every tile from one suit.', example: '12334455678999p' },
        { name: 'Terminals in Every Set', native: '全带幺', value: '2 fan', description: 'Every set and the pair include a 1 or a 9. Requires Extra hand patterns, on by default.', example: '11123789m123999p' },
        {
          name: 'All 2-5-8 Pungs',
          native: '将对',
          value: '3 fan',
          description: 'Every set and the pair are 2s, 5s or 8s. With Extra hand patterns on, this replaces All Pungs.',
          example: '222555888m22255p',
        },
        {
          name: 'Root (four of a kind)',
          native: '根',
          value: '+1 fan each',
          description: 'Each set of four identical tiles in your hand, whether a kong or four tiles spread over your sets and pair.',
          example: '111123m45556789p',
        },
      ],
    },
    {
      title: 'How you won',
      items: [
        { name: 'Bloom on the Kong', native: '杠上开花', value: '1 fan', description: 'Win by self-draw on the replacement tile after your own kong.' },
        { name: 'Cannon after a Kong', native: '杠上炮', value: '1 fan', description: 'Win on a discard made right after the discarder’s kong.' },
        { name: 'Robbing the Kong', native: '抢杠胡', value: '1 fan', description: 'Win on the tile another player adds to an exposed pung.' },
        { name: 'Moon from the Seabed', native: '海底捞月', value: '1 fan', description: 'Win by self-draw on the last tile of the wall, whether drawn in turn or as a replacement.' },
        { name: 'Last Discard', native: '海底炮', value: '1 fan', description: 'Win on the discard made after the last tile was drawn.' },
        {
          name: 'Self-Drawn',
          native: '自摸加番',
          value: '+1 fan (option)',
          description: 'Only with the self-draw option set to +1 fan. By default a self-draw instead adds 10 from each payer.',
        },
      ],
    },
    {
      title: 'Limit hands',
      intro: 'With Extra hand patterns on, these score the fan cap (4 fan, worth 160, by default).',
      items: [
        { name: 'Heavenly Hand', native: '天胡', value: 'Cap', description: 'The dealer’s starting 14 tiles are already a winning hand.' },
        { name: 'Earthly Hand', native: '地胡', value: 'Cap', description: 'A non-dealer wins by self-draw on their first draw, before any pung or kong.' },
      ],
    },
  ],
  houseRules: [
    'Exchange three is on by default, and its direction is random each hand.',
    'Every player who can win on a discard may do so (一炮多响).',
    'Self-draw adds 10 from each payer by default (自摸加底). Option: +1 fan instead (自摸加番).',
    'Fan cap 4 (worth 160) by default; options 3 to 6.',
    'Call transfer (呼叫转移) is on by default; only the first winner on the discard receives the kong income.',
    'Extra hand patterns are on by default. Three fan turns them and the exchange off, keeping the 10-point self-draw bonus and call transfer.',
    'Seven Pairs may include four identical tiles, which also score a Root (often called dragon seven pairs, 龙七对, elsewhere).',
    'All 2-5-8 Pungs replaces All Pungs rather than adding to it.',
    'Earthly Hand means a non-dealer’s self-draw on their first draw.',
    'Temporary furiten applies: after passing a winning tile you must discard before you can win on a discard again.',
    'If nobody wins, the same dealer deals again.',
    'Ten points per base.',
    'Starting points 1,000, eight hands, ordinary stakes and no end for going broke: all defaults, and all options.',
    'Variations elsewhere: many tables score 将对, 金钩钓 and dragon seven pairs higher, pay kongs at different rates, or use a higher cap.',
  ],
};

// ───────────────────────────── Shanghai ─────────────────────────────

const SHANGHAI: VariantGuide = {
  id: 'shanghai',
  name: 'Shanghai',
  native: '上海麻将',
  summary:
    'Add up flowers for bonus tiles, honor pungs and kongs. Double the total for every fan up to a cap called the fence. By default you need a flush, All Pungs, Seven Pairs or a limit hand. Shanghai tables vary, so check the house rules here before you play.',
  facts: [
    '144 tiles, including flowers and seasons',
    'Score = (base + flowers) × 2 for each fan, capped at the fence',
    'Base 2 flowers and fence 100 by default',
    'Win with a flush, All Pungs, Seven Pairs or a limit hand',
    'Chow, pung and kong allowed; no furiten',
    'On a self-draw all three opponents pay',
  ],
  sections: [
    {
      id: 'about',
      title: 'About this ruleset',
      body: [
        'Shanghai mahjong is played in many different ways. Families, clubs and districts each have their own flower counts, fan values, bases and fences, and there is no single official rulebook.',
        'This app plays one well-defined house ruleset, described exactly on this page. The options cover the most common choices, but your home table may still differ.',
      ],
    },
    {
      id: 'hand-flow',
      title: 'How a hand goes',
      body: [
        'All 144 tiles are used. Whenever you draw a flower or season, it is set aside face up and you draw a replacement from the back of the wall.',
        'Chow, pung and kong are all allowed, and there is no riichi, no furiten and no dora. Only one player can win on a discard: the first in turn order after the discarder. You may rob an added kong.',
        'Every tile in the wall can be drawn. If it runs out with no winner, the hand is a draw and nobody pays.',
      ],
    },
    {
      id: 'scoring',
      title: 'Flowers and fan',
      body: [
        'Score = (base + flowers) × 2 for each fan, capped at the fence.',
        'Flowers (花) are counting points: the base (2 by default), 1 for each bonus tile, and extra for honor pungs and for kongs. If you have no bonus tiles at all, you get 10 flowers instead (无花果, on by default).',
        'Fan (番) double the total: one fan doubles it, two fan multiply it by four, and so on.',
        'Example: you called a pung of Red Dragons, hold two bonus tiles, and win with Mixed One Suit and All Pungs. That is (2 base + 2 bonus tiles + 1 honor pung) × 2 × 2 = 20 points.',
        'Example: a concealed Pure One Suit with no bonus tiles, won on a discard, is (2 + 10) × 16 = 192, capped at the fence of 100.',
      ],
    },
    {
      id: 'fence',
      title: 'The fence (勒子)',
      body: [
        'The fence caps every win: 100 points by default, or 50 or 200 as options. Limit hands score exactly the fence, whatever their flowers and fan.',
        'Only one limit hand counts, and a limit hand always meets the winning requirement.',
      ],
    },
    {
      id: 'qing-hun-peng',
      title: 'Qing-Hun-Peng (清混碰)',
      body: [
        'By default a win must include Pure One Suit (清), Mixed One Suit (混), All Pungs (碰) or Seven Pairs, or be a limit hand. Any other hand cannot be declared, however many flowers it has.',
        'Strict Qing-Hun-Peng requires four sets and a pair. You still need a flush, All Pungs or a limit hand. Seven Pairs and Thirteen Orphans are unavailable.',
        'Keep your options open until you pick a suit or start collecting pungs. Calling a chow rules out All Pungs, so keep your chows in one suit if you want a flush.',
        'The “Any complete hand” option, used by the Open hands preset, removes the pattern requirement.',
      ],
    },
    {
      id: 'payments',
      title: 'Who pays',
      body: [
        'If you win on a discard, the discarder pays your score. If you self-draw, each of the other three players pays your score.',
        'Robbing a kong normally pays like a discard. The Strict preset turns on three-share payment. The player who added the tile pays three times your score after the fence is applied.',
        'The dealer pays and receives the same as everyone else. Nobody pays on a drawn hand. Points can go below zero and play continues, unless the option to end the match when somebody goes broke is on.',
      ],
    },
    {
      id: 'dealer',
      title: 'Dealer rotation and game length',
      body: [
        'The dealer keeps the deal after winning, and after a drawn hand (an option, on by default). Otherwise the deal passes to the next player in turn order.',
        'When all four players have dealt and lost the deal, the prevailing wind moves on. A standard match plays all four wind rounds. You can also play one, two or eight. Everyone starts with 1,000 points by default, and the final ranking is by points.',
      ],
    },
  ],
  scoring: [
    {
      title: 'Flowers (花)',
      intro: 'Flowers add up. Suited pungs score no flowers.',
      items: [
        { name: 'Base', native: '底花', value: '2 flowers', description: 'Every hand starts with the base: 2 by default, or 1 or 5 as options.' },
        { name: 'Bonus tiles', native: '花牌', value: '+1 flower each', description: 'Each flower or season you have set aside.' },
        { name: 'No Bonus Tiles', native: '无花果', value: '+10 flowers', description: 'You have no flowers or seasons at all (option, on by default).' },
        {
          name: 'Honor pung',
          native: '字碰',
          value: '+1 flower',
          description: 'An exposed pung of winds or dragons. A pung completed with a discard counts as exposed.',
          example: '12345678999s555z',
        },
        { name: 'Concealed honor pung', native: '字暗刻', value: '+2 flowers', description: 'A pung of winds or dragons made without calling.', example: '12345678999s555z' },
        { name: 'Exposed kong', native: '明杠', value: '+1 flower', description: 'An exposed or added kong. A kong of winds or dragons scores 2 flowers.' },
        { name: 'Concealed kong', native: '暗杠', value: '+2 flowers', description: 'A concealed kong. A kong of winds or dragons scores 3 flowers.' },
      ],
    },
    {
      title: 'Fan (番)',
      intro: 'Each fan doubles the score. The first four also meet the Qing-Hun-Peng requirement.',
      items: [
        { name: 'Pure One Suit', native: '清一色', value: '3 fan', description: 'Tiles from one suit only, with no honors.', example: '12334455678999p' },
        { name: 'Mixed One Suit', native: '混一色', value: '1 fan', description: 'Tiles from one suit plus honors.', example: '12334578999m777z' },
        { name: 'All Pungs', native: '碰碰和', value: '1 fan', description: 'Four pungs or kongs and a pair.', example: '222m555p888s11777z' },
        { name: 'Seven Pairs', native: '七对子', value: '2 fan', description: 'Seven different pairs. Unavailable under Strict Qing-Hun-Peng.', example: '1199m3344p5566s77z' },
        { name: 'Little Three Dragons', native: '小三元', value: '2 fan', description: 'Pungs or kongs of two dragons and a pair of the third.', example: '123456m55566677z' },
        { name: 'Little Four Winds', native: '小四喜', value: '2 fan', description: 'Pungs or kongs of three winds and a pair of the fourth.', example: '123m11122233344z' },
        { name: 'Big Hanging (single wait)', native: '大吊车', value: '1 fan', description: 'You have made four melds and win on your single remaining tile.' },
        { name: 'Concealed Hand', native: '门前清', value: '1 fan', description: 'No called sets (concealed kongs are fine).' },
        { name: 'Full Set of Flowers', native: '梅兰竹菊', value: '1 fan', description: 'All four flowers [1234f].' },
        { name: 'Full Set of Seasons', native: '春夏秋冬', value: '1 fan', description: 'All four seasons [1234y].' },
        { name: 'Win on a Replacement Tile', native: '杠开', value: '1 fan', description: 'Win by self-draw on the replacement tile after a kong or a bonus tile.' },
        { name: 'Moon from the Seabed', native: '海底捞月', value: '1 fan', description: 'Win by self-draw on the last tile of the wall, whether drawn in turn or as a replacement.' },
        { name: 'Robbing the Kong', native: '抢杠', value: '1 fan', description: 'Win on the tile another player adds to an exposed pung.' },
      ],
    },
    {
      title: 'Limit hands',
      intro: 'A limit hand scores exactly the fence (100 by default).',
      items: [
        { name: 'Thirteen Orphans', native: '十三幺', value: 'Fence', description: 'One of each terminal and honor plus one duplicate. Unavailable under Strict Qing-Hun-Peng.', example: '19m19p19s12345677z' },
        { name: 'Heavenly Hand', native: '天和', value: 'Fence', description: 'The dealer’s starting 14 tiles are already a winning hand.' },
        { name: 'Earthly Hand', native: '地和', value: 'Fence', description: 'A non-dealer wins by self-draw on their first draw, before any call.' },
        { name: 'All Honors', native: '字一色', value: 'Fence', description: 'Only winds and dragons.', example: '11122255566677z' },
        { name: 'All Eight Bonus Tiles', native: '八仙过海', value: 'Fence', description: 'You hold all eight flowers and seasons when you win.' },
        { name: 'Big Three Dragons', native: '大三元', value: 'Fence', description: 'Pungs or kongs of all three dragons.', example: '123m55p555666777z' },
        { name: 'Big Four Winds', native: '大四喜', value: 'Fence', description: 'Pungs or kongs of all four winds.', example: '55m111222333444z' },
        { name: 'All Terminals', native: '清幺九', value: 'Fence', description: 'Only 1s and 9s.', example: '111999m11199p999s' },
        { name: 'Four Kongs', native: '十八罗汉', value: 'Fence', description: 'Four kongs of any kind.' },
        {
          name: 'Four Concealed Pungs',
          native: '四暗刻',
          value: 'Fence',
          description: 'Four pungs or kongs made without calling. A pung completed with a discard does not count as concealed.',
          example: '111m333p555777s22z',
        },
        { name: 'Nine Gates', native: '九莲宝灯', value: 'Fence', description: 'A closed hand of [1112345678999m] (or the same in dots or bamboo) plus any tile of that suit.', example: '11122345678999m' },
      ],
    },
  ],
  houseRules: [
    'This is one documented house ruleset; Shanghai tables vary widely.',
    'Qing-Hun-Peng is on by default. The Open hands preset allows any complete hand.',
    'Strict removes Seven Pairs and Thirteen Orphans and makes a robbed kong cost three shares. The two settings can also be chosen separately.',
    'Base 2 flowers and fence 100 by default.',
    'No bonus tiles counts as 10 flowers (on by default).',
    'Kong flowers: exposed 1, concealed 2, plus 1 for a kong of winds or dragons. Honor pungs: exposed 1, concealed 2. Suited pungs score nothing.',
    'A pung completed with a discard counts as exposed.',
    'A win on a flower replacement scores the same fan as a win on a kong replacement.',
    'Big Three Dragons, Big Four Winds and Four Concealed Pungs are limit hands.',
    'There is no fan for a self-draw or for winning on the last discard; a self-draw is rewarded by all three opponents paying.',
    'Head bump: only one player can win on a discard.',
    'The dealer keeps the deal after a drawn hand (option, on by default). There is no dealer bonus.',
    'Starting points 1,000, ordinary stakes and no end for going broke: all defaults, and all options.',
    'Variations elsewhere: other Shanghai tables count kongs, honor pungs and flowers differently, use other bases and fences, or add fan for self-draws.',
  ],
};

/** The match options and formats, read from the engine so the numbers cannot drift from the game. */
function matchSection(id: VariantId): RuleSection {
  const v = getVariant(id);
  const def = (...keys: string[]) => v.optionDefs.find((d) => d.group === 'match' && keys.includes(d.key));
  /** "1,000, 2,000 or 5,000. Default: 2,000." */
  const choices = (...keys: string[]) => {
    const d = def(...keys)!;
    const labels = d.choices!.map((c) => c.label);
    return `${labels.slice(0, -1).join(', ')} or ${labels.at(-1)}. Default: ${d.choices!.find((c) => c.value === d.default)!.label}.`;
  };
  const broke = def('bust', 'tobi');
  const { exact } = v.matchHands(Object.fromEntries(v.optionDefs.map((d) => [d.key, d.default])));
  return {
    id: 'match',
    title: 'Match formats',
    body: [
      `The format decides how long you play${def('startingPoints') ? ' and for how many points' : ''}. It never changes how a hand scores. Pick one below, or set each part yourself.`,
      `Length: ${choices('length', 'hands')}${exact ? '' : ' A dealer who keeps the deal plays another hand, so the number of hands is a minimum.'}`,
      ...(def('startingPoints') ? [`Starting points: ${choices('startingPoints')}`] : []),
      ...(def('stakes') ? [`Stakes: ${choices('stakes')} Every payment between players is multiplied, for wins, kongs and draws alike. The values in this rule book are for ordinary stakes.`] : []),
      `Play for: ${choices('money')} Money is another way to read the same scores. Every point stands for a fixed sum, kept to a round number, so a stack can come out a little above or below the one named. Against the house, what you win and lose adds up from match to match on this device, and being down never closes a table to you. It is play money. It has no real value and can’t be bought or cashed in.`,
      ...(broke ? [`Going broke: if the option is on, the match ends after a hand that leaves anyone below zero. Exactly zero plays on, and so does a player who is below zero in the middle of a hand but recovers by the end. Payments are always made in full. It is ${broke.default ? 'on' : 'off'} by default.`] : []),
    ],
    table: {
      head: ['Format', 'What you play', 'In numbers'],
      rows: v.formats.map((f) => [f.name, f.description, matchFacts(id, f.opts).join(' · ')]),
    },
  };
}

const TEXTS: Record<VariantId, VariantGuide> = {
  riichi: RIICHI,
  sanma: sanmaGuide(RIICHI),
  kawuxing: KAWUXING,
  mcr: MCR,
  american: AMERICAN,
  hk: HK,
  sichuan: SICHUAN,
  shanghai: SHANGHAI,
  taiwan: TAIWAN,
  classical: CLASSICAL,
  guangdong: GUANGDONG,
  zungjung: ZUNGJUNG,
  hangzhou: HANGZHOU,
  wuhan: WUHAN,
};

export const GUIDES = Object.fromEntries(
  Object.values(TEXTS).map((g) => [g.id, { ...g, sections: [...g.sections, matchSection(g.id)] }]),
) as Record<VariantId, VariantGuide>;

// ───────────────────────────── Controls ─────────────────────────────

export const CONTROLS: RuleSection[] = [
  {
    id: 'discard',
    title: 'Discarding',
    body: [
      'On your turn, click or tap a tile in your hand to discard it.',
      'To inspect a tile without discarding, hover over it or press and hold on a touch screen. Slide across your hand to compare discards and lift your finger when you’re done.',
      'Turn on Confirm discards in Settings for an extra check. Tap once to raise the tile, then again to discard it.',
    ],
  },
  {
    id: 'waits',
    title: 'Seeing your waits',
    body: [
      'Hover over a tile in your hand to see what you would be waiting on if you discarded it. This helps when you are close to ready and choosing between discards.',
      'Once your hand is ready, a card above your name shows the tiles that would complete it and how many of each you have not yet seen. It stays there between turns.',
      'Both tell you when a tile that completes your hand would still not be a win, and why: no yaku or furiten in Riichi, too few faan in Hong Kong, the wrong kind of hand in Shanghai, a tile of your missing suit in Sichuan. A wait marked “self-draw” wins only if you draw the tile yourself.',
      'These are hints, and can be turned off in Settings.',
    ],
  },
  {
    id: 'discards',
    title: 'Reading the discards',
    body: [
      'A shaded discard was drawn and thrown straight back, so it says little about the hand. An unshaded one came out of the hand: the player kept the tile they drew instead. A run of shaded discards often means the hand is close to ready, or already there.',
      'After declaring riichi, or revealing a hand in Xiangyang Kawuxing, a player may no longer change their hand, so every discard that follows is shaded.',
      'Hover over a discard, or tap it, and its card says which it was. You can turn the shading off in Settings.',
    ],
  },
  {
    id: 'calls',
    title: 'Calls and wins',
    body: [
      'When you can call a discard or win on it, buttons appear for each choice, along with Pass. If there is more than one way to make a call, you choose which tiles to use.',
      'On your own turn, buttons also appear when you can win by self-draw, declare a kong, declare riichi or reveal a ready hand. The app only offers choices the rules allow.',
      'Unless you turn on Auto-win, a win is never taken for you: when a tile completes your hand, a red Win button appears with a note saying so, and you choose whether to take it. Declining is allowed, but in Riichi and Sichuan letting a winning tile pass has a cost: furiten, explained in those rules.',
      'When another player wins, their seat is stamped, a line beside the table says who won, on whose tile, and what it cost you, and the result sheet follows. In Sichuan the same line appears for each win while the hand plays on, and for each kong payment.',
      'The result sheet lays the winning hand out in the sets it was scored as, then the pair, with the winning tile outlined in the set it completed. Called sets and bonus tiles follow.',
      'In a timed game, if your time runs out while a win is on offer, the win is taken for you. Otherwise the house discards the tile you drew, or passes.',
    ],
  },
  {
    id: 'auto',
    title: 'Automatic play',
    body: [
      'Three switches in the corner of the table handle routine moves. Auto-win takes any win as soon as it is offered. No calls passes on every chow, pung and kong without asking, but never on a win. Auto-discard throws back each tile you draw, stops when you could win, and turns itself off at the end of the hand.',
      'After you declare riichi, tiles you draw that cannot win are thrown back for you, since the rules allow nothing else. You can still choose an available concealed kan or North extraction. The same happens once you have revealed your hand, and a kong is still yours to choose. Auto-discard pauses when a North extraction or joker exchange is available.',
    ],
  },
  {
    id: 'special-actions',
    title: 'American and three-player actions',
    body: [
      'Open Garden card to see the original patterns during American play. With hints or coaching on, the card highlights a possible match for your rack. In a timed room the clock keeps running.',
      'Select tiles to pass in the Charleston, or choose Suggest. The last pass each round lets you send fewer tiles and forward the balance unseen. Vote to continue or stop, then choose an offer across.',
      'An exposure button shows the tiles you contribute to the discard. Trade swaps the first tile pictured for a joker in the named player’s exposure. If the trade completes your hand, choose Mahjong.',
      'In Three-player Riichi, choose Kita to set North aside and draw a replacement. You may also keep it for a pair, set or Thirteen Orphans.',
    ],
  },
  {
    id: 'sichuan-setup',
    title: 'Sichuan setup',
    body: [
      'For exchange three, select three tiles of one suit and confirm. To choose your missing suit, pick one of the three suits; the app suggests the one you hold fewest of.',
    ],
  },
  {
    id: 'keyboard',
    title: 'Keyboard shortcuts',
    body: ['Everything can be played from the keyboard. Tab moves between buttons; these keys act directly.'],
    table: {
      head: ['Key', 'Action'],
      rows: [
        ['← and →', 'Move between the tiles in your hand'],
        ['Enter', 'Discard the selected tile, or go on to the next hand'],
        ['W', 'Win (ron, tsumo or hu) when you can'],
        ['P', 'Call pon / pung or the indicated American exposure'],
        ['B', 'Set North aside with Kita'],
        ['J', 'Exchange a matching tile for the indicated joker'],
        ['C', 'Call chi / chow (first option)'],
        ['A', 'Turn Auto-win on or off'],
        ['N', 'Turn No calls on or off'],
        ['D', 'Turn Auto-discard on or off'],
        ['K', 'Declare a kan / kong'],
        ['R', 'Declare riichi or reveal your hand, then choose the tile to discard'],
        ['Space or Esc', 'Pass on a call. When you could win instead, passing takes a click on Pass.'],
      ],
    },
  },
];

// ───────────────────────────── Sources ─────────────────────────────

export const SOURCES: { label: string; url: string }[] = [
  { label: 'Hong Kong Mahjong Association rules', url: 'https://www.hkmahjong.org/rules?lang=en' },
  { label: 'Mahjong International League on Bloody Mahjong', url: 'https://mahjong-mil.org/wp-content/uploads/2024/08/Brief_Introduction_to_Bloody_Mahjong-1.pdf' },
  { label: 'Shanghai table rules (Pook)', url: 'https://www.pook.com/games/shmaj.html' },
  { label: 'Taiwanese scoring variations (Mahjong Wiki)', url: 'https://mahjong.wikidot.com/rules%3Ataiwanese-scoring' },
  { label: 'Guangdong Push Down (Mahjong Pros)', url: 'https://mahjongpros.com/blogs/how-to-play/beginners-guide-to-guangdong-push-down-and-win-mahjong' },
  { label: 'Kawuxing (Maigoo, Chinese)', url: 'https://m.maigoo.com/citiao/281441.html' },
  { label: 'Hangzhou mahjong (hi8, Chinese)', url: 'https://hi8.com/g/hangzhoumajiang' },
  { label: 'Wuhan mahjong (Xiaomi game guides, Chinese)', url: 'https://game.xiaomi.com/viewpoint/1347096638_1617088150362_13' },
  { label: 'Zung Jung v3.3 by Alan Kwan', url: 'https://www.zj-mahjong.info/zj33_rules_eng.html' },
  { label: 'American play and the Charleston (Yellow Mountain Imports)', url: 'https://www.ymimports.com/pages/how-to-play-american-mahjong' },
  { label: 'Xiangyang Kawuxing (Maigoo, Chinese)', url: 'https://m.maigoo.com/citiao/281441.html' },
  { label: 'Three-player Riichi (Tenhou, Japanese)', url: 'https://tenhou.net/man/' },
  { label: 'Mahjong Competition Rules (World Mahjong Organization)', url: 'https://www.mindmahjong.com/adobe/MCR2021.pdf' },
  { label: 'Chinese Classical (Four Winds)', url: 'https://www.4windsmj.com/kb/rules/chinese_classical/rules05.htm' },
  { label: 'Japanese mahjong (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Japanese_mahjong' },
  { label: 'Hong Kong mahjong scoring rules (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Hong_Kong_mahjong_scoring_rules' },
  { label: 'Scoring in mahjong (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Scoring_in_Mahjong' },
  { label: 'Mahjong (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Mahjong' },
];
