# Eight-ruleset audit

This report records the earlier expansion to eight rulesets. See the [eleven-ruleset audit](audit-eleven-rulesets.md) for current coverage.

That version offered eight four-player rulesets and 26 presets. All use the same engine, legal moves, view projection, bots, local saves, online host and lesson runner. The [rule book](../packages/client/src/rules/content.ts) describes the specific options at these tables. Regional conventions differ, particularly for flower bonuses, payments and special hands. The [references in the README](../README.md#sources) give background on those choices.

## What changed

| Area | Changes and checks |
| --- | --- |
| Hong Kong Old Style | Separated a flowerless hand from a table without flowers. Checked which bonuses count toward the minimum, scoring winds, limits, responsibility for large payments and robbed kongs. Added Club alongside Standard, Quick and Casual, and a lesson where passing a chow preserves a three-faan win. |
| Riichi | Corrected temporary furiten, passed wins in riichi, a robbed kan, fourth-kan aborts and some post-call discards. Matched Double Riichi previews to visible play. Added a Tournament preset with the game's documented choices. |
| Sichuan and Shanghai | Checked missing-suit restrictions, multiple winners, dealer succession, kong payments, Shanghai's qualifying shapes, exposed and concealed sets, and choices between hands that hit the fence. |
| Taiwanese 16-Tile | The engine, prepared walls and table animation deal 16 tiles per seat. Hand analysis, hints and bots can work toward five sets and a pair. Tests cover replacements, single waits, scoring and repeat bonuses. |
| Guangdong Push Down | A 108-tile table with immediate kong payments. Ordinary discards cannot win. Robbing an added kong is optional. The result sheet shows the earlier payments separately so a player can reconcile the win with the hand total. |
| Zung Jung | Uses Alan Kwan's [v3.3 rules](https://www.zj-mahjong.info/zj33_rules_eng.html) and [pattern list](https://www.zj-mahjong.info/zj33_patterns_eng.html). Checked alternate readings, the score limit, minimum option, and responsibility for a repeated discard. |
| Chinese Classical | Scores all four hands when someone wins. The lesson demonstrates the winner's payments, East's multiplier and the other three players settling different scores. |
| Coaching and help | Hints check legal winning waits and unseen counts. Suggested calls identify the actual tiles, including alternate chow and red-five choices. Menu shortcuts cannot accidentally play a move. All 13 scripted lessons finish without stray decisions or hidden wins. |
| Table and input | Optimized picking and skipped redundant GPU attribute uploads. Added touch inspection and enlarged tile previews. Fixed setup and lobby overflow, wrapped results between whole sets, and checked 131 scoring diagrams against the scorers. |
| Match continuity | Restoring a random-number generator resumes at its next output. Snapshots cancel pending cues, actions and prompts. The opening deal and later prompts follow actual tile motion. Reduced motion skips that wait. |

## Repeatable checks

- `bun run typecheck && bun test` passed with 462 tests across 31 files. The [online preset tests](../packages/server/test/presets.test.ts) exercise configuration, the deal, hidden information and the first decision for every preset.
- `bun run sim all 4` passed. `bun run sim presets 2` then played 52 full matches, 661 hands and 46,373 decisions. Point totals including deposits balanced after every action. Replaying each match reproduced its full final engine state.
- `bun run build` produced the offline client. `git diff --check` passed.

### Bot comparison

`bun run sim all 30` played 240 matches across 1,548 hands after the changes. The two columns show exhaustive draws with no winners divided by hands played. Aborted hands are tracked separately. This comparison uses East rounds where available and the same seed sequence in each run. The changes affect both rules and bot decisions, so these numbers cannot isolate either effect. Unfinished hand values are estimates. The engine scores legal wins.

| Ruleset | Before | After |
| --- | ---: | ---: |
| Riichi | 35 / 181 | 30 / 177 |
| Hong Kong Old Style | 28 / 196 | 20 / 188 |
| Sichuan Bloody Battle | 2 / 240 | 1 / 240 |
| Shanghai | 76 / 252 | 63 / 235 |
| Taiwanese 16-Tile | New | 10 / 173 |
| Guangdong Push Down | New | 41 / 240 |
| Zung Jung | New | 1 / 120 |
| Chinese Classical | New | 0 / 175 |

### Browser and performance

Chromium checks covered 1440×900, 390×844 and 844×390. All eight chapters fit at those sizes. Each new ruleset's lesson was played through the 3D table to the result sheet at all three sizes. A separate Hong Kong game followed the coach into the second hand. Two localhost browser sessions joined a Taiwanese table, saw separate hands and recovered the guest's seat and hand on reload.

The final hardware-accelerated checks used Metal and produced no console warnings or errors. The table rendered zero additional frames during a half-second idle sample after the highlights settled. Earlier software-rendered Chromium runs reported GPU readback stalls. A Bun benchmark of a 144-tile table measured median CPU time for picking across a screen grid at 22.26 µs before and 3.38 µs after, with identical hit counts. Overall frame rate depends on the device.

## Compatibility and limits

Deploy the client and server together for protocol 2. Older tabs need a reload. Seed order for the original deals is preserved, but changed legal moves or scoring can invalidate older action logs. The coverage above uses Chromium and emulated phone viewports on one Mac. Physical phones, other browsers and internet latency remain unverified. The catalog does not include every local variation, three-player rules, American card play or Mahjong Competition Rules.
