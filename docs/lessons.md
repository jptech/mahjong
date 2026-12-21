# Lessons and the coach

Lessons are real hands on the real engine. A lesson deals a prepared wall, so every tile is known in advance. It scripts the other three players and walks you through a list of beats: a line of coaching, and the one thing to do next. The practice coach is separate: in an ordinary game it suggests the house player's move and gives the reason in one sentence.

| File | What it holds |
| --- | --- |
| `packages/client/src/tutorial/types.ts` | The lesson format: `Lesson`, `WallPlan`, `Beat`, `Expect`, `When`, `Point`, `BotScript` |
| `tutorial/lessons.ts` | `LESSONS` and `TRACKS` (basics, riichi, hk, sichuan, shanghai) |
| `tutorial/runner.ts` | `TutorialMatch`, a `MatchTransport` that runs a lesson |
| `tutorial/solve.ts` | The action that satisfies a beat (used by tests and the driver) |
| `tutorial/play.ts` | Starting and leaving lessons; finished lessons (`mahjong:lessons:v1`) |
| `tutorial/coach.ts` | `advise(view, nameOf)`: the practice coach |
| `ui/Learn.tsx`, `ui/game/Coach.tsx` | The lesson list, the coach card, the finish card |
| `packages/client/test/tutorial.test.ts`, `test/drive.ts` | Every lesson played to the end; a command-line driver |

## How a lesson runs

`TutorialMatch` wraps a `MatchHost`. The host deals `stackWall(lesson.wall)` and gets `botPolicy` for the other seats, plus a `PausableScheduler`. Between the host and the game screen, the runner:

- **Starts each beat at its moment** (`when`):
  - `now` (default): straight after the previous beat.
  - `turn`: your next turn.
  - `claim`: the next time you can claim (only a discard of kind `on`, if given). Claim offers the lesson isn't about are passed for you.
  - `setup`: the exchange or missing-suit choice.
  - `end`: the hand is over for you.
- **Narrows your options to the beat's `expect`.**
  - `{ do: 'discard', tile: '4z' }` offers only North winds. Any other move gets a nudge instead of being played.
  - `{ do: 'next' }` pauses the scheduler, so the table holds still while you read, until you press Next.
  - `{ do: 'free' }` lifts all limits until the hand ends.
- **Points and pulses.** Tiles in `show` (or the tile the beat asks for) pulse. `point` makes part of the HUD breathe: `plates`, `actions`, `dora`, `round` or `menu`.
- **Completes the lesson** when the last beat is done and the hand is over for you. It then freezes the table, which matters in Sichuan, where the bloody battle would otherwise play on.

The scripted players (`botMove` in `runner.ts`) always discard the tile they just drew (unless the rules force a different one, e.g. a missing-suit tile). They pass every claim and take exchange and missing-suit picks from `lesson.bots[seat]`. So **their discards are exactly the `draws` you planned for them.**

## Seats and turn order

| Seat | Who | Where |
| --- | --- | --- |
| 0 | You | bottom |
| 1 | Master Crane | right; plays after you |
| 2 | Elder Tortoise | across |
| 3 | Strategist Owl | left; the only player you can chow from |

You are the dealer unless `dealer` says otherwise. `seed` fixes everything the wall does not: dice, the Sichuan exchange direction, and the filler tiles.

## Writing a wall plan

```ts
wall: {
  hands: ['123m456p78s234s9p4z', null, null, null], // up to 13 tiles per seat; the rest is filler
  draws: ['5z', '3z', '9m', '7z', '9p', ...],       // live draws in turn order; draws[0] is the dealer's 14th tile
  tail: '5s',                                       // replacement draws (kongs, flowers), in order
  dora: '4p',                                       // dora indicator(s), Riichi
  ura: '8s',
}
```

- Live draws go in turn order: dealer first, then right, across, left, and round again. With you as dealer, `draws[0]` is your 14th tile, `draws[1..3]` are what Crane, Tortoise and Owl draw and discard, `draws[4]` is your next draw, and so on.
- A call changes the order: after you pung, play continues from the player on your right. Count draws in the order turns actually happen, and check with the driver (below).
- In Sichuan, `draws[0]` (the dealer's 14th) is drawn only after the exchange and missing-suit choice.
- Tiles use the engine's notation: `123m` characters, `456p` dots, `789s` bamboo, `1234z` winds E S W N, `567z` dragons white, green, red, `0p` red five, `1f`–`4f` flowers, `1y`–`4y` seasons. `stackWall` throws if you ask for a fifth copy or more than 13 starting tiles.
- In `say`, `[notation]` renders tiles inline. Keep each beat to one idea and two or three sentences, in plain English, naming tiles the way the tile card does.

## Workflow

1. Sketch the story: what the player should learn, and which few decisions teach it.
2. Write the hands, then the draws, so the right tiles turn up at the right turns.
3. Run `bun packages/client/test/drive.ts <id>`. It plays the lesson with the moves the beats ask for, and prints every draw, discard, call and beat in order. Adjust until each beat fires where you mean it to.
4. Run `bun test packages/client`. For every lesson, the test checks that:
   - it completes, with no errors
   - there are no strays (the player is never offered a decision no beat asked for)
   - every beat is seen
   - you win and no one else does
   - every scoring pattern of the win has a rule book description, and the score explanation reads cleanly
5. Play it in the browser (Learn → your lesson). Check that the coach card stays clear of the plates and the hand at desktop and phone sizes. The runner's `strays` counter (`__mj.session.value.tutorial.strays`) should stay 0.
6. Add the lesson to `LESSONS` in track order. A new track needs an entry in `TRACKS` and a `Track` id in `types.ts`.

## The practice coach

`advise(view, nameOf)` (`tutorial/coach.ts`) asks the strongest house persona (`decide(view, persona('owl'), …)`) for the move. It then explains it from public facts only. For a discard, it gives the first reason that applies:
- the tile is in your missing suit
- it is safe against a player who is close to winning
- it doesn't fit the hand you're building (`describePlan`)
- it is a lone honor
- it has no neighbours
- it is an end tile
- it keeps the most tiles that improve your hand

It then adds what you would be waiting on. Calls, wins, riichi, the exchange and the missing suit have their own sentences.

The sentences are built from parts, so read them in bulk after any change: `bun packages/client/test/advice-sample.ts 3` prints one example of every shape from bot games in all four rulesets. Look for repeated words, wrong agreement ("0 of them"), and advice that makes no sense for the ruleset (a chow "toward Seven Pairs").
