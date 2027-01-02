/**
 * The lessons. Each is one hand dealt from a planned wall: you are seat 0 and the dealer, Master
 * Crane plays next, then Elder Tortoise and, at four-player tables, Strategist Owl. The others throw
 * away what they draw, so their discards are the `draws` below, in turn order.
 *
 * Every lesson is played to the end by test/tutorial.test.ts; run `bun packages/client/test/drive.ts
 * <id>` to watch one.
 */
import { BASIC, STRATEGY } from './strategy.ts';
import type { Lesson, Track } from './types.ts';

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
        say: 'Honors are the four winds [1234z] and three dragons [567z]. They can match identical tiles but never make runs. Flowers and seasons are bonus tiles at this table.',
        expect: { do: 'next' },
      },
      {
        say: 'We’ll build four sets and a pair. A set is a run of three in one suit, like [345p], or three identical tiles, like [777s]. Here’s a complete hand. [123m 456p 789s 111z 55s]',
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
        say: 'You drew [9p]. With the one you held, it makes the pair for this hand. Discard the lone White Dragon [5z].',
        expect: { do: 'discard', tile: '5z' },
      },
      {
        say: 'You hold the sets [123m 456p 234s] and the pair [99p]. Which tiles would make [78s] a run?',
        expect: {
          do: 'ask',
          answers: [
            { label: '[7s] or [8s]', say: 'Those would give you a pair beside a loose tile. A run is three numbers in a row.' },
            { label: '[9s] only', say: '[789s] is a run, but there’s another. Look at the number below 7 as well.' },
            { label: '[6s] or [9s]', right: true, say: '[678s] and [789s] are both runs, so either tile finishes your hand. Being one tile from winning is called being ready.' },
          ],
        },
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
        say: 'Finish your turn with a discard. This one is your choice: which tile isn’t helping?',
        expect: {
          do: 'decide',
          choices: [
            { move: { do: 'discard', tile: '1s9m' }, right: true, say: '[1s] and [9m] both stand alone, so either can go.' },
            { move: { do: 'discard', tile: '5p' }, say: '[5p] sits next to [678p], so it has more ways to be useful. Look for a tile with no neighbours.' },
            { move: { do: 'discard', tile: '45s' }, say: '[45s] is waiting for a [3s] or [6s] to become a run. Keep the two together.' },
          ],
          other: 'That breaks up a finished run. Look for a tile with no neighbours.',
        },
      },
      {
        when: 'claim',
        on: '3s',
        say: 'Strategist Owl, on your left, discarded a [3s]. With your [45s] it makes the run [345s]. You can only take a run from the player on your left. Press Chow.',
        expect: { do: 'chi' },
        point: 'actions',
      },
      {
        say: 'Discard the other loose tile. That leaves [5678p], and you’re ready: [5p] or [8p] gives you a run and a pair.',
        expect: { do: 'discard', tile: '1s9m' },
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
    done: 'That completes the basics. Next, learn to play well: which tile to throw, which waits to aim for and when to call.',
  },

  ...STRATEGY,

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
      ura: '1m',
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
        say: 'You drew [9m]. Discard the lone North [4z]. A set of North winds gives no wind yaku here because your seat and the round are both East.',
        expect: { do: 'discard', tile: '4z' },
      },
      {
        when: 'turn',
        say: 'You drew a red five [0p]. With your [5p] that is a pair of dora, and red fives count as an extra dora. Discarding [9m] makes you ready, waiting on [6s] or [9s]. Declare riichi: press Riichi, then discard the [9m].',
        expect: { do: 'riichi', tile: '9m' },
        point: 'actions',
      },
      {
        say: 'Declaring riichi costs a 1,000-point stick and gives you a yaku worth one han. Your hand is locked. Unless you win or can make a legal concealed kan, you must discard each new draw.',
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
    done: 'Winning in the first uninterrupted turn after declaring earned Ippatsu. Riichi also revealed the hidden indicator [1m]. It makes your [2m] an ura dora for one more han, bringing you to 7 han.',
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
        say: 'Claiming a discard for a pon, chi or kan opens your hand. You can no longer declare riichi, so you need another yaku. A set of dragons, your seat wind or the round wind will do.',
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
        say: 'Furiten blocked a win on Master Crane’s [2s]. You just drew [5s] yourself, and your Red Dragons give you a yaku. Press Tsumo.',
        expect: { do: 'tsumo' },
        point: 'actions',
      },
    ],
    done: 'An open hand with a yaku, won despite furiten. Before counting on someone else’s discard, check that none of your winning tiles are in your own discards.',
  },

  {
    id: 'riichi-3',
    track: 'riichi',
    title: 'When someone declares riichi',
    blurb: 'Find the tiles that cannot lose, then decide when to fight back.',
    config: { variant: 'riichi', opts: { length: 'east' } },
    seed: 'lesson-riichi-3',
    dealer: 1,
    wall: {
      hands: ['23m567m33p45s78p9s1p', null, '123m456p789p22z67s', null],
      draws: ['1z', '9s', '8p', '3z', '7z', /* riichi */ '9m', '7z', '4z', '1p', '3z', '6z', '4m', '4z', '1m', '2p', '6s', '9p'],
      dora: '9s',
    },
    bots: { 2: { riichi: '9m' } },
    beats: [
      { when: 'turn', say: 'A promising hand, two steps from ready. Discard the lone West [3z].', expect: { do: 'discard', tile: '3z' } },
      {
        when: 'turn',
        say: 'Tortoise declared riichi. They are ready and can’t change their hand. If you throw the tile they need, you alone pay for it.',
        expect: { do: 'next' },
      },
      {
        say: 'Remember furiten: you can’t win on a discard if one of your winning tiles is among your own discards. So anything Tortoise has thrown is safe against Tortoise.',
        expect: { do: 'next' },
      },
      {
        say: 'Which of your tiles is certain to be safe against Tortoise?',
        expect: {
          do: 'decide',
          choices: [
            { move: { do: 'discard', tile: '9s' }, right: true, say: 'Tortoise threw [9s] before the riichi, so it can’t lose to them. It was a loner too, so your hand is no worse off.' },
            { move: { do: 'discard', tile: '1p4z' }, say: 'Ends and honors are often safer, but nothing on the table rules this one out. Look at what Tortoise has thrown.' },
          ],
          other: 'Nothing on the table rules that one out. Look at what Tortoise has thrown.',
        },
      },
      {
        when: 'turn',
        say: 'A riichi player who lets a winning tile pass can’t win on any later discard. So whatever has been thrown since the riichi is safe too. Which of yours is certain now?',
        expect: {
          do: 'decide',
          choices: [
            { move: { do: 'discard', tile: '1p' }, right: true, say: 'Crane threw [1p] after the riichi and nothing happened. Safe again, and your hand is now one step from ready.' },
            { move: { do: 'discard', tile: '4z' }, say: 'Nobody has thrown a [4z] yet, so you can’t be sure. Look at what Crane threw.' },
          ],
          other: 'You can’t be sure of that one. Look at the latest discards, and at Crane’s in particular.',
        },
      },
      {
        when: 'turn',
        say: 'You drew [6s]. Meanwhile Crane threw [4z] and Tortoise let it go. You can fight back now. What’s your move?',
        expect: {
          do: 'decide',
          choices: [
            { move: { do: 'riichi', tile: '4z' }, right: true, say: 'A safe discard, and a two-sided wait on [6p] and [9p] with 8 unseen tiles. From now on you must throw what you draw, so declare only when the wait is worth it.' },
            { move: { do: 'discard', tile: '4z' }, say: 'The right tile. But a wait this good deserves more: riichi adds a han and a chance at ura dora. Press Riichi first.' },
          ],
          other: 'One safe discard makes you ready on two tiles. Find it, and press Riichi first.',
        },
      },
      {
        when: 'claim',
        on: '6p9p',
        say: 'Crane threw [9p], one of your winning tiles. Press Ron.',
        expect: { do: 'ron' },
        point: 'actions',
      },
    ],
    done: 'You gave Tortoise nothing, then fought back with a good wait, and you collect their riichi stick too. If your hand had stayed far from ready, you would have kept throwing safe tiles to the end.',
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
        say: 'Keep the Bamboo tiles and honors for Mixed One Suit, worth 3 faan on its own. The two other suits are in the way. Discard [9m] first.',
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
  {
    id: 'hk-2',
    track: 'hk',
    title: 'When to pass a chow',
    blurb: 'See why a complete hand can fall short of 3 faan, then win on your own draw.',
    config: { variant: 'hk', opts: { length: 'east', minFaan: 3, flowers: 'count' } },
    seed: 'lesson-hk-2',
    wall: {
      hands: ['111m456p789s99m23s'],
      draws: ['4z', '1z', '2z', '4s', '1s'],
    },
    beats: [
      {
        say: 'You have 1 faan for no bonus tiles and 1 for keeping your hand concealed. You need 3 to win. Discard North [4z] to wait on [1s] or [4s].',
        expect: { do: 'discard', tile: '4z' },
      },
      {
        when: 'claim',
        on: '4s',
        say: 'Owl’s [4s] would finish your run, but winning on a discard adds no faan, so you’d have only 2. You could still chow it. Call or pass?',
        expect: {
          do: 'decide',
          choices: [
            { move: { do: 'pass' }, right: true, say: 'Your hand stays concealed and keeps both faan. Drawing the last tile yourself adds the third.' },
            { move: { do: 'chi' }, say: 'A chow opens your hand, and the concealed faan goes with it. That leaves you further from 3 than before.' },
          ],
          other: 'Choose Chow or Pass.',
        },
      },
      {
        when: 'turn',
        say: 'You drew [1s] to complete [123s]. The self-draw adds your third faan. Press Self-drawn to win.',
        expect: { do: 'tsumo' },
        point: 'actions',
      },
    ],
    done: 'No Bonus Tiles, Concealed Hand and Self-Drawn scored 1 faan each. Before calling, count how many faan you can still earn with an open hand.',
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
        say: 'You received [123s]. Each player now names a missing suit to give up entirely. A winning hand may use either or both of the other suits. Choose Dots.',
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
        say: 'At this Shanghai table you need a flush (one suit, alone or with honors), All Pungs, Seven Pairs or a special limit hand to win.',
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
    done: 'Start with 2 base flowers. Add 1 for your bonus tile and 1 for the White Dragon pung. All Pungs doubles 4 to 8 points. The fence caps any win at 100 points here.',
  },
  {
    id: 'taiwan-1', track: 'taiwan', title: 'Make a fifth set',
    blurb: 'Build five sets and a pair, then count the dealer bonus.',
    config: { variant: 'taiwan', opts: { length: 'east' } }, seed: 'lesson-taiwan-1',
    wall: { hands: ['123555m456p234s77z11p'], draws: ['4z', '7z'] },
    beats: [
      { say: 'Taiwanese mahjong starts with 16 tiles. You have drawn one more as East. Count your four complete sets. Here you still need a fifth.', show: '123555m456p234s', expect: { do: 'next' } },
      { say: 'The fifth set can grow from a pair. Which tile do you throw?', expect: {
        do: 'decide',
        choices: [
          { move: { do: 'discard', tile: '4z' }, right: true, say: 'Now [77z] or [11p] can become your fifth set, and the other stays as the pair.' },
          { move: { do: 'discard', tile: '7z1p' }, say: 'You need a fifth set and a pair, so both pairs have a job to do. One tile has none.' },
        ],
        other: 'That breaks up a finished set. Look for a tile on its own.',
      } },
      { when: 'claim', on: '7z', say: 'That Red dragon [7z] makes the fifth set. The [11p] stay as your pair. Take the win.', point: 'actions', expect: { do: 'ron' } },
    ],
    done: 'The base is 3. Your concealed hand and dragon pung add 1 tai each. As East you collect 1 extra from the discarder, for 6 in all.',
  },
  {
    id: 'guangdong-1', track: 'guangdong', title: 'A kong pays immediately',
    blurb: 'Use a kong to earn points and draw your winning tile.',
    config: { variant: 'guangdong', opts: {} }, seed: 'lesson-guangdong-1',
    wall: { hands: ['234m456s777p34p88s'], draws: ['7p'], tail: '5p' },
    beats: [
      { say: 'In Guangdong Push Down, a discard cannot win your hand. You can still call pungs and kongs. Look at your four [7p] tiles.', show: '7777p', expect: { do: 'next' } },
      { say: 'Declare a concealed kong. It earns 2 points from each opponent straight away, and you draw a replacement.', expect: { do: 'kan' }, point: 'actions' },
      { when: 'turn', say: 'Your replacement [5p] completes [345p]. This counts as a self-draw. Take the win.', expect: { do: 'tsumo' }, point: 'actions' },
    ],
    done: 'All Simples earns 1 point from each opponent. You collected 6 for the kong and 3 for winning, a gain of 9 points.',
  },
  {
    id: 'zungjung-1', track: 'zungjung', title: 'The same run in three suits',
    blurb: 'Combine patterns and see how a big hand is paid.',
    config: { variant: 'zungjung', opts: { length: 'east' } }, seed: 'lesson-zungjung-1',
    wall: { hands: ['123m123789p12s55s'], draws: ['1z', '3s'] },
    beats: [
      { say: 'Look for matching runs. You have [123m] and [123p]. A [3s] would give you the same run in all three suits, worth 35 points.', show: '123m123p12s', expect: { do: 'next' } },
      { say: 'Discard the single East [1z]. You can win with [3s], even when it comes from a player you cannot chow from.', expect: { do: 'discard', tile: '1z' } },
      { when: 'claim', on: '3s', say: 'Master Crane threw [3s]. Win now. A winning discard keeps your concealed bonus.', expect: { do: 'ron' }, point: 'actions' },
    ],
    done: 'Three Similar Chows earns 35. All Chows and Concealed Hand add 5 each. You get three times 45. Two players pay 25 each and Crane pays the other 85.',
  },
  {
    id: 'mcr-1', track: 'mcr', title: 'Eight before flowers',
    blurb: 'Turn a complete hand that falls short into a win with three matching chows.',
    config: { variant: 'mcr', opts: { length: 'east' } }, seed: 'lesson-mcr-1',
    wall: { hands: ['123456m123p24s55z'], draws: ['1f', '1s'], tail: '3s' },
    beats: [
      { say: 'Your flower brought [3s] as a replacement. You have four chows and a pair, but a win here needs eight fan before flowers.', show: '234s', expect: { do: 'next' } },
      { say: 'Your concealed self-draw earns 4. Matching [123m] and [123p], joining [123456m] and filling the gap in [24s] add 1 each. That makes only 7.', expect: { do: 'next' } },
      { say: 'Mixed Triple Chow, the same run in every suit, earns eight fan by itself. You have [123m] and [123p]. What do you throw?', expect: {
        do: 'decide',
        choices: [
          { move: { do: 'discard', tile: '4s' }, right: true, say: 'That leaves [23s]. A [1s] now gives you 123 in every suit.' },
          { move: { do: 'discard', tile: '23s' }, say: 'Keep [2s] and [3s]. The run you need is [123s].' },
          { move: { do: 'discard', tile: '5z' }, say: 'That’s your only pair. Look at the bamboo instead.' },
        ],
        other: 'You need that run. Look at the bamboo instead: which of [234s] doesn’t belong in 123?',
      } },
      { when: 'claim', on: '1s', say: 'Master Crane threw [1s]. Take the win. Your flower counts now that you cleared the minimum.', expect: { do: 'ron' }, point: 'actions' },
    ],
    done: 'Mixed Triple Chow earns 8, Concealed Hand adds 2 and Short Straight adds 1. With the flower that makes 12. Crane pays 20 and the others pay 8 each, a gain of 36.',
  },
  {
    id: 'mcr-2', track: 'mcr', title: 'A knitted straight',
    blurb: 'Build a pattern across all three suits and call a pung for the extra set.',
    config: { variant: 'mcr', opts: { length: 'east' } }, seed: 'lesson-mcr-2',
    wall: { hands: ['147m258p369s55z14z'], draws: ['2m', '5z', '8m', '7p', '2z', '1z'] },
    beats: [
      { say: 'Look for numbers three apart. You have [147m], [258p] and [369s]. Together they form a Knitted Straight worth 12 fan.', show: '147m258p369s', expect: { do: 'next' } },
      { say: 'Keep those nine tiles concealed. You still need a set and a pair. Discard [2m] and keep your honors.', expect: { do: 'discard', tile: '2m' } },
      { when: 'claim', on: '5z', say: 'You can call the extra set. Make a pung of White dragons [555z].', expect: { do: 'pon' }, point: 'actions' },
      { say: 'Discard North [4z] and wait for East [1z]. Using a wind, a dragon and all three suits earns another 6 fan for All Types.', expect: { do: 'discard', tile: '4z' } },
      { when: 'turn', say: 'You drew East [1z] to finish the pair. Take the self-draw.', expect: { do: 'tsumo' }, point: 'actions' },
    ],
    done: 'Knitted Straight and All Types give 18 fan. Add 2 for the dragon pung, 1 for Single Wait and 1 for Self-Drawn. Everyone pays 8 plus 22, so you gain 90.',
  },
  {
    id: 'classical-1', track: 'classical', title: 'Points, doubles and East',
    blurb: 'Turn a dragon pair into a valuable pung and compare the other hands.',
    config: { variant: 'classical', opts: { length: 'east' } }, seed: 'lesson-classical-1',
    // South's concealed 4s and West's concealed terminals make the side payments visible.
    wall: {
      hands: ['123m456p78s55z22p4z', '444m169p248s1357m', '111s246m378p2579s', '158m1457p2459s26z'],
      draws: ['6z', '5z', '9s'],
    },
    beats: [
      { say: 'In Chinese Classical, a dragon pung earns points and doubles your whole score. Keep [55z] together. Discard North [4z].', expect: { do: 'discard', tile: '4z' } },
      { when: 'claim', on: '5z', say: 'Pung the White dragon [5z]. This exposed pung adds 4 points before doubling.', expect: { do: 'pon' }, point: 'actions' },
      { say: 'Discard the lone Green dragon [6z]. Your [78s] can win with [6s] or [9s].', expect: { do: 'discard', tile: '6z' } },
      { when: 'claim', on: '9s', say: 'The [9s] completes the run. Take the win and look at the other hands too.', expect: { do: 'ron' }, point: 'actions' },
    ],
    done: 'As East, you receive twice your 28 points from each player. The other hands score 4, 8 and 0. The player with 0 pays 4 and 8, and the player with 4 pays the difference of 4 to the player with 8.',
  },
  {
    id: 'sanma-1', track: 'sanma', title: 'A second draw with North',
    blurb: 'Protect a two-sided wait, then use Kita for a bonus and a replacement tile.',
    config: { variant: 'sanma', opts: {} }, seed: 'lesson-sanma-1',
    wall: { hands: ['12345p34578s99m7z'], draws: ['6p', '9m', '1m', '4z'], tail: '9s', dora: '3z' },
    beats: [
      { say: 'Sanma has three players. Only [19m] remain in Characters, and nobody can call Chi. Your draw just finished [456p].', show: '456p', expect: { do: 'next' } },
      { say: 'Discard the lone Red dragon [7z]. Keep [78s] to win on either [6s] or [9s].', expect: { do: 'discard', tile: '7z' } },
      { when: 'claim', on: '9m', say: 'You’re ready, and Crane threw [9m]. You could call Pon with your pair. Call or pass?', show: '99m', expect: {
        do: 'decide',
        choices: [
          { move: { do: 'pass' }, right: true, say: '[99m] is your only pair. Staying closed also keeps Pinfu: four sequences, a two-sided wait and a pair worth no fu.' },
          { move: { do: 'pon' }, say: 'You’d turn your only pair into a triplet and open the hand. Pinfu needs a closed hand of four sequences.' },
        ],
        other: 'Choose Pon or Pass.',
      } },
      { when: 'turn', say: 'North [4z] can earn a bonus. The West indicator [3z] makes North a dora too. That gives you two bonus han if you win.', show: '4z', expect: { do: 'next' }, point: 'dora' },
      { say: 'Choose Kita to set North aside. You keep your hand closed and draw a replacement tile. An opponent waiting on North could win on it.', show: '4z', expect: { do: 'kita' }, point: 'actions' },
      { when: 'turn', say: 'The replacement [9s] completes [789s]. Winning on this draw is itself a yaku. Choose Tsumo.', expect: { do: 'tsumo' }, point: 'actions' },
    ],
    done: 'Pinfu, closed self-draw and the replacement draw earn 3 han. North adds 2 for a 5-han mangan. As dealer you collect 4,000 from each of your two opponents, or 8,000 in all.',
  },
  {
    id: 'kawuxing-1', track: 'kawuxing', title: 'Reveal a ready hand',
    blurb: 'Choose a wait worth showing, then collect double on it.',
    config: { variant: 'kawuxing', opts: {} }, seed: 'lesson-kawuxing-1',
    wall: {
      hands: ['22789p23468s555z', '3568p1379s67z138p', '1469p1359s67z477p'],
      draws: ['7z', '9p', '1p', '5s', '4p', '8p', '6z', '3p', '7s'],
    },
    bots: { 1: {}, 2: {} },
    beats: [
      { say: 'Kawuxing has three players and 84 tiles: Dots, Bamboo and the three dragons. Nobody can chow, but any four sets and a pair win.', expect: { do: 'next' } },
      { say: 'Your [555z] and [789p] are finished. Discard the lone Red dragon [7z].', expect: { do: 'discard', tile: '7z' } },
      { when: 'turn', say: 'You drew [5s], so the right discard makes you ready. You may also reveal: you lay your hand open, and everything you win or lose is doubled. Press Reveal to do it, then pick the discard. What will you do?', show: '23456s8s', expect: {
        do: 'decide',
        choices: [
          { move: { do: 'reveal', tile: '8s' }, right: true, say: '[8s] leaves you ready on [147s], 11 unseen tiles. The others will hold on to those now, so you need a wait wide enough to draw yourself. This one is.' },
          { move: { do: 'discard', tile: '8s' }, say: 'That is the right tile. It leaves you ready on [147s], 11 unseen tiles. A wait this wide is worth showing for double, so press Reveal first.' },
          { move: { do: 'reveal', tile: '2s5s' }, say: 'That leaves you ready on [7s], only 4 unseen tiles. Once they see it, the others will keep every [7s]. Reveal a wider wait.' },
          { move: { do: 'discard', tile: '2s5s' }, say: 'That leaves you ready on [7s], only 4 unseen tiles. Another discard waits on more.' },
        ],
        other: 'That breaks up a set or the pair. Look at the Bamboo: one of those tiles is spare.',
      } },
      { say: 'Your open hand is worth 2 points. Tortoise’s is closed. If Tortoise throws [7s], how many points do you collect?', show: '456s', expect: {
        do: 'ask',
        answers: [
          { label: '2 from Tortoise', say: 'That would be right if Tortoise had revealed too. A player with a closed hand who throws into an open one pays for both opponents.' },
          { label: '4 from Tortoise', right: true, say: 'Yes. Tortoise pays 2, and 2 more in Master Crane’s place. That is why nobody should throw a tile an open hand is waiting for.' },
          { label: '2 from each', say: 'You get that by drawing the tile yourself. On a discard only the player who threw it pays.' },
        ],
      } },
      { when: 'turn', say: '[6z] does not help, and a revealed hand never changes. Throw it straight back.', expect: { do: 'discard', tile: '6z' } },
      { when: 'claim', on: '7s', say: 'Tortoise took the risk and threw [7s]. It completes [567s]. Take the win.', expect: { do: 'ron' }, point: 'actions' },
    ],
    done: 'You collected 4 points: 2 from Tortoise, and 2 more in Crane’s place. Had the wall run out instead, you would have paid each opponent 1 point for revealing first.',
  },
  {
    id: 'hangzhou-1', track: 'hangzhou', title: 'Wait for any tile',
    blurb: 'Use a wild tile well, and turn down a small win for a bigger one.',
    config: { variant: 'hangzhou', opts: {} }, seed: 'lesson-hangzhou-1',
    wall: {
      hands: ['123m456m789p34s8p5z'],
      draws: ['1z', '2z', '3z', '4z', '5s', '2z', '3z', '4z', '5z', '2z', '3z', '4z', '9s'],
    },
    beats: [
      { say: 'In Hangzhou the White Dragon [5z] is wild. In your hand it can be any tile you like. Nobody can call one, and every win has to be self-drawn.', show: '5z', expect: { do: 'next' }, point: 'dora' },
      { say: 'You have three runs. With the wild tile as a partner for [8p], a [2s] or [5s] would finish the hand. Discard East [1z].', expect: { do: 'discard', tile: '1z' } },
      { when: 'turn', say: 'There’s [5s], and it does complete your hand. But look at [8p] before you take it. What do you do?', show: '8p5z', expect: {
        do: 'decide',
        choices: [
          { move: { do: 'discard', tile: '8p' }, right: true, say: 'Four sets and a wild tile. It pairs with anything, so whatever you draw next wins, and for double. Somebody else could win first, but the odds are good.' },
          { move: { do: 'tsumo' }, say: 'That wins, but only a plain hand for 1 point. Four sets are done. See what happens if the wild tile is left by itself.' },
        ],
        other: 'That breaks up a finished set or throws away the wild tile. Which tile is the wild one only keeping company?',
      } },
      { when: 'turn', say: 'A second wild tile. Any tile wins for you now, this one too. Is there something even better?', show: '5z', expect: {
        do: 'decide',
        choices: [
          { move: { do: 'discard', tile: '5z' }, right: true, say: 'That floats a wild tile. You keep the other one, so any tile still wins, and the float adds another double. Nobody can call until you’ve thrown again.' },
          { move: { do: 'tsumo' }, say: 'You would win one double. You hold a spare wild tile, though, and throwing it is worth another.' },
        ],
        other: 'Your four sets are finished. Keep them and one wild tile.',
      } },
      { when: 'turn', say: 'As promised, anything will do. The wild tile pairs with [9s]. Take the win.', expect: { do: 'tsumo' }, point: 'actions' },
    ],
    done: 'The any-tile wait and the floated wild make two doubles, or 4 points. You are dealing for the first time, so everyone pays twice that: 8 each, and 24 in all. The plain win would have brought 6.',
  },
  {
    id: 'wuhan-1', track: 'wuhan', title: 'Open up, then win',
    blurb: 'Find the wild tile, lay down a Red Dragon and make the call you need.',
    config: { variant: 'wuhan', opts: {} }, seed: 'lesson-wuhan-1',
    wall: {
      hands: ['456m345s99p78m22s7z'], flip: '4p', tail: '3z',
      draws: ['1z', '9p', '4z', '1z', '2z', '5p'],
    },
    beats: [
      { say: 'Each hand in Wuhan has its own wild tile. Here [4p] was turned over, so the next tile up, [5p], is wild.', expect: { do: 'next' }, point: 'dora' },
      { say: 'You can’t win while you hold a Red Dragon [7z]. Lay it down as a kong of its own. That earns a double and a fresh tile.', expect: { do: 'kita', tile: '7z' }, point: 'actions' },
      { when: 'turn', say: 'You drew West [3z]. Look at your pair of [22s]: an ordinary win needs a pair of 2s, 5s or 8s, so keep it. Discard East [1z].', show: '22s', expect: { do: 'discard', tile: '1z' } },
      { when: 'claim', on: '9p', say: 'Master Crane threw [9p], and you have [99p]. You haven’t called anything yet. Call or pass?', show: '99p', expect: {
        do: 'decide',
        choices: [
          { move: { do: 'pon' }, right: true, say: 'A hand has to be opened before it can win here. This call does that, finishes a set and adds a double.' },
          { move: { do: 'pass' }, say: 'With no calls you can’t win at all. A chow, a pung or an exposed kong has to come first, and this one finishes a set.' },
        ],
        other: 'Choose Pung or Pass.',
      } },
      { say: 'Discard West [3z]. Then [6m] or [9m] completes your last run, and so does the wild [5p].', expect: { do: 'discard', tile: '3z' } },
      { when: 'turn', say: 'You drew the wild tile. You could lay it down for two doubles, but here it finishes [78m]. An ordinary hand may use one. Take the win.', show: '5p', expect: { do: 'tsumo' }, point: 'actions' },
    ],
    done: 'An ordinary win starts at 1 point. Your pung and Red Dragon are two doubles, for 4. The self-draw doubles every payment and so does being the dealer, so each opponent pays 16, for 48 in all.',
  },
  {
    id: 'american-1', track: 'american', title: 'The Charleston and the card',
    blurb: 'Pass right, across and left. Match a Garden card hand without jokers.',
    config: { variant: 'american', opts: { hands: 1 } }, seed: 'lesson-american-1',
    wall: {
      hands: ['333m333p333s11z45m', '124s567p12f9s', '124p567s579m', '7m8s9p167p789m'],
      draws: ['8p', '3s'],
    },
    bots: {
      1: { passes: ['124s', '567p', '12f9s'] },
      2: { passes: ['124p', '567s', '579m'] },
      3: { passes: ['7m8s9p', '167p', '789m'] },
    },
    beats: [
      { say: 'American Mahjong follows a card of specific hands. Aim for Three bridges on the Garden card. Keep your 3s in all three suits and the pair of Easts [11z].', show: '333m333p333s11z', expect: { do: 'next' } },
      { say: 'Begin the Charleston. Pass [45m8p] to the right. You can mix suits, but you can never pass a joker.', expect: { do: 'exchange', tiles: '45m8p' } },
      { when: 'setup', say: 'Now pass across. The tiles you received [7m8s9p] do not fit your pattern. Send all three on.', expect: { do: 'exchange', tiles: '7m8s9p' } },
      { when: 'setup', say: 'Finish the first round by passing [567s] to the left. You could pass incoming tiles unseen here, but you have three to spare.', expect: { do: 'exchange', tiles: '567s' } },
      { when: 'setup', say: 'Two flowers [12f] complete the other pair you need. Flowers stay in your hand. Choose Stop to skip the optional second round.', show: '12f', expect: { do: 'exchange', count: 0 } },
      { when: 'setup', say: 'You can offer up to three more tiles to the player opposite. Choose None for this courtesy pass.', expect: { do: 'exchange', count: 0 } },
      { when: 'turn', say: 'Discard [9s]. Three bridges needs two groups of three and one group of four. Any fourth 3 will finish it.', expect: { do: 'discard', tile: '9s' } },
      { when: 'claim', on: '3s', say: 'That [3s] makes [3333s]. You have two pungs, a kong and both required pairs. Choose Mahjong.', expect: { do: 'ron' }, point: 'actions' },
    ],
    done: 'Three bridges pays 25. Using no jokers doubles that to 50. The discarder pays twice as much as each other player, so you collect 100 + 50 + 50 = 200.',
  },
  {
    id: 'american-2', track: 'american', title: 'Trade for a joker',
    blurb: 'Expose a pung with a joker, then get the joker back to complete another group.',
    config: { variant: 'american', opts: { hands: 1, charleston: false } }, seed: 'lesson-american-2',
    wall: { hands: ['3m1j333p333s12f11z4z'], draws: ['7z', '3m', '1m', '2m', '4m', '3m'] },
    beats: [
      { say: 'Play Three bridges again. Keep both pairs [11z12f]. A joker can stand in for a tile in a group of three or more, but never in a pair or a single.', show: '11z12f', expect: { do: 'next' } },
      { say: 'Your [3m] and joker can start a pung of 3 Characters. Discard the lone Red dragon [7z].', expect: { do: 'discard', tile: '7z' } },
      { when: 'claim', on: '3m', say: 'Choose Pung. The discarded [3m] joins your [3m] and joker to make an exposed group of three. This line of the card allows exposures.', point: 'actions', expect: { do: 'expose', tiles: '3m1j' } },
      { say: 'Discard North [4z]. Your exposed pung is fixed at three tiles. One of your other groups still needs a fourth tile.', expect: { do: 'discard', tile: '4z' } },
      { when: 'turn', say: 'You drew the real [3m]. Trade it for the joker in your pung. You can do this with anyone’s exposed joker on your turn.', show: '3m', point: 'actions', expect: { do: 'redeem', tile: '3m' } },
      { when: 'turn', say: 'The freed joker can now turn [333p] or [333s] into a kong. Choose Mahjong to finish the hand.', point: 'actions', expect: { do: 'tsumo' } },
    ],
    done: 'The joker completes Three bridges for 25. Winning by joker exchange counts as a self-draw, so all three opponents pay double. You collect 150.',
  },
];

export const TRACKS: { id: Track; name: string; blurb: string }[] = [
  { id: 'basics', name: 'The basics', blurb: 'Start here. Played with simple Hong Kong rules, where any complete hand wins.' },
  { id: 'strategy', name: 'Play well', blurb: 'What to throw, when to call and when to play safe. You make the decisions.' },
  { id: 'riichi', name: 'Riichi', blurb: 'The Japanese game of yaku and dora.' },
  { id: 'hk', name: 'Hong Kong Old Style', blurb: 'Faan scoring and bonus tiles.' },
  { id: 'sichuan', name: 'Sichuan', blurb: 'Three suits, a missing suit, and play to the last.' },
  { id: 'shanghai', name: 'Shanghai', blurb: 'Flowers, fan and the fence.' },
  { id: 'taiwan', name: 'Taiwanese 16-Tile', blurb: 'Five sets, tai and the dealer bonus.' },
  { id: 'guangdong', name: 'Guangdong Push Down', blurb: 'Self-draws and kong payments.' },
  { id: 'zungjung', name: 'Zung Jung', blurb: 'Combine patterns to build a score.' },
  { id: 'mcr', name: 'Mahjong Competition Rules', blurb: 'Reach eight fan and try a knitted straight.' },
  { id: 'classical', name: 'Chinese Classical', blurb: 'Every hand scores.' },
  { id: 'sanma', name: 'Three-player Riichi', blurb: 'Sanma, North bonuses and playing without Chi.' },
  { id: 'kawuxing', name: 'Xiangyang Kawuxing', blurb: 'Three players, two suits, and a ready hand laid open.' },
  { id: 'hangzhou', name: 'Hangzhou', blurb: 'Wild White Dragons and the any-tile wait.' },
  { id: 'wuhan', name: 'Wuhan', blurb: 'A new wild tile each hand, and doubles for everything.' },
  { id: 'american', name: 'American Mahjong', blurb: 'Follow the Garden card, pass tiles and trade jokers.' },
];

export function lessonById(id: string): Lesson | undefined {
  return LESSONS.find((l) => l.id === id);
}

/** The lesson after `id` in the list, if any. */
export function nextLesson(id: string): Lesson | undefined {
  const i = LESSONS.findIndex((l) => l.id === id);
  return i >= 0 ? LESSONS[i + 1] : undefined;
}
