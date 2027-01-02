/**
 * The strategy course: what to throw, which waits are worth having, when to call and when to play
 * safe. The learner decides at each step, in simple Hong Kong rules. Numbers in the feedback are
 * counts of unseen tiles, and test/strategy.test.ts recounts every one of them at the table.
 */
import type { Lesson } from './types.ts';

/** Any complete hand wins. */
export const BASIC = { variant: 'hk', opts: { minFaan: 0, length: 'east' } } as const;

export const STRATEGY: Lesson[] = [
  {
    id: 'play-1',
    track: 'strategy',
    title: 'Which tile to throw',
    blurb: 'Keep tiles that connect and let the loners go.',
    config: BASIC,
    seed: 'lesson-play-1',
    wall: {
      hands: ['555z22p56p34s5m9m9s3z'],
      draws: ['2s', '1z', '7z', '8s', '4p', '6z', '1p', '9p', '4m', '8p', '2z', '6m'],
    },
    beats: [
      {
        say: 'You know the rules. From here on you decide. Any answer is safe to try: if there’s a better one, I’ll say why and you can choose again.',
        expect: { do: 'next' },
      },
      {
        say: 'You drew [2s], which finishes [234s]. Now look for a tile with nothing to do. Which one can this hand spare?',
        expect: {
          do: 'decide',
          choices: [
            { move: { do: 'discard', tile: '3z' }, right: true, say: 'A wind can’t join a run, so only more [3z] would ever help it. Without it, 47 unseen tiles bring you a step closer. No other discard leaves as many.' },
            { move: { do: 'discard', tile: '9m9s' }, say: 'A lone 9 is weak, but a 7 or 8 beside it would start a run. You hold one tile that can never be part of a run.' },
            { move: { do: 'discard', tile: '5m' }, say: 'A middle tile is the best loner to hold: [3m], [4m], [6m] or [7m] would all start a run with it.' },
            { move: { do: 'discard', tile: '56p' }, say: 'Those two are most of a run already: [4p] or [7p] finishes it. Keep them together.' },
            { move: { do: 'discard', tile: '2p' }, say: 'That’s your only pair, and a finished hand needs one.' },
            { move: { do: 'discard', tile: '234s5z' }, say: 'That breaks up a finished set. Look for a tile on its own.' },
          ],
          other: 'That tile is part of something. Look for one on its own.',
        },
      },
      {
        when: 'turn',
        say: 'You drew [4p], so three sets are done. Which loose tile, [5m], [9m] or [9s], is least likely to start the fourth?',
        expect: {
          do: 'decide',
          choices: [
            { move: { do: 'discard', tile: '9m' }, right: true, say: 'A 9 connects only downwards, and your [5m] covers [7m] anyway. That leaves 31 unseen tiles that help.' },
            { move: { do: 'discard', tile: '9s' }, right: true, say: 'A 9 connects only downwards. That leaves 28 unseen tiles that help. Throwing [9m] would be a shade better at 31, because your [5m] already covers [7m].' },
            { move: { do: 'discard', tile: '5m' }, say: '[5m] can connect on both sides, a 9 on only one. This leaves 23 unseen tiles that help. Throwing [9m] leaves 31.' },
            { move: { do: 'discard', tile: '2p' }, say: 'Keep the pair. The loose tiles are the ones to choose from.' },
          ],
          other: 'That breaks up a finished set. Choose from the loose tiles.',
        },
      },
      {
        when: 'turn',
        say: 'You drew [4m], a neighbour for your [5m]. One discard makes you ready. Which one?',
        expect: {
          do: 'decide',
          choices: [
            { move: { do: 'discard', tile: '9m9s' }, right: true, say: 'Ready. [45m] waits on [3m] or [6m], with 8 unseen tiles.' },
            { move: { do: 'discard', tile: '45m' }, say: '[45m] is the start of your last set, so keep the two together.' },
            { move: { do: 'discard', tile: '2p' }, say: 'Without the pair, the hand can’t be finished by one tile. Something else is still on its own.' },
          ],
          other: 'That breaks up a finished set. Something else is still on its own.',
        },
      },
      {
        when: 'claim',
        on: '3m6m',
        say: 'Owl threw [6m], and [456m] is your fourth set. Press Win.',
        expect: { do: 'ron' },
        point: 'actions',
      },
    ],
    done: 'Early on, throw loners first: honors, then the ends of a suit, then the middle. Keep pairs, and keep neighbours together.',
  },
  {
    id: 'play-2',
    track: 'strategy',
    title: 'Good waits and bad waits',
    blurb: 'Why some ready hands win twice as easily as others.',
    config: BASIC,
    seed: 'lesson-play-2',
    wall: {
      hands: ['234678m222s99s46p'],
      draws: ['1z', '7z', '2p', '2p', '3p', '6z', '1m', '5p'],
    },
    beats: [
      {
        say: 'Two ready hands are rarely equal. Each of these pairs needs one more tile to make a run. Which has the most tiles to hope for?',
        expect: {
          do: 'ask',
          answers: [
            { label: '[12p]', say: 'Only [3p] works, because nothing comes before a 1. That’s an edge wait, with four copies at most.' },
            { label: '[45p]', right: true, say: '[3p] or [6p] finishes it. Four copies of each makes eight, twice as many as the others. That’s a two-sided wait.' },
            { label: '[46p]', say: 'Only [5p] fits the gap. That’s a closed wait, with four copies at most.' },
          ],
        },
      },
      {
        say: 'Now your own hand. You drew [1z]. Which discard makes you ready?',
        expect: {
          do: 'decide',
          choices: [
            { move: { do: 'discard', tile: '1z' }, right: true, say: 'You’re ready on [5p], with 4 unseen tiles. It’s a closed wait, so keep looking for something better while you wait.' },
            { move: { do: 'discard', tile: '46p' }, say: '[46p] is the start of your fourth set. Keep both.' },
            { move: { do: 'discard', tile: '9s' }, say: 'That’s your only pair, and a finished hand needs one.' },
          ],
          other: 'That breaks up a finished set. Look for a tile on its own.',
        },
      },
      {
        when: 'turn',
        say: 'You drew [3p], so you now hold [346p]. Throwing either end keeps you ready. Which wait do you want?',
        expect: {
          do: 'decide',
          choices: [
            { move: { do: 'discard', tile: '6p' }, right: true, say: 'Now [34p] is open on both sides, so [2p] and [5p] both win. Being ready doesn’t mean you have to stop improving.' },
            { move: { do: 'discard', tile: '3p' }, say: 'That keeps [46p], where only [5p] wins: 4 unseen tiles. The other end gives you two winning tiles.' },
            { move: { do: 'discard', tile: '4p' }, say: '[3p] and [6p] are too far apart to make a run. You would no longer be ready.' },
          ],
          other: 'You’re choosing between the two ends of [346p]. The rest of the hand is finished.',
        },
      },
      {
        say: 'You’re waiting on [2p] and [5p]. Look at the discards first. How many of those tiles are still unseen?',
        expect: {
          do: 'ask',
          answers: [
            { label: '8', say: 'That would be right if none were showing. Look again: [2p] has been thrown.' },
            { label: '6', right: true, say: 'Two [2p] are gone, leaving two more and four [5p]. Some may be in other hands, so it’s a hope and not a promise.' },
            { label: '4', say: 'That counts only the [5p]. There are [2p] still unseen as well.' },
          ],
        },
      },
      {
        say: 'Two more shapes to know. A single tile waiting for its partner has three copies at most. Two pairs, where either can become a set of three, have four.',
        expect: { do: 'next' },
      },
      {
        when: 'claim',
        on: '2p5p',
        say: 'Owl threw [5p]. That’s [345p] and the win.',
        expect: { do: 'ron' },
        point: 'actions',
      },
    ],
    done: 'Aim for two-sided waits, then check the table. A wait is only as good as the copies you haven’t seen.',
  },
  {
    id: 'play-3',
    track: 'strategy',
    title: 'Call or pass',
    blurb: 'A call is worth it when it moves the hand and the hand can still win.',
    // No bonus tiles: a closed hand has one faan, and an open one has to earn it.
    config: { variant: 'hk', opts: { minFaan: 1, length: 'east', flowers: 'off' } },
    seed: 'lesson-play-3',
    wall: {
      hands: ['234m66z78p46s99s3z9m'],
      draws: ['1p', '8s', '2z', '5m', '4z', '6z', /* you pung */ '7z', '9s', '5s', /* you chow */ '9p'],
    },
    beats: [
      {
        say: 'This table asks for at least 1 faan. A hand you never open earns one for staying concealed. Once you call, you need points from somewhere else.',
        expect: { do: 'next' },
      },
      { say: 'Start with a loner. Discard the West wind [3z].', expect: { do: 'discard', tile: '3z' } },
      {
        when: 'claim',
        on: '5m',
        say: 'Owl threw [5m]. You could chow it with your [34m]. Call or pass?',
        expect: {
          do: 'decide',
          choices: [
            { move: { do: 'pass' }, right: true, say: '[234m] is already a set. Turning it into [345m] gains nothing, and your hand stays closed.' },
            { move: { do: 'chi' }, say: 'You’d swap the finished [234m] for [345m] and be no closer. You’d also open the hand and lose its faan.' },
          ],
          other: 'Choose Chow or Pass.',
        },
      },
      { when: 'turn', say: 'Nothing useful this time. Discard the North wind [4z].', expect: { do: 'discard', tile: '4z' } },
      {
        when: 'claim',
        on: '6z',
        say: 'Crane threw a Green dragon [6z], and you hold two. Call or pass?',
        expect: {
          do: 'decide',
          choices: [
            { move: { do: 'pon' }, right: true, say: 'Take it. Only one more [6z] is unseen, and a pung of dragons is worth a faan, so the open hand can still win.' },
            { move: { do: 'pass' }, say: 'That leaves a single [6z] unseen, so you may never finish the set. A pung of dragons is worth a faan, which is all an open hand needs here.' },
          ],
          other: 'Choose Pung or Pass.',
        },
      },
      { say: 'Your hand is open now, and the dragons give it a faan. Discard a loose tile, [1p] or [9m].', expect: { do: 'discard', tile: '1p9m' } },
      {
        when: 'claim',
        on: '9s',
        say: 'Tortoise threw [9s], and you have a pair. Call or pass?',
        expect: {
          do: 'decide',
          choices: [
            { move: { do: 'pass' }, right: true, say: 'That’s the only pair you have. Calling would finish a set and leave you hunting for a new pair, no closer than before.' },
            { move: { do: 'pon' }, say: 'You’d gain a set and lose your only pair. Count what’s missing: you’d be no closer.' },
          ],
          other: 'Choose Pung or Pass.',
        },
      },
      {
        when: 'claim',
        on: '5s',
        say: 'Owl threw [5s], which fits the gap in [46s]. Call or pass?',
        expect: {
          do: 'decide',
          choices: [
            { move: { do: 'chi' }, right: true, say: 'Nothing else fills that gap. Your hand is already open and has its faan, so this call costs nothing and brings you to ready.' },
            { move: { do: 'pass' }, say: 'Nothing else fills that gap. Your hand is already open and has its faan, so there’s nothing left to protect.' },
          ],
          other: 'Choose Chow or Pass.',
        },
      },
      { say: 'Discard your last loose tile. Then [78p] waits on [6p] or [9p].', expect: { do: 'discard', tile: '1p9m' } },
      {
        when: 'claim',
        on: '6p9p',
        say: 'Crane threw [9p]. Your dragons cover the minimum, so take the win.',
        expect: { do: 'ron' },
        point: 'actions',
      },
    ],
    done: 'Two questions before every call: does it bring me closer, and can the hand still win once it’s open? If either answer is no, pass.',
  },
  {
    id: 'play-4',
    track: 'strategy',
    title: 'Read the table and play safe',
    blurb: 'Spot a dangerous hand and let somebody else pay for it.',
    ending: 'safe',
    config: { variant: 'hk', opts: { minFaan: 3, length: 'east' } },
    seed: 'lesson-play-4',
    wall: {
      hands: ['34567m99m13p678p5s', null, null, '224488s67s33z9m1p1z'],
      draws: ['2z', '2s', '7z', '8s', '6z', '4z', '4s', '8m', '9p', '4z', '4z', '4z', '5s'],
    },
    bots: { 3: { calls: '248s', sheds: '9m1p1z', wins: true } },
    beats: [
      {
        say: 'Nobody has to announce a ready hand here. You read it from what they call and what they throw. Discard the South wind [2z] and watch.',
        expect: { do: 'discard', tile: '2z' },
      },
      { when: 'turn', say: 'Owl called [2s] for a pung. One set says little. Discard the Red dragon [7z].', expect: { do: 'discard', tile: '7z' } },
      { when: 'turn', say: 'Another bamboo pung, and Owl has thrown no bamboo at all. Discard the Green dragon [6z].', expect: { do: 'discard', tile: '6z' } },
      {
        when: 'turn',
        say: 'That’s three pungs. Owl needs only one more set and a pair. Which tiles should worry you most?',
        expect: {
          do: 'ask',
          answers: [
            { label: 'Characters', say: 'Owl has thrown [9m] and shows only bamboo. Characters are unlikely to help.' },
            { label: 'Dots', say: 'Owl has thrown [1p] and shows only bamboo. Dots are unlikely to help.' },
            { label: 'Bamboo', right: true, say: 'Every set on show is bamboo, and a hand of one suit scores well. Honors can join that hand too, so be careful with those as well.' },
          ],
        },
      },
      {
        say: 'Throwing [5s] would make you ready. What do you discard?',
        expect: {
          do: 'decide',
          choices: [
            { move: { do: 'discard', tile: '1p3p' }, right: true, say: 'A dot is very unlikely to help a hand of bamboo. You step back from ready for now, and the dangerous tile stays with you.' },
            { move: { do: 'discard', tile: '5s' }, say: 'You would be ready, but only on [2p], with 4 unseen tiles. In return you’d offer Owl the suit they’re collecting.' },
          ],
          other: 'That’s probably safe from Owl, but it breaks up part of your hand that works. [13p] is the weakest part.',
        },
      },
      {
        when: 'turn',
        say: 'Crane and Tortoise could be ready too. Look at the discards again. Which of your tiles is safest against everyone?',
        expect: {
          do: 'decide',
          choices: [
            { move: { do: 'discard', tile: '4z' }, right: true, say: 'The other three are already thrown, so nobody can make a pair or a pung with it. Only a freak hand like Thirteen Orphans could still use it.' },
            { move: { do: 'discard', tile: '5s' }, say: 'Nothing has changed: Owl is still collecting bamboo.' },
          ],
          other: 'Probably safe from Owl, but somebody else could be waiting on it. Count the North winds on the table.',
        },
      },
    ],
    done: 'Crane threw [5s], the tile you held back, and Owl won on it. Here the player who throws the winning tile pays the most. When your own hand isn’t worth the risk, playing safe is playing well.',
  },
  {
    id: 'play-5',
    track: 'strategy',
    title: 'A hand of your own',
    blurb: 'Play every move yourself, with a word on how each one compares.',
    config: BASIC,
    seed: 'lesson-play-5',
    wall: {
      hands: ['2m455p345s9s2z33z66z'],
      draws: ['6z', '5m', '5z', '5s', '3m', '5z', '8p', '7m', '2p', '9p', '5p', '1z', '7s', '8m', '7z', '3z', '4m'],
    },
    beats: [
      {
        say: 'This hand is yours from the first discard to the win. I’ll say how each move compares. If there’s a better one, you can try again.',
        expect: { do: 'next' },
      },
      {
        say: 'Throw loners, keep what connects, and call only when it brings you closer. Hover over a tile, or hold your finger on it, to see what throwing it leaves.',
        expect: { do: 'play' },
      },
    ],
    done: 'You played a whole hand on your own judgement. Keep your eye sharp with the drills, or learn the rules of a new table.',
  },
];
