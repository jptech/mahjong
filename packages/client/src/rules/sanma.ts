/** The three-player Japanese table. Share the yaku and fu reference with four-player Riichi. */
import type { ScoringItem, VariantGuide } from './content.ts';

// Redraw examples that use the missing Characters and spell out the different timing rules.
const changes: Record<string, Partial<ScoringItem>> = {
  Ippatsu: { description: 'Win after declaring Riichi and before your next discard. A call, completed Kan or completed Kita cancels this chance.' },
  Pinfu: {
    description: 'Four sequences and a pair worth zero fu, won on a two-sided wait like [34p] waiting on [2p] or [5p].',
    example: '99m234567p234789s',
  },
  'Pure Double Sequence': { description: 'Two identical sequences in one suit, like [223344p].', example: '112233456p78999s' },
  'All Simples': { example: '23455678p345678s' },
  'White Dragon': { example: '123456p78999s555z' },
  'Green Dragon': { example: '123456p78999s666z' },
  'Red Dragon': { example: '123456p78999s777z' },
  'Seat Wind': { example: '123456p78999s222z' },
  'Prevalent Wind': {
    description: 'A Pon or Kan of the round wind. If it is also your seat wind, the set scores 2 han.',
    example: '123456p78999s111z',
  },
  'After a Kan': { name: 'Replacement draw', description: 'Win by self-draw on the replacement tile after your own Kan or Kita.' },
  'Double Riichi': { description: 'Declare on your first discard before any call, Kan or Kita. Replaces Riichi.' },
  'Pure Straight': { description: 'The sequences 1–2–3, 4–5–6 and 7–8–9 in Dots or Bamboo.', example: '123456789p23455s' },
  'Half Outside Hand': { example: '123789p999s11777z' },
  'All Triplets': { example: '111m555p888s11777z' },
  'Three Concealed Triplets': { example: '111m555p234888s11z' },
  'Triple Triplets': { description: 'Triplets or kans of 1s in all three suits, or of 9s in all three.', example: '111m111p111567s33z' },
  'Little Three Dragons': { example: '123p456s55566677z' },
  'Half Flush': { example: '12334578999p777z' },
  'Terminals in All Sets': { example: '123789p11123s999m' },
  'Twice Pure Double Sequence': { example: '223344p556677s11m' },
  'Blessing of Man': { description: 'A non-dealer wins on a discard before their first discard, with no calls, kans or Kita. Off by default. Optional mangan floor or yakuman.' },
  'Big Three Dragons': { example: '123p55s555666777z' },
  'Little Four Winds': { example: '123p11122233344z' },
  'Big Four Winds': { example: '55p111222333444z' },
  'Nine Gates': { description: 'A closed [1112345678999p] plus any Dot, or the same pattern in Bamboo.', example: '11122345678999p' },
  'True Nine Gates': { example: '11122345678999p' },
  'Blessing of Earth': { description: 'A non-dealer wins on their first draw, before any call, Kan or Kita.' },
  'Red Five': { description: 'Each red five [0p] or [0s] adds one han. Both are in play by default.', example: '234406p78999s555z' },
};

const north: ScoringItem = {
  name: 'North bonus', native: '抜きドラ', value: '1 han each',
  description: 'Each North you set aside with Kita adds one han to a hand with a yaku. West indicators can earn you more.',
};

export function sanmaGuide(riichi: VariantGuide): VariantGuide {
  const reference = (id: string) => riichi.sections.find((s) => s.id === id)!;
  return {
    id: 'sanma',
    name: 'Three-player Riichi',
    native: '三人麻雀',
    summary: 'Sanma is a fast Japanese game for three. With most of the Characters removed, flushes and pairs come together quickly. A North can buy an extra draw, but sometimes it is the pair your hand needs.',
    facts: [
      'Three seats, East, South and West',
      '108 tiles, including only [19m] in Characters',
      'Build your own sequences. You can call Pon and Kan.',
      'Kita sets aside [4z] for a bonus and a replacement draw.',
      'Every win needs a yaku.',
      'Start at 35,000 and aim for 40,000 by default.',
    ],
    sections: [
      {
        id: 'hand-flow', title: 'Three seats and a shorter wall',
        body: [
          'Keep all the Dots, Bamboo, winds and dragons. Only [19m] remain in Characters. Each tile has four copies. Set aside an 18-tile dead wall with space for eight replacement draws.',
          'Each player gets 13 tiles and East takes the first draw. There are now 50 live draws. Discard one tile, then South plays, then West, then East again.',
          'Win with four sets and a pair, Seven Pairs or Thirteen Orphans. You need a yaku, a scoring pattern listed below. Tsumo wins on your own draw. Ron wins on a discard.',
        ],
      },
      {
        id: 'kita', title: 'Set North aside with Kita (抜きドラ)',
        body: [
          'After drawing, choose Kita to put [4z] face up beside your hand and draw a replacement from the reserve. The live wall shrinks by one. You can do it again if you have another North and a live tile remains.',
          'Your hand stays closed if it was closed. Each North set aside adds one bonus han after you have a yaku. Winning on the replacement earns a yaku of its own. Kita reveals no extra indicator.',
          'An opponent waiting on North can call Ron on your Kita. They need a legal win without the Robbing a Kan yaku. If nobody wins, Kita cancels Ippatsu and ends the uninterrupted first turn for everyone.',
          'Keeping North is legal too. It is a guest wind. A pair of Norths gives no fu, and a triplet gives no wind yaku. Keep one for Thirteen Orphans. Setting one aside never puts it in your discards.',
        ],
      },
      {
        id: 'calls', title: 'Pon, Kan and winning claims',
        body: [
          'There is no Chi. Make sequences by drawing the tiles yourself, or finish one with Ron. You may call Pon with a pair or Kan with three matching tiles on either opponent’s discard.',
          'After Pon, discard a different kind of tile. You cannot take Kita until you draw. Pon and an exposed Kan open your hand. Declaring four of a kind from your own hand keeps a closed hand closed.',
          'A Kan gives a replacement draw and an extra dora indicator. Adding to a Pon can be robbed for Ron. Only Thirteen Orphans can rob a concealed Kan. After four kans no more are allowed.',
          'Ron has priority. Both opponents can win on the same tile. With head bump enabled, only the first winner in turn order collects.',
        ],
      },
      {
        id: 'riichi', title: 'Declare Riichi (立直)',
        body: [
          'With a closed hand one tile from completion, at least 1,000 points and three live tiles remaining, declare Riichi as you discard. If nobody wins on it, you pay a 1,000-point deposit and lock your hand for a yaku.',
          'From then on discard the tile just drawn unless you win, take Kita on that new North, or declare a concealed Kan using the draw that preserves your waits and hand structure.',
          'Win before your next discard for Ippatsu if no call, Kan or Kita intervened. Winning on the very Kan or Kita being declared still qualifies.',
        ],
      },
      {
        id: 'furiten', title: 'Furiten (振聴)',
        body: [
          'If any current wait is among your discards, including tiles others called, you cannot Ron on any wait. For example, discarding [2s] blocks Ron on both [2s] and [5s] when you have [34s]. You can still win by Tsumo.',
          'Letting a completing discard go by blocks Ron until your next draw or call, even if you had no yaku. Passing a legal win on a Kan or Kita also does this. After Riichi, passing a win blocks Ron for the rest of the hand.',
        ],
      },
      {
        id: 'dora', title: 'Reading the indicators',
        body: [
          'Each indicator points to the next tile. In Characters [1m] points to [9m] and [9m] to [1m]. In Dots and Bamboo the 9 points to the 1. Winds cycle [1234z] and dragons cycle [567z].',
          'A West [3z] indicator makes every North a dora. A North you set aside now earns two han, one for Kita and one for dora. Multiple indicators stack. A North kept in your hand gets just the indicator bonus.',
          'A Riichi win also counts the indicators underneath the visible ones. The two red fives [0p] and [0s] add one han each by default. None of these bonuses supply a yaku.',
        ],
      },
      reference('fu'),
      {
        id: 'points', title: 'Points and tsumo loss',
        body: [
          'Below mangan, start with 4 × fu and double for every han. On Ron the discarder pays 4 × this base, or 6 × if the dealer wins. Round each payment up to a multiple of 100.',
          'On Tsumo, a dealer winner collects twice the base from each opponent. A non-dealer collects twice the base from the dealer and once from the other player. Nobody covers the absent fourth payment. This is tsumo loss.',
          'For example, a non-dealer with 4 han 20 fu has a base of 1,280. The two opponents pay 2,600 and 1,300 for a total of 3,900. At mangan they pay 4,000 and 2,000.',
        ],
      },
      reference('limits'),
      reference('liability'),
      {
        id: 'exhaustive-draw', title: 'Draws and repeats',
        body: [
          'At an exhaustive draw, ready players show their hands. Any complete wait counts, even without a yaku. One ready player collects 1,000 from each opponent. Two ready players each collect 1,000 from the third. If everyone or nobody is ready, no points move.',
          'Discard only terminals and honors with none called and you earn Nagashi Mangan, paid as a mangan self-draw instead of ready-hand payments. This option starts on.',
          'With abortive draws on, nine different terminals and honors on your first draw before any call allow a restart. Four kans by more than one player also restart the hand unless someone wins on the replacement or next discard. Three matching wind discards and three Riichi declarations do not stop play.',
          'East repeats after winning, finishing ready at an exhaustive draw or an abortive draw. Each draw or dealer win adds a honba. Otherwise the counter resets. Each honba adds 200 to Ron or 100 from each opponent on Tsumo. Both winners on double Ron collect it.',
          'The next winner collects all Riichi deposits. On double Ron the nearer winner in turn order gets the deposits.',
        ],
      },
      {
        id: 'game-end', title: 'Three deals per round',
        body: [
          'East 1, East 2 and East 3 give everyone the deal once, plus repeats. A standard match continues through South 3. You can also play East alone, or four or eight rounds of three deals. The no-red preset removes both red fives and uses +20 / 0 / −20 placement bonuses.',
          'By default, going below zero ends play. On the final deal, a dealer who wins or finishes ready and leads outright at the target can finish immediately. If nobody reaches the target, play one more wind, stopping as soon as anyone qualifies. Matches of four rounds or more have no extra wind.',
          'Ties favor the earlier seat starting from the first dealer. The leader takes leftover deposits. Subtract the target from your points, divide by 1,000 and add the placement bonus (uma). First place also gets three times the difference between target and starting points, divided by 1,000. With 70,000 or 100,000 points to start, the target is the starting stack and there is no such bonus.',
          'At the defaults the uma is +15 / 0 / −15 and first place gets another 15. Finishing with 45,000 / 35,000 / 25,000 points gives +35 / −5 / −30.',
        ],
      },
    ],
    scoring: riichi.scoring.map((group) => ({
      ...group,
      ...(group.title.startsWith('Yakuman') ? { intro: 'Each yakuman pays a full limit. Different yakuman add up. Double yakuman are on by default.' } : {}),
      items: group.items.flatMap((item) => {
        if (item.name === 'Mixed Triple Sequence') return [];
        if (item.name === 'Dora') return [north, item];
        return [{ ...item, ...changes[item.name] }];
      }),
    })),
    houseRules: [
      'This table uses Japanese Sanma with optional North extraction, a replacement reserve and tsumo loss. Other three-player tables may treat North as a value wind or split the missing payment.',
      'Open All Simples, counted yakuman at 13 han, double yakuman, double Ron and dealer repeats are standard here. Rounding up to mangan and Blessing of Man start off.',
    ],
  };
}
