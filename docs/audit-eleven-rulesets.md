# Eleven-ruleset audit

The original [eight-ruleset audit](audit-eight-rulesets.md) covers the earlier scoring, input and rendering changes. This pass adds three tables, seven presets and five lessons. All eleven rulesets are available against the house, in guided lessons and online. See [the ruleset notes](rulesets.md) for references and implementation details.

## Table conventions

| Table | What players can do | House choices |
| --- | --- | --- |
| American Mahjong | Pass in the Charleston, vote, exchange across, expose groups, trade jokers and declare Mahjong. Consult the current rack and card during play. | The original Garden card has 26 lines and 1,331 distinct combinations. It is independent of annual league cards. The engine blocks incompatible exposures and has no manual dead-hand challenges. |
| Three-player Riichi | Play with two real opponents, keep or extract North, win on a North declaration and use the replacement draw. | Japanese Sanma with tsumo loss. Two opponents pay their usual shares. Start at 35,000 and target 40,000. The default placement bonus is +15/0/−15. |
| Mahjong Competition Rules | Combine 81 fan patterns, including knitted hands, with an eight-fan minimum before flowers. | Winds rotate at fixed seats. Flowers are replaced automatically. The full game awards 4/2/1/0 table points with ties shared. Quick uses raw totals. Tournament clock penalties and physical reseating are omitted. |

## Verification

- `bun run typecheck && bun test` passed 632 tests across 41 files. The tests play all 18 lessons, check 256 illustrated scoring examples against the engine and verify coaching claims using visible information.
- The [coach playthroughs](../packages/client/test/coach-play.test.ts) followed advice for all seats across 33 presets. In 371 hands the engine accepted 24,226 recommendations, including all 405 opportunities to claim a win. Every final state matched replay.
- Focused regressions cover two issues found after the initial test run. The Competition Rules coach and tile hints now flag waits that qualify only on a discard. Riichi and Sanma score previews now count the red five when all three ordinary copies are visible.
- `bun run sim all 4` checked each table. `bun run sim presets 1` played all 33 presets at their configured length, checking point conservation and comparing the entire final state with deterministic replay.
- `bun run sim all 30` played 330 matches covering 1,927 hands. With the same seeds, the original eight tables had identical hand, win, self-draw, discard-win, draw and abort counts to the previous audit. The comparison uses the short East round where that setting exists. A hand can have multiple winners.
- `bun packages/client/test/advice-sample.ts 3 --hands` produced coaching examples alongside the rack, including flowers, jokers and set-aside Norths.
- `bun run build` produced the static offline game. Online play uses the Bun server.

| New table | Hands | Wins | Drawn hands | Aborts | Mean bot decision on this machine |
| --- | ---: | ---: | ---: | ---: | ---: |
| American | 120 | 119 | 1 | 0 | 0.05 ms |
| Sanma | 139 | 124 | 17 | 1 | 0.31 ms |
| Competition Rules | 120 | 110 | 10 | 0 | 0.35 ms |

## Online play

The [full-match tests](../packages/server/test/matches.test.ts) play all 33 presets through separate localhost WebSockets for each player and a spectator. They compare every view and event against local play and verify the final state by replay. The [preset tests](../packages/server/test/presets.test.ts) cover room configuration, private dealing, spectators and the first move. Other tests exercise blind passes, votes, stale decisions, hidden kongs, changing room size, a three-human reconnect and a server restart after North extraction. In Chromium, two browser sessions joined each new style, verified distinct private racks, reloaded the guest and exchanged the first move.

Reload older tabs when serving protocol 3. Replay uses the current engine. Older saves may be incompatible if a logged action is no longer legal.

## Browser and performance checks

Chromium ran at 1440×900, 390×844 and 844×390. The five new lessons reached their results at each size without stray actions or hidden wins. All eleven guide chapters fit with each scoring diagram on one row. The checks covered resuming local games, the Garden card and category picker, tap selection during the Charleston, the Kita and joker trade shortcuts and reduced motion. Final runs reported no console errors or warnings.

In separate short animated deals, the median and 95th percentile intervals between browser animation callbacks were both about 17 ms for each new style on the test Mac. These samples measure callback timing in Chromium. Sustained GPU throughput was outside the test. Physical phones, other browsers, public networks and formal tournament conformance remain unverified.
