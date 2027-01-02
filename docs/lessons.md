# Lessons, drills and the coach

Lessons are real hands on the real engine. A lesson deals a prepared wall, so every tile is known in advance. It scripts the other players and walks you through a list of beats. A beat tells you something, asks for one move, or leaves the decision to you and explains what your answer leads to. Drills are short generated exercises. The practice coach suggests a house player's move and explains the choice during an ordinary game.

The Learn screen follows one path: the basics (rules, mostly told), *Play well* (strategy, where the learner decides), practice (drills and a coached game), then the regional rules.

| File | What it holds |
| --- | --- |
| `packages/client/src/tutorial/types.ts` | The lesson format: `Lesson`, `WallPlan`, `Beat`, `Expect`, `When`, `Point`, `BotScript` |
| `tutorial/lessons.ts` | `LESSONS` and `TRACKS` (the basics, strategy and each ruleset) |
| `tutorial/strategy.ts` | The five *Play well* lessons |
| `tutorial/judge.ts` | How good a discard or call is, and the sentence that says so. Shared by free-play lessons and the discard drill |
| `tutorial/drills.ts`, `state/drills.ts` | Drill exercises and grading (pure); the saved step and best streaks (`mahjong:drills:v1`) |
| `tutorial/runner.ts` | `TutorialMatch`, a `MatchTransport` that runs a lesson |
| `tutorial/solve.ts` | The action that satisfies a beat (used by tests and the driver) |
| `tutorial/play.ts` | Starting and leaving lessons; finished lessons (`mahjong:lessons:v1`) |
| `tutorial/coach.ts` | `advise(view, nameOf)`: the practice coach |
| `ui/Learn.tsx`, `ui/Drills.tsx`, `ui/game/Coach.tsx` | The lesson list, the drills, the coach card and finish card |
| `packages/client/test/tutorial.test.ts`, `test/drive.ts` | Every lesson played to the end; a command-line driver |
| `test/strategy.test.ts`, `test/drills.test.ts` | Every answer to every question, and every count in the feedback; drill answers recounted by brute force |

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
  - `{ do: 'kan' }` includes all three actions. The engine offers `ankan` or `kakan` on a turn and `minkan` on a claim.
  - `{ do: 'kita' }` sets aside a North and draws a replacement from `wall.tail`. See `sanma-1`. In Wuhan it lays a tile down as a kong of its own, and `tile` says which. See `wuhan-1`, which also sets the wild tile with `wall.flip`.
  - `{ do: 'reveal', tile: '8s' }` lays the ready hand open with that discard. See `kawuxing-1`.
  - American hands use `{ do: 'expose', tiles: '3m1j' }` for the player's own tiles in a called group and `{ do: 'redeem', tile: '3m' }` for a trade. See `american-2`.
  - A Charleston pass uses `{ do: 'exchange', tiles: '45m8p' }`. A vote or courtesy offer uses `{ do: 'exchange', count: 0 }`. Give each scripted opponent a `passes` array of their first three passes in right, across, left order. They then vote to stop and offer zero. See `american-1`.
  - `{ do: 'pass' }` keeps Pass visible and hides the other claim buttons. See `hk-2` for passing a chow to protect the minimum faan.
  - `{ do: 'next' }` pauses the scheduler, so the table holds still while you read, until you press Next.
  - `{ do: 'decide' }`, `{ do: 'ask' }` and `{ do: 'play' }` leave the choice to the learner (see below).
- **Points and pulses.** Tiles in `show` (or the tile the beat asks for) pulse. `point` makes part of the HUD breathe: `plates`, `actions`, `dora`, `round` or `menu`.
- **Completes the lesson** when the last beat is done and the hand is over for you. It then freezes the table, which matters in Sichuan, where the bloody battle would otherwise play on.

The scripted players (`botMove` in `runner.ts`) always discard the tile they just drew (unless the rules force a different one, e.g. a missing-suit tile). They pass every claim and take exchange and missing-suit picks from `lesson.bots[seat]`. So **their discards are exactly the `draws` you planned for them.** A script can add to that: `calls` lists kinds to pung and `sheds` the tile to throw after each call in turn, `riichi` is the drawn tile to declare riichi with, and `wins: true` lets them win on a discard. See `play-4` and `riichi-3`. A lesson in which somebody else should win sets `ending: 'safe'`.

## Letting the learner decide

| Beat | What happens |
| --- | --- |
| `{ do: 'decide', choices, other }` | Every legal move is offered at the table. A `right` choice is played. Any other is explained by its `say` and not played, so it can be tried again. `other` covers the moves you did not list. |
| `{ do: 'ask', answers }` | A question on the card, with exactly one `right` answer. The table waits. Keys 1–9 answer. |
| `{ do: 'play' }` | The learner plays the rest of the hand. `judgeMove` accepts any move nothing beats and says how it compares. |

After a right answer to `decide` or `ask`, the table holds still and shows why until the learner presses Next. While the question is open the tile tips and the ready card keep quiet (`guide.quiet`), because they would give the answer away.

When writing one:

- More than one choice can be right, and the lesson has to work out after each. The test follows every combination.
- Say why this answer falls short, not just that it does. Don't scold.
- Write counts as "N unseen tiles" and waits as "ready on" or "waits on" followed by the tiles. `strategy.test.ts` finds those phrases and recounts them from the learner's view. A claim in other words needs its own assertion there.
- `bun packages/client/test/drive.ts <id> --ranks` prints what each discard would leave at every decision.
- If a win is on offer at a `decide` beat, list it among the choices, or it counts as a hidden win. It is nearly always the right one. Only list it as wrong where turning it down really is better, and say what the learner gains (see `hangzhou-1`).

## Drills

`dealPuzzle(drill, step, seed)` deals random hands until one suits the step, so an exercise is fixed by its seed. The answers come from `waitsOf` and `rankDiscards`, never from a list. *Find the waits* shows each winning tile in the finished hand it makes. *Choose a discard* accepts every tied best tile and compares the unseen tiles each discard leaves. Both are about four sets and a pair: hands nearly as close to Seven Pairs or Thirteen Orphans are not dealt. Only the tiles on screen count as seen. Streaks count right answers in a row at one step, and the best is kept for each.

## Seats and turn order

| Seat | Who | Where |
| --- | --- | --- |
| 0 | You | bottom |
| 1 | Master Crane | right; plays after you |
| 2 | Elder Tortoise | across |
| 3 | Strategist Owl | left; the only player you can chow from |

You are the dealer unless `dealer` says otherwise. `seed` fixes everything the wall does not: dice, the Sichuan exchange direction, and the filler tiles.

Sanma has only seats 0, 1 and 2. The runner sizes the host and scripted player list with `seatCount(lesson.config)`. After the dealer's first draw at `draws[0]`, the dealer's next live draw is `draws[3]` if nobody called.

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

- Live draws start with the dealer and continue in turn order. As dealer, you take `draws[0]` as your 14th tile (17th in Taiwanese). At four-player tables Crane, Tortoise and Owl then take `draws[1..3]` and you take `draws[4]`.
- A call changes the order: after you pung, play continues from the player on your right. Count draws in the order turns actually happen, and check with the driver (below).
- In Sichuan, `draws[0]` (the dealer's 14th) is drawn only after the exchange and missing-suit choice.
- Tiles use the engine's notation. Use `123m` for Characters, `456p` for Dots, `789s` for Bamboo, `1234z` for winds E S W N, `567z` for dragons white, green, red, `0p` for a red five, `1f`–`4f` for flowers, `1y`–`4y` for seasons and `1j` for a joker. `stackWall` rejects unavailable tiles and hands larger than the deal size (16 tiles in Taiwanese, 13 elsewhere).
- In `say`, `[notation]` renders tiles inline. Keep each beat to one idea and two or three sentences, in plain English, naming tiles the way the tile card does. Write the same beat in `i18n/zh/lessons.ts`; `localization.test.ts` checks that the two match beat for beat ([localization.md](localization.md)).

## Workflow

1. Sketch the story: what the player should learn, and which few decisions teach it.
2. Write the hands, then the draws, so the right tiles turn up at the right turns.
3. Run `bun packages/client/test/drive.ts <id>`. It plays the lesson with the moves the beats ask for, and prints every draw, discard, call and beat in order. Adjust until each beat fires where you mean it to.
4. Run `bun test packages/client`. For every lesson, the test checks that:
   - it completes, with no errors
   - there are no strays (the player is never offered a decision no beat asked for)
   - there are no hidden wins (the lesson never narrows away, or passes for the player, a win the engine offered: `hiddenWins`). If this fails, the hand is ready earlier than the script says. Change the wall so that only the planned tile completes it.
   - every beat is seen
   - the guide allows the button needed for each scripted action
   - you win and no one else does (or, with `ending: 'safe'`, someone else pays)
   - every wrong answer gets its feedback and another try, every piece of feedback can be reached, and every right answer leads to the end
   - every scoring pattern of the win has a rule book description, and the score explanation reads cleanly
   - the bonuses and payments described in the lesson match the result
5. Play it in the browser (Learn → your lesson). Check that the coach card stays clear of the plates and the hand at desktop and phone sizes. The runner's `strays` and `hiddenWins` counters (`__mj.session.value.tutorial.strays`) should stay 0.
6. Add the lesson to `LESSONS` in track order. A new track needs an entry in `TRACKS`. The `Track` type includes every `VariantId`.

## The practice coach

`advise(view, nameOf)` (`tutorial/coach.ts`) asks the strongest house persona for the move and for what it rested on (`explain(view, persona('owl'), …)`), then says so from public facts only. The reason given is the one that decided the move, in this order:
- the tile is in your missing suit
- safety decided it (`explanation.defensive`): who is threatening and why, and whether the tile is certainly safe (and by which rule) or only the least likely to deal in
- another player's open hand waits on every tile that could go
- the discard leaves the hand ready: that is the reason, with the waits and how many copies are unseen
- it doesn't fit the hand you're building (a named plan: a flush, All Simples, All Pungs, Seven Pairs)
- for Seven Pairs and All Pungs, that it is the hardest of your single tiles to match
- otherwise, for a hand of runs: a lone honor, a tile with no neighbours, an end tile
- it costs the hand least

Whenever you hold tiles an open hand is waiting on, the sentence ends by saying which to keep and for whom (`openWaits`). Where a hand could be revealed and the house player would not, it says to keep it closed. Where the house player gives up a ready hand for a better one, it says how many winning tiles being ready now would leave.

Two rules keep the sentences honest:

- **A plan is named only once it shows in the tiles** (`committed`): within two tiles of ready, or a flush where the rules demand one of a few hands. On the first turn "the hand you're building" would sound like a rule.
- **A comparison is said only after checking it.** "The hardest to match" is compared with every other single tile; "no other discard leaves more winning tiles" with every other legal discard (`discardField`).

Everything the coach and the tips count comes from `seenCounts(view)`: tiles face up on the table and in your own hand. A count is of copies "unseen", never "left in the wall", because some are in other hands. `packages/client/test/coach-facts.test.ts` plays bot games and recounts every number and comparison in every sentence from the view alone, and checks that six different arrangements of the hidden tiles get the same advice and the same tips.

The coach and tile tip both use `discardHint` for legal waits and unseen-copy counts. The coach lists the winning tiles with unseen copies. The detailed card also shows tiles with no unseen copies or no legal win. They say "one draw from ready" only when at least one unseen draw can leave a live legal wait after discarding.

When the wall is empty the ready card disappears. The tile tip and conventional coach use `finalDiscardNote` to explain what happens if the discard goes unclaimed. The American coach explains the last claim and the safety of discarding a joker. `packages/client/test/final-discard.test.ts` checks the recommendations against actual draw settlements.

The coach explains calls and passes in terms of the group they make, the hand being built or what would be given up. `Advice.callTiles` identifies the exact choice when several sets are offered, including red-five choices. The call's keyboard shortcut follows that highlighted choice. The menu suspends action and automatic play shortcuts. The exchange and missing-suit prompts share `Advice.exchange` and `Advice.dingque` with the coach.

Read the generated sentences in bulk after changes. `bun packages/client/test/advice-sample.ts 3` prints one example of each kind from bot games under every ruleset. Add `--hands` to print the visible tiles and threats under each sentence, and `--zh` to read the Chinese. Use `--variant hk` and `--grep "Seven Pairs"` to narrow the list. Look for repeated words, wrong agreement and advice that contradicts the rules, such as a chow toward Seven Pairs. Regression cases live in `packages/client/test/hints.test.ts`.

`bun test packages/client/test/coach-play.test.ts` follows the suggested moves for every seat through a match on each preset. It checks that the engine accepts each suggestion, that the coach takes every offered win and that the action log reproduces the final state. A legal move can still have a misleading explanation. The separate coach facts tests check statements against the visible tiles. The competition tests cover discard-only waits, including a Chicken Hand that falls short of eight fan on an ordinary self-draw.
