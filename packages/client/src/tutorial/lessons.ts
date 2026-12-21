/**
 * The lessons. Each is one hand dealt from a planned wall: you are seat 0 and the dealer, Master
 * Crane sits on your right, Elder Tortoise across and Strategist Owl on your left. The others throw
 * away what they draw, so their discards are the `draws` below, in turn order.
 *
 * Every lesson is played to the end by test/tutorial.test.ts; run `bun packages/client/test/drive.ts
 * <id>` to watch one.
 */
import type { Lesson, Track } from './types.ts';

const BASIC = { variant: 'hk', opts: { minFaan: 0, length: 'east' } } as const;

export const LESSONS: Lesson[] = [
  // ───────────────────────────── the basics ─────────────────────────────
  {
    id: 'basics-1',
    track: 'basics',
    title: 'Tiles, turns and a winning hand',
    blurb: 'Learn the suits, draw and discard, then complete your first hand.',
    config: BASIC,
    seed: 'lesson-basics-1',
    wall: {
      hands: ['123m456p78s234s9p4z'],
      draws: ['5z', '3z', '9m', '7z', '9p', '8m', '1s', '6z', '1p', '2p', '5m', '1z', '6s'],
    },
    beats: [
      {
        say: 'Welcome to the table. You sit at the bottom. Master Crane is on your right, Elder Tortoise across from you and Strategist Owl on your left.',
        expect: { do: 'next' },
        point: 'plates',
      },
      {
        say: 'Most tiles belong to one of three suits, numbered 1 to 9: characters [123456789m], dots [123456789p] and bamboo [123456789s].',
        expect: { do: 'next' },
      },
      {
        say: 'The rest are honors: four winds [1234z] and three dragons [567z]. Hover over any tile, or tap it, to see its name.',
        expect: { do: 'next' },
      },
      {
        say: 'To win, you complete a hand of four sets and a pair. A set is a run of three in one suit, like [345p], or three of a kind, like [777s]. For example: [123m 456p 789s 111z 55s]',
        expect: { do: 'next' },
      },
      {
        say: 'Each turn you draw a tile, then discard one. As the dealer you start with 14 tiles, so you discard first. The North wind [4z] fits no set: click it to discard it.',
        expect: { do: 'discard', tile: '4z' },
      },
      {
        say: 'Your discard lies in front of you, face up. Play passes counterclockwise: Master Crane, then Elder Tortoise, then Strategist Owl, then you again. Watch them draw and discard.',
        expect: { do: 'next' },
      },
      {
        when: 'turn',
        say: 'Your turn. You drew a [9p], which pairs with the one you held: every hand needs exactly one pair. The White dragon [5z] is no use to you: discard it.',
        expect: { do: 'discard', tile: '5z' },
      },
      {
        say: 'Look at your hand: [123m], [456p] and [234s] are sets, [99p] is your pair, and [78s] needs a [6s] or a [9s] to become a run. One tile away from winning is called being ready.',
        expect: { do: 'next' },
      },
      {
        when: 'turn',
        say: 'You drew a [1p]. It does not help: discard it.',
        expect: { do: 'discard', tile: '1p' },
      },
      {
        when: 'turn',
        say: 'You drew a [6s]: [678s] completes your hand. Press Self-drawn to declare the win.',
        expect: { do: 'tsumo' },
        point: 'actions',
      },
    ],
    done: 'You won your first hand: four sets and a pair, completed with your own draw. Next, taking other players’ discards.',
  },
  {
    id: 'basics-2',
    track: 'basics',
    title: 'Pung, chow and claiming discards',
    blurb: 'Claim a discard to finish a set or win the hand.',
    config: BASIC,
    seed: 'lesson-basics-2',
    wall: {
      hands: ['123m678p5p9m45s1s77z'],
      draws: ['2z', '3z', '7z', /* you pung */ '8m', '1p', '3s', /* you chow */ '5p'],
    },
    beats: [
      {
        say: 'A discard is not always gone for good. You may take one to complete a set: three of a kind is a pung and a run is a chow. You may also take the tile that completes your hand.',
        expect: { do: 'next' },
      },
      {
        say: 'You are the dealer again. Discard the South wind [2z].',
        expect: { do: 'discard', tile: '2z' },
      },
      {
        when: 'claim',
        on: '7z',
        say: 'Elder Tortoise discarded a Red dragon [7z]. You hold two, so you can take it for a pung. Press Pung.',
        expect: { do: 'pon' },
        point: 'actions',
      },
      {
        say: 'The pung goes face up beside your hand: an exposed set that everyone can see. Claiming skips anyone in between, so it is your turn now, without a draw.',
        expect: { do: 'next' },
      },
      {
        say: 'Finish your turn with a discard: the [1s] is on its own.',
        expect: { do: 'discard', tile: '1s' },
      },
      {
        when: 'claim',
        on: '3s',
        say: 'Strategist Owl, on your left, discarded a [3s]. With your [45s] it makes the run [345s]. You can only take a run from the player on your left. Press Chow.',
        expect: { do: 'chi' },
        point: 'actions',
      },
      {
        say: 'Discard the [9m]. Now [123m] and [678p] are complete, and your [5p] needs one more [5p] to make the pair.',
        expect: { do: 'discard', tile: '9m' },
      },
      {
        when: 'claim',
        on: '5p',
        say: 'Master Crane discarded a [5p]: it completes your hand, and you may win on anyone’s discard. Press Win.',
        expect: { do: 'ron' },
        point: 'actions',
      },
    ],
    done: 'That was a win on a discard. In most rules the player who threw the winning tile pays the largest share.',
  },
  {
    id: 'basics-3',
    track: 'basics',
    title: 'Kongs',
    blurb: 'Declare four of a kind and draw a replacement tile.',
    config: BASIC,
    seed: 'lesson-basics-3',
    wall: {
      hands: ['222p888s456m789m7p'],
      draws: ['2p', '1z', '8s'],
      tail: '3z7p',
    },
    beats: [
      {
        say: 'Four of a kind is a kong. It counts as one set, but it uses an extra tile, so you take a replacement from the back of the wall to keep your hand the right size.',
        expect: { do: 'next' },
      },
      {
        say: 'You hold three [2p] and drew the fourth. Press Kong to lay them down as a concealed kong.',
        expect: { do: 'kan' },
        show: '2p',
        point: 'actions',
      },
      {
        say: 'A concealed kong lies with its two end tiles face down. Your replacement tile came from the back of the wall: a [3z].',
        expect: { do: 'next' },
      },
      {
        say: 'The [3z] is no use. Discard it, and you are ready: your [7p] waits for a second one to make the pair.',
        expect: { do: 'discard', tile: '3z' },
      },
      {
        when: 'claim',
        on: '8s',
        say: 'Elder Tortoise discarded an [8s], and you hold the other three. Claiming a discard to make four is an exposed kong. Press Kong.',
        expect: { do: 'kan' },
        point: 'actions',
      },
      {
        when: 'turn',
        say: 'Your replacement tile is a [7p], your winning tile. Winning on a kong’s replacement scores a bonus. Press Self-drawn.',
        expect: { do: 'tsumo' },
        point: 'actions',
      },
    ],
    done: 'That completes the basics. Each style builds on them with its own scoring and twists: pick the rules you want to play next.',
  },

  // ───────────────────────────── riichi ─────────────────────────────
  {
    id: 'riichi-1',
    track: 'riichi',
    title: 'Yaku, dora and riichi',
    blurb: 'Why a riichi hand needs a yaku, what dora are, and how to declare riichi.',
    config: { variant: 'riichi', opts: { length: 'east' } },
    seed: 'lesson-riichi-1',
    wall: {
      hands: ['234m678m5p456s78s4z'],
      draws: ['9m', '1s', '2m', '6z', '0p', '9s'],
      dora: '4p',
    },
    beats: [
      {
        say: 'Riichi is the Japanese game. Tiles and turns work the same way, with one big difference: a winning hand also needs a yaku, a scoring pattern. Without a yaku you cannot win at all.',
        expect: { do: 'next' },
      },
      {
        say: 'The tile turned face up on the wall is the dora indicator. The next tile in order is the dora: here [4p] points to [5p]. Each dora in a winning hand adds one han.',
        expect: { do: 'next' },
        point: 'dora',
      },
      {
        say: 'You drew a [9m]. Discard the North wind [4z]: it is neither your seat wind nor the round wind, so it is worth nothing to you.',
        expect: { do: 'discard', tile: '4z' },
      },
      {
        when: 'turn',
        say: 'You drew a red five [0p]. With your [5p] that is a pair of dora, and red fives count as an extra dora. Discarding [9m] makes you ready, waiting on [6s] or [9s]. Declare riichi: press Riichi, then discard the [9m].',
        expect: { do: 'riichi', tile: '9m' },
        point: 'actions',
      },
      {
        say: 'Riichi costs a 1,000-point stick and locks your hand: from now on you discard whatever you draw, unless it wins. In return, riichi is itself a yaku, worth one han, so a closed hand that declares it can always win.',
        expect: { do: 'next' },
      },
      {
        when: 'claim',
        on: '9s',
        say: 'Master Crane discarded a [9s], one of your winning tiles. Press Ron to win on it.',
        expect: { do: 'ron' },
        point: 'actions',
      },
    ],
    done: 'Riichi, ippatsu (a win within one go-around of declaring) and dora. When a riichi hand wins, the tiles under the dora indicators are turned over too: those are ura dora, more han if you are lucky.',
  },
  {
    id: 'riichi-2',
    track: 'riichi',
    title: 'Calling and furiten',
    blurb: 'Open hands still need a yaku, and your own discards can stop a win.',
    config: { variant: 'riichi', opts: { length: 'east' } },
    seed: 'lesson-riichi-2',
    wall: {
      hands: ['77z234m567p99m34s1p'],
      draws: ['5s', '1z', '7z', /* you pon */ '2s', '9p', '3z', '5s'],
    },
    beats: [
      {
        say: 'You can pon, chi and kan in riichi too. A call opens your hand, so you can no longer declare riichi, and the hand needs another yaku. The easiest is a set of dragons, or of your seat wind or the round wind.',
        expect: { do: 'next' },
      },
      {
        say: 'For this lesson, discard the [5s] you drew and keep the [1p]. It will matter later.',
        expect: { do: 'discard', tile: '5s' },
      },
      {
        when: 'claim',
        on: '7z',
        say: 'Elder Tortoise discarded a Red dragon [7z]. A pon of dragons is a yaku by itself. Press Pon.',
        expect: { do: 'pon' },
        point: 'actions',
      },
      {
        say: 'Your hand is open now, and the dragons give it a yaku. Discard the [1p].',
        expect: { do: 'discard', tile: '1p' },
      },
      {
        say: 'You are ready: [34s] waits on [2s] or [5s]. But there is a [5s] among your own discards. If your discards include any of your winning tiles you are furiten: you cannot win on another player’s discard, only on a tile you draw yourself.',
        expect: { do: 'next' },
      },
      {
        when: 'turn',
        say: 'Master Crane discarded a [2s] and no Ron button appeared: that was furiten. But you just drew a [5s], and a self-draw always counts. Press Tsumo.',
        expect: { do: 'tsumo' },
        point: 'actions',
      },
    ],
    done: 'An open hand with a yaku, won despite furiten. Before counting on someone else’s discard, check that none of your winning tiles are in your own discards.',
  },

  // ───────────────────────────── hong kong ─────────────────────────────
  {
    id: 'hk-1',
    track: 'hk',
    title: 'Flowers and faan',
    blurb: 'Bonus tiles, faan, and building a hand that is worth enough to win.',
    config: { variant: 'hk', opts: { length: 'east' } },
    seed: 'lesson-hk-1',
    wall: {
      hands: ['1f123s456s78s66z55z'],
      draws: ['2p', '6z', /* you pung */ '3m', '8p', '4m', '1y'],
      tail: '9m9s',
    },
    beats: [
      {
        say: 'Hong Kong rules add eight bonus tiles: the flowers [1234f] and the seasons [1234y]. They never form part of a hand. You were dealt the Plum [1f]: it was set aside, and you drew a replacement from the back of the wall.',
        expect: { do: 'next' },
      },
      {
        say: 'Hands are scored in faan, and this table needs at least 3 faan to win. Bonus tiles can help: as East you own flower 1 and season 1, worth a faan each.',
        expect: { do: 'next' },
      },
      {
        say: 'Your hand is bamboo plus honors. One suit with honors is a Mixed One Suit, worth 3 faan on its own. Discard the [9m] from the characters suit.',
        expect: { do: 'discard', tile: '9m' },
      },
      {
        when: 'claim',
        on: '6z',
        say: 'Master Crane discarded a Green dragon [6z]. A pung of dragons adds a faan. Press Pung.',
        expect: { do: 'pon' },
        point: 'actions',
      },
      {
        say: 'Now discard the [2p], your last tile from another suit. You are ready: [78s] waits on [6s] or [9s].',
        expect: { do: 'discard', tile: '2p' },
      },
      {
        when: 'turn',
        say: 'You drew Spring [1y], your own season. It went to the side, and its replacement is a [9s], your winning tile. Press Self-drawn.',
        expect: { do: 'tsumo' },
        point: 'actions',
      },
    ],
    done: 'Your flower and season both matched your seat. Drawing the winning tile as a replacement earned another faan on top of the self-draw.',
  },

  // ───────────────────────────── sichuan ─────────────────────────────
  {
    id: 'sichuan-1',
    track: 'sichuan',
    title: 'Exchange, missing suit and bloody battle',
    blurb: 'Three suits only, a suit you must give up, and a hand that plays on after a win.',
    config: { variant: 'sichuan', opts: {} },
    seed: 'lesson-sichuan-1',
    wall: {
      // The bots pass 1-2-3 of bamboo: with the 4 you draw that leaves you [1234s][78s], one tile
      // short of ready, so nothing you are not told about can complete the hand.
      hands: ['1m234m555m78s148p9p', '123s', '123s', '123s'],
      draws: ['4s', '6m', '7m', '8m', '1m', '9m', '9m', '1s', '6s'],
    },
    bots: { 1: { exchange: '123s' }, 2: { exchange: '123s' }, 3: { exchange: '123s' } },
    beats: [
      {
        say: 'Sichuan uses only the three suits: no honors, no bonus tiles. You may pung and kong, but never chow.',
        expect: { do: 'next' },
      },
      {
        when: 'setup',
        say: 'First, every player passes three tiles of one suit to another player. Your dots are weakest: choose the [1p], [4p] and [8p], then confirm.',
        expect: { do: 'exchange', tiles: '148p' },
      },
      {
        when: 'setup',
        say: 'You were passed [123s] in return. Next, each player names a missing suit: one suit they will get rid of entirely, because a winning hand may hold only two suits. Choose dots.',
        expect: { do: 'dingque', suit: 1 },
      },
      {
        when: 'turn',
        say: 'Tiles of your missing suit must go before anything else, so the [9p] is the only tile you may discard. Discard it.',
        expect: { do: 'discard', tile: '9p' },
      },
      {
        when: 'turn',
        say: 'You drew a [1m]: that is your pair. Discard the [1s] and you are ready, waiting on [6s] or [9s].',
        expect: { do: 'discard', tile: '1s' },
      },
      {
        when: 'turn',
        say: 'You drew a [6s], completing your hand. Press Self-drawn hu.',
        expect: { do: 'tsumo' },
        point: 'actions',
      },
    ],
    done: 'In Sichuan the hand does not stop at the first win. The other three play on until three players have won or the wall runs out: this is the bloody battle (血战到底).',
  },

  // ───────────────────────────── shanghai ─────────────────────────────
  {
    id: 'shanghai-1',
    track: 'shanghai',
    title: 'Flowers and the fence',
    blurb: 'Which hands may win, how flowers are counted, and the limit on a hand.',
    config: { variant: 'shanghai', opts: { length: 'east' } },
    seed: 'lesson-shanghai-1',
    wall: {
      hands: ['2f222m888p33s99s55z'],
      draws: ['4m', '5z', /* you pung */ '1m', '7m', '3s'],
      tail: '7p',
    },
    beats: [
      {
        say: 'In Shanghai not every complete hand may win. At this table a win must be a flush (one suit, alone or with honors), All Pungs, or Seven Pairs.',
        expect: { do: 'next' },
      },
      {
        say: 'You were dealt a bonus tile [2f]. In Shanghai every bonus tile counts one flower, a scoring point, whichever seat it belongs to.',
        expect: { do: 'next' },
      },
      {
        say: 'You are building All Pungs: [222m] and [888p] are done, with pairs of [3s], [9s] and White dragons [5z]. Discard the [7p].',
        expect: { do: 'discard', tile: '7p' },
      },
      {
        when: 'claim',
        on: '5z',
        say: 'Master Crane discarded a White dragon [5z]. Pung it: a pung of honors adds a flower too.',
        expect: { do: 'pon' },
        point: 'actions',
      },
      {
        say: 'Discard the [4m]. You are ready: a [3s] or a [9s] would make your fourth pung.',
        expect: { do: 'discard', tile: '4m' },
      },
      {
        when: 'claim',
        on: '3s',
        say: 'Strategist Owl discarded a [3s]. Win on it!',
        expect: { do: 'ron' },
        point: 'actions',
      },
    ],
    done: 'Flowers are added up, with a base of two at this table, and each fan doubles them (All Pungs is a fan). The total is capped by the fence: 100 points here.',
  },
];

export const TRACKS: { id: Track; name: string; blurb: string }[] = [
  { id: 'basics', name: 'The basics', blurb: 'Start here. Played with simple Hong Kong rules, where any complete hand wins.' },
  { id: 'riichi', name: 'Riichi', blurb: 'The Japanese game of yaku and dora.' },
  { id: 'hk', name: 'Hong Kong Old Style', blurb: 'Faan scoring and bonus tiles.' },
  { id: 'sichuan', name: 'Sichuan', blurb: 'Three suits, a missing suit, and play to the last.' },
  { id: 'shanghai', name: 'Shanghai', blurb: 'Flowers, fan and the fence.' },
];

export function lessonById(id: string): Lesson | undefined {
  return LESSONS.find((l) => l.id === id);
}

/** The lesson after `id` in the list, if any. */
export function nextLesson(id: string): Lesson | undefined {
  const i = LESSONS.findIndex((l) => l.id === id);
  return i >= 0 ? LESSONS[i + 1] : undefined;
}
