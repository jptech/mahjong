# Rulesets, scoring and the bots

Four rulesets share one game loop. Each is a `Variant` object in `packages/engine/src/variants/<id>.ts`, registered in `variants/index.ts`. Read [architecture.md](architecture.md) first for how the loop, views and host fit together.

| Id | File | Unit | Notes |
| --- | --- | --- | --- |
| `riichi` | `riichi.ts` | han / fu | Yaku, riichi, dora/ura/red fives, furiten, abortive draws, liability (pao), uma and oka. Has the most options. |
| `hk` | `hk.ts` | faan | Flowers and seasons, a minimum faan, self-draw doubling, limit hands. |
| `sichuan` | `sichuan.ts` | fan | 108 suit tiles. Exchange three, missing suit, bloody battle (winners leave and play continues), immediate kong payments, and draw settlement for flower pigs and players who aren't ready. |
| `shanghai` | `shanghai.ts` | flowers and fan → points | One documented house ruleset. By default a win needs a flush, all pungs or seven pairs. Flowers add points, and a fence caps every win. |

`variants/shared.ts` has the helpers every variant uses: `readings(ctx, forms)` enumerates the ways a winning hand splits into sets, plus `suitProfile`, `isClosedHand`, `nineGates`, and `item(...)` to build a `ScoreItem`.

## The Variant interface (`core/variant.ts`)

- **Identity:** `id`, `name`, `native` (e.g. 立直麻雀), `tagline`, `description`, `pointsLabel`.
- **Options:** `optionDefs` (bool or select, each with a default) and `presets` (named option sets).
- **`coreRules(opts)`:** the flags the shared loop understands (`CoreRules` in `core/types.ts`): honors, bonus tiles, red fives, dead wall, hand forms, which calls exist, `multiWin`, furiten style, riichi, dora kinds, abortive draws, `bloodyBattle`, `missingSuit`, `exchangeThree`, starting points.
- **`evaluate(state, ctx)`:** score a complete hand. `ctx` is a `WinContext`: concealed tiles including the winning tile, melds, flowers, winds, and every situational flag (riichi, ippatsu, rinshan, chankan, haitei, …). Returns `null` if the tiles are not a complete hand, otherwise a `WinEvaluation`:
  - `valid` (+ `invalidReason`), for example no yaku, under the minimum faan, or holding the missing suit
  - `items: ScoreItem[]` with `key`, English `name`, `native`, `value` and `unit`
  - `summary`, for example `{ han, fu }`, and `title` (e.g. "Mangan", "8 faan")
  - `basePoints`, which settlement consumes, and `value`, which picks the best reading and helps the AI
  - `grade`: how big a win this is by the ruleset's own standards, 0 (everyday) to 3 (a limit hand or yakuman). It changes no points; the client sizes the celebration by it, so it never has to know what "Mangan" or "8 faan" mean
  - `groups`: the concealed tiles as the chosen reading split them (sets in tile order, then the pair, with the group the winning tile completed marked). Build it with `withGroups(ctx, reading)` from the reading you scored, so the result sheet shows the split that was paid for: `111222333` is three pungs in one hand and three runs in another. Thirteen Orphans has none.
- **Settlement:** `winTransfers` (payments per win, aware of simultaneous wins), `exhaustiveDraw`, optional `kanTransfers` (Sichuan), `advance` (dealer rotation, honba, pot, game over), `standings`, and `handLabel` ("East 1", "Hand 5").

## Recipes

### Add or change an option

1. Add an `OptionDef` to the variant's `optionDefs`, with a `default`. The setup screen builds its controls from `optionDefs`. Keys named `length` or `hands` are shown first.
2. Read it in `coreRules(opts)` (for flow) or in `evaluate`/settlement (for scoring). `defaultsOf(variant)` fills in missing values.
3. Update any `presets` that should set it.
4. Describe it, with its default, in the variant's guide in `packages/client/src/rules/content.ts`.
5. Online, `sanitizeConfig` (server) keeps only defined keys with legal values, so no protocol change is needed.
6. Test it: a `scoreHand` case for scoring, or a game-level test for flow (see below).

### Add or change a scoring pattern

1. Implement it in the variant's `evaluate`. Use `readings()` so every interpretation is tried, and the best `value` wins.
2. Emit it with `item(key, name, native, value, unit)`. Keys are snake_case (`self_drawn`, `all_pungs`). The `name` must match the rule book entry exactly: the result sheet finds a pattern's description by that name (`rules/scoring.ts`).
3. Add the entry to the variant's `scoring` groups in `rules/content.ts`, with an `example` hand in notation.
4. Add `scoreHand` tests. `packages/engine/test/scoring-riichi.test.ts` is the model:
   ```ts
   const e = scoreHand({ variant: 'hk', hand: '123m456p789s1122z', win: '2z', tsumo: true, seatWind: 0 })!;
   expect(e.items.map((i) => i.key)).toContain('self_drawn'); // 3 faan: no flowers, self-drawn, concealed
   ```
   `HandSpec` (`testing.ts`) covers melds (`'pon:555z'`, `'chi:234m'`, `'ankan:1111p'`), flowers, dora, ura, the riichi flags and `missingSuit`.

### Change game flow

Flow lives in `core/game.ts` and is driven by `CoreRules`. If a ruleset needs new flow, add a flag to `CoreRules`, implement it once in the loop, and set it in each variant's `coreRules`. For tests that play real hands:
- `packages/engine/test/rules-fixes.test.ts` restacks a freshly dealt game (`rig`) to script a hand.
- `stackWall` (`core/stack.ts`) builds the whole wall up front; `packages/engine/test/stack.test.ts` shows how.

After flow changes, run `bun run sim all 4`: it plays bot games in every ruleset and fails on any engine error.

### Add a ruleset

Touch points, in order:
1. `VariantId` (`core/types.ts`)
2. the new `variants/<id>.ts`, registered in `variants/index.ts` (`VARIANTS`, `VARIANT_LIST`)
3. the bots' plan list in `packages/ai/src/bot.ts` (the `switch (view.variant)` in plan enumeration)
4. a guide in `rules/content.ts`
5. a lesson track in `tutorial/lessons.ts` and `TRACKS`
6. scoring tests, and the simulation

The Setup and Online screens list `VARIANT_LIST` automatically.

## What a hand could win on (`core/outlook.ts`)

A hand one tile from complete is not always a hand that can win: Riichi needs a yaku, Hong Kong a minimum faan, Shanghai a qualifying pattern, Sichuan an empty missing suit. Anything that tells a player or a bot "you are ready" must ask the scorer, not count tiles.

- `previewWin(view, { concealed, kind, tsumo, melds?, riichi? })` evaluates a hypothetical win for the viewer with the variant's own `evaluate`. It uses only the viewer's tiles and public facts.
- `waitOutlook(view, concealed, { melds?, riichi? })` lists every tile that completes the shape, with the evaluation for a win by discard (`ron`) and by self-draw (`tsumo`), each null when that win would not be legal, and the scorer's `reason`.

Neither considers furiten or situational bonuses (last tile, replacement draws, ippatsu, ura dora). The view carries furiten separately: `view.furiten` and `view.furitenWhy` (`discards`, `passed`, `riichi`).

`readyDrawCount` uses the same scorer to check a hypothetical draw and discard. It applies Riichi's discard restrictions and furiten and requires an unseen winning copy after accounting for the hypothetical draw. It counts individual copies supplied by the caller's visible-tile tally.

## The bots (`packages/ai`)

`decide(view, persona, rand)` returns an `Action` from a `PlayerView` alone. That is what lets the same bot run in the browser, on the server, and as the practice coach.

- **Plans:** `bot.ts` enumerates target hands for the ruleset (free hand, flushes, all pungs, seven pairs, all simples, …), scores each by estimated win chance × value, and discards toward the best plan while keeping the most live tiles. Between discards that leave the same hand, a tile the plan cannot use goes first.
- **Win chance** (`winChance` and `readyChance` in `analysis.ts`) is one model for every distance from ready: the wall that is left is shared between the steps still to take, each step needs one of its tiles to arrive, and then the ready hand has to win. A ready hand is judged by its unseen winning tiles, so a three-tile wait beats a one-tile furiten wait, and a ready hand beats a hand one step back with wide acceptance. Later steps accept fewer tiles for a narrow plan: `breadth` is the share of tiles in play the plan can use, and `SHAPE_BREADTH` cuts it further for All Pungs and Seven Pairs. Seven Pairs is also discounted for its pace (`PAIRS_PACE`): it cannot call. Without those two, every bot in a ruleset that restricts winning hands sits on pairs until the wall runs out.
- **Ready hands are judged by the engine.** A hand one tile from complete is scored with `waitOutlook` (below), so the bot knows which waits would really win (yaku, minimum faan, furiten) and what they pay. A shape that is complete but cannot win counts as not ready.
- **Calls:** a call must bring the hand closer or turn it toward a better plan. A call that leaves the same hand no nearer is passed (a kong excepted).
- **Defence:** `danger.ts` assesses threats (riichi, three open sets, two or more open sets in one suit from a player who is not discarding that suit) and rates tiles with genbutsu, suji and kabe logic. Open sets count half in a player's first six discards. A discarded tile is proof of safety only where the rules forbid winning on your own discard (`rules.furiten === 'full'`). `foldWeight` weighs pushing against folding. It is the main dial for how many hands end in a draw: fold too readily and nobody wins.
- **What a bot may count:** `seenCounts(view)` counts the tiles face up on the table (own hand, ponds, melds, dora indicators, a winner's winning tile) by tile id. Everything else is unseen, wherever it is. `packages/ai/test/seen.test.ts` checks that the count matches the tiles really hidden from the seat.
- **`explain(view, persona, rand)`** is `decide` plus what the decision rested on: the plan the move leads to, the plan before a call, how much safety weighed (`fold`), whether safety decided it (`defensive`), and the threats. The coach builds its sentence from this, so it explains the move actually made. `handProgress(view, tiles)` gives the distance to the nearest hand the ruleset can win with.
- **Personas:** `personas.ts` defines eight characters with different aggression and style. `persona(id)` falls back to the first.

When you change the bots, compare `bun run sim all 30` before and after (win rate, draws, calls, riichi, deltas per seat). With the default options about a fifth of Riichi hands end in a draw, about 13% in Hong Kong, about 30% in Shanghai (only three kinds of hand may win) and about 1% in Sichuan. Thirty matches is a noisy sample: a few points either way means nothing. A change that pushes those up makes the game duller. Check that the coach still reads well with `bun packages/client/test/advice-sample.ts 3`.
