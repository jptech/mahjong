# Rulesets, scoring and the bots

Fourteen rulesets share one game loop. Each is a `Variant` object in `packages/engine/src/variants/<id>.ts`, registered in `variants/index.ts`. Read [architecture.md](architecture.md) first for how the loop, views and host fit together.

| Id | File | Unit | Notes |
| --- | --- | --- | --- |
| `riichi` | `riichi.ts` | han / fu | Yaku, riichi, dora/ura/red fives, furiten, abortive draws, liability (pao), uma and oka. Has the most options. |
| `sanma` | `sanma.ts` | han / fu | Three-player Japanese Riichi. North extraction, tsumo loss, no Chi and a 108-tile wall with only 1 and 9 of Characters. |
| `kawuxing` | `kawuxing.ts` | points | Three players, two suits and the dragons. Patterns multiply up to a limit, kongs pay at once, and a ready hand can be laid open. |
| `american` | `american.ts` | card points | 152 tiles, Charleston passes, an original 26-line card, exposures and joker exchanges. |
| `mcr` | `mcr.ts` | fan | 81 patterns, eight fan before flowers, knitted hands, Last Tile and shared placement points. |
| `hk` | `hk.ts` | faan | Flowers and seasons, a minimum faan, self-draw doubling, limit hands. |
| `sichuan` | `sichuan.ts` | fan | 108 suit tiles. Exchange three, missing suit, bloody battle (winners leave and play continues), immediate kong payments, and draw settlement for flower pigs and players who aren't ready. |
| `shanghai` | `shanghai.ts` | flowers and fan → points | One documented house ruleset. By default a win needs a flush, all pungs or seven pairs. Flowers add points, and a fence caps every win. |
| `taiwan` | `taiwan.ts` | tai | Sixteen tiles, five sets and a pair, dealer bonuses, flowers and seasons. |
| `guangdong` | `guangdong.ts` | points | Suits only. No chows or ordinary discard wins. Kongs pay immediately, and robbing an added kong is optional. |
| `hangzhou` | `hangzhou.ts` | points | White Dragon is always wild. Self-draw only, doubles for an any-tile wait, and payments to and from the dealer multiplied. |
| `wuhan` | `wuhan.ts` | points and doubles | A tile turned over each hand sets the wild one. One-tile kongs, a 2-5-8 pair, big wins, and doubles that count for the payer as well as the winner. |
| `zungjung` | `zungjung.ts` | points | Additive patterns, optional five-point minimum, discard responsibility, dealer rotates every hand. |
| `classical` | `classical.ts` | points and doubles | Everyone scores, the non-winners settle differences, and payments involving East double. |

`variants/shared.ts` has the helpers every variant uses: `readings(ctx, forms)` enumerates the ways a winning hand splits into sets, plus `suitProfile`, `isClosedHand`, `nineGates`, and `item(...)` to build a `ScoreItem`. The newer tables share defaults and reading comparisons in `variants/traditional.ts`. The target number of sets comes from `forms.sets` (default 4, Taiwanese 5), so the deal size is `3 * sets + 1` before the first draw.

## Three-player Riichi

The Sanma table uses the [Tenhou three-player rules](https://tenhou.net/man/) for the tile set, North timing and indicators. As in other Japanese three-player games, house settings vary. The defaults here are 35,000 starting points, a 40,000 target (a starting stack above that is its own target), +15 / 0 / −15 placement bonuses and tsumo loss. The +20 / 0 / −20 placement schedule is also available. Two opponents pay their regular self-draw shares. Ron retains the four-player multiplier. Honba add 200 to a win and the total ready-hand payment at a draw is 2,000.

- Use `seatCount(config)` for the table, room and host. In an active hand use the actual player or point array length. `dealOrder(dealer, size, players)` deals packets to that many players. Three deals make a wind before repeats.
- `wallTiles(rules)` and `isValidWall` account for `excludedKinds`. Sanma removes kinds 1–7. The 18-tile reserve contains eight replacements and five pairs of indicators. The first indicator is at index 98. `doraFromIndicator(kind, rules.kita)` cycles 1 and 9 Characters.
- `TurnOptions.kita` lists legal North IDs. The engine offers opponents a Ron window on a declaration before canceling Ippatsu and giving the replacement. A claimed North is marked `robbedKita` and gives no Robbing a Kan yaku. Extracted tiles occupy the public bonus row (`flowers`), outside the sets. They count for visible copies, Kita and dora. A replacement win earns Rinshan.
- `scoreHand({ variant: 'sanma', hand: '123456p34578s99m', win: '9s', tsumo: true, rinshan: true, kita: '4z', dora: '3z' })` scores the coached example. `packages/engine/test/sanma.test.ts` covers all eight replacements, simultaneous claims, round rotation, points and exact replay.

## Xiangyang Kawuxing

Sources disagree, and every town has its own table, so this is a documented house ruleset. The rule book guide (`packages/client/src/rules/kawuxing.ts`) tells players which parts are ours. Read while choosing: [Maigoo](https://m.maigoo.com/citiao/281441.html) and [5158wan](http://www.5158wan.com/news/201810/7653.html), which both describe the Xiangyang limits, [Moegirl](https://mzh.moegirl.org.cn/三人麻将) on Hubei tables in general, and [3DM](https://shouyou.3dmgame.com/gl/202269.html) on a commercial app.

| Rule | Here | Where it comes from |
| --- | --- | --- |
| Pattern values | All Pungs, Open Fourth, kong draw, kong discard, robbed kong, last tile and reveal ×2. Hidden Fourth, Seven Pairs, Little Three Dragons, All One Suit and One in Hand ×4. Luxury and Big Three Dragons ×8. Double Luxury ×16. | Maigoo and 5158wan |
| Five Star | ×4, option ×2 | Maigoo says ×4, the other two ×2 |
| Limit | ×8 for each payment, the reveal included. Double Luxury pays ×16. Options ×16 and ×32. | Maigoo and 5158wan. The higher limits are ours. |
| Throwing into an open hand | The discarder pays both shares, unless their own hand is open | Maigoo, 5158wan and 3DM |
| Kongs | Concealed 2 from each, added 1 from each, on a discard 2. Each further kong in a row doubles. | All of them |
| Drawn hand | The first to reveal pays each opponent | Maigoo and 5158wan. The flat 1 point is ours. |
| Reveal needs 12 tiles left | Yes | Our choice, as is showing the whole hand and allowing it after a pung |
| Reveal doubles kong payments, and doubles once when both sides are open | Yes | Our choice. 5158wan doubles wins only. |
| A passed win | Blocks discards until your next discard | Our simplification of 漏胡 |
| Two to win | A preset: a discard needs a hand worth ×2 | Moegirl |

Left out: 买马, 漂, the three-suit version and multiplying by revealed tiles.

- **Flow.** `CoreRules.reveal: { minWall }` adds it to the shared loop, for any ruleset. `TurnOptions.reveal` lists the discards that may lay the hand open and `{ type: 'discard', tile, reveal: true }` does it. `PlayerState.reveal` then locks the hand like riichi: the draw goes back, no pungs, and only kongs that keep the waits. What it is worth is up to the variant (`WinContext.revealed`).
- **What is public.** The discard event carries the tiles laid open, and `PublicPlayer.reveal` holds them with their waits. A tile drawn since is in neither. `seenCounts` counts the open tiles.
- **Bots.** `openWaits(view)` is every kind an open hand waits on. A bot throws one only when it has nothing else, at any level, and neither pungs nor kongs its way into having to. `wantsReveal` weighs the unseen winning tiles. Playing the same walls both ways showed that revealing gains with about seven or more, loses with a narrow wait, and is worth little once somebody else has revealed. If you change payments or the limit, measure it again. Bots also often turn down a thin or plain ready hand to build a better one. Over 4,800 hands, staying ready at those points was worth 0.8 points less.
- `scoreHand({ variant: 'kawuxing', hand: '123p22789s666z46p', win: '5p', reveal: true })` is a Five Star in an open hand, ×8. `packages/engine/test/kawuxing.test.ts` covers the flow, the payments and what stays hidden.

## Wild tiles: Hangzhou and Wuhan

`CoreRules.wild` names the kind that stands in for any tile of a concealed hand, or says `'flipped'` when one is turned over each hand. `core/wild.ts` has the order (9 → 1, North → East, White → Green, Red → Green) and the forms. The kind in play is `hand.wild` in the engine and `view.wild` in a view, with `indicator` when a tile was turned over.

- **Hand forms need the wild kind.** In anything that analyses a hand, use `formsOf(view)` or `handForms(rules, wild, melds)`, not `rules.forms`: they add the wild kind, leave out the patterns that the calls made so far rule out (`loose`), and mark Red Dragons as tiles that fit nowhere where they are kongs (`idle`). `hand/agari.ts` and `hand/shanten.ts` take it from there.
- **Calls use natural tiles only.** A discarded wild tile can't be claimed. With `wildStopsCalls` (Hangzhou), nobody else may call anything until whoever threw a wild tile has thrown again.
- **One-tile kongs** (`soloKongs`, Wuhan) reuse Sanma's `kita` action, `TurnOptions.kita` and the public `flowers` row, but nobody can rob them. Such a tile can't be discarded.
- **Which tile a wild one stands for** is in the reading: `HandGroup.wild` lists the places, and the result sheet, the table and the coach all show it. `WinRecord.wild` is the kind that was wild. Readings multiply quickly with several wild tiles, so `decomposeWild` prunes and stops at a limit, and a scorer whose score doesn't depend on the split asks for one reading (`bestReading`'s last argument).
- **A wait on any tile** pays in Hangzhou, so a win can be worth turning down. A bot plan with `anyTile` measures the distance to that wait, and `holdOut` in `bot.ts` compares it with the win on offer. It is the one case where a bot, or the coach, doesn't take a win.
- **Hangzhou** doubles for the any-tile wait (爆頭), each wild tile floated (財飄), a win after a kong, Seven Pairs, a hand without a wild tile, and each four of a kind in Seven Pairs. The dealer's multiplier climbs 2, 4, 8 with repeat deals, or stays at 8.
- **Wuhan** pays `base × 2^doubles`, with the winner's and the payer's own doubles counted together (`share`). One player pays 300 at most, or 400 if all three reach the limit. An ordinary win holds one wild tile at most and needs a pair of 2s, 5s or 8s. A big win needs neither. The starting stack is 2,000 because payments swing so widely: at 1,000, three bot matches in four left somebody below zero.
- `scoreHand({ variant: 'hangzhou', hand: '123456m789p123s5z', win: '9s', tsumo: true })` is an any-tile wait. In Wuhan say which tile is wild, and lay kongs down with `solo`: `{ variant: 'wuhan', wild: '5p', solo: '7z', … }`. `packages/engine/test/scoring-wild.test.ts` has the cases, and `wild-hand.test.ts` checks the analysis against brute force.

The rules of both games vary between districts and apps. The sources are in the README, and the guides state the version played here.

## American Mahjong

The [American rules overview](https://www.ymimports.com/pages/how-to-play-american-mahjong) describes the Charleston, natural tiles, joker exchanges and payments. Our Garden card uses original patterns independent of any annual league card. The engine prevents exposures incompatible with the card and handles calls directly. There is no manual dead-hand challenge.

- `variants/american-card.ts` expands 26 lines into 1,331 concrete targets. `variants/american.ts` shares these between scoring, allowed exposures and recommended plans. Every group must match the line exactly. A joker can replace a tile only in an identical group of at least three. All eight flowers and seasons are interchangeable.
- `Variant.card` supplies waits, progress and exposures. Card hands have exactly 14 tiles including exposures. The 34-kind conventional shanten calculation cannot evaluate a card. `packages/ai/src/american.ts` weighs compatible lines from the player's own rack and public information, and `packages/client/src/tutorial/american.ts` puts its plan into words. A natural win doubles the card value except in Singles and pairs. The discarder pays twice, everyone else pays once. After a self-draw or winning exchange each opponent pays twice.
- `AmericanPlan.neededJokers` counts the extra jokers a line requires even if every unseen natural arrives. The coach skips exhausted naturals and gives priority to singles and pairs that jokers cannot fill.
- `core/card.ts` implements simultaneous passes, including blind forwarding on the last pass of each round. One vote to stop cancels the second round. Opposite players exchange the smaller of their two courtesy offers. No joker passes. `redeem` swaps a matching natural for a joker in any exposure and may give the player a win before discarding.
- Try `scoreHand({ variant: 'american', hand: '333m333p333s12f11z', win: '1j', tsumo: true })`. Three bridges pays 25 doubled from each opponent. The default match lasts four hands. Straight to play skips the Charleston.

## Mahjong Competition Rules

The [World Mahjong Organization rules](https://www.mindmahjong.com/adobe/MCR2021.pdf) describe the 81 scoring patterns. `mcr-fan.ts` defines them, `mcr-shapes.ts` handles knitted hands and `mcr-combinations.ts` combines compatible groups. `mcr.ts` scores each reading separately. `core/last-copy.ts` counts the three exposed copies needed for Last Tile, including a proposed discard in hints. Concealed kongs remain hidden until settlement.

The winning hand needs eight fan before flowers. Everyone pays eight base points. The discarder adds the full fan total including flowers, or all three add it on a self-draw. The default match plays sixteen hands. Matches that long or longer award [placement points shared by tied players](https://www.uppsalamahjong.se/tournaments/2018_Uppsala). Winds rotate at fixed seats. Flower replacement is automatic. This implementation omits tournament time penalties and physical reseating.

## The Variant interface (`core/variant.ts`)

- **Identity:** `id`, `name`, `native` (e.g. 立直麻雀), `tagline`, `description`, `pointsLabel`.
- **Options:** `optionDefs` (bool or select, each with a default), `presets` (named rules) and `formats` (named matches: how long and for how much). Options with `group: 'match'` belong to the match, the rest to the rules. `matchHands(opts)` says how many hands that makes, exactly or at least. See [Match formats](#match-formats-variantsmatchts).
- **`coreRules(opts)`:** the flags the shared loop understands (`CoreRules` in `core/types.ts`): honors, bonus tiles, red fives, dead wall, hand forms, which calls exist, `multiWin`, furiten style, riichi, `reveal` (laying a ready hand open), dora kinds, abortive draws, `bloodyBattle`, `missingSuit`, `exchangeThree`, `wild`, `soloKongs`, starting points, `stakes`, `bust`, `pointValue`.
- **`evaluate(state, ctx)`:** score a complete hand. `ctx` is a `WinContext`: concealed tiles including the winning tile, melds, flowers, winds, and every situational flag (riichi, ippatsu, rinshan, chankan, haitei, …). Returns `null` if the tiles are not a complete hand, otherwise a `WinEvaluation`:
  - `valid` (+ `invalidReason`), for example no yaku, under the minimum faan, or holding the missing suit
  - `items: ScoreItem[]` with `key`, English `name`, `native`, `value` and `unit`
  - `summary`, for example `{ han, fu }`, and `title` (e.g. "Mangan", "8 faan")
  - `basePoints`, which settlement consumes, and `value`, which picks the best reading and helps the AI
  - `grade`: how big a win this is by the ruleset's own standards, 0 (everyday) to 3 (a limit hand or yakuman). It changes no points; the client sizes the celebration by it, so it never has to know what "Mangan" or "8 faan" mean
  - `groups`: the concealed tiles as the chosen reading split them (sets in tile order, then the pair, with the group the winning tile completed marked). Build it with `withGroups(ctx, reading)` from the reading you scored, so the result sheet shows the split that was paid for: `111222333` is three pungs in one hand and three runs in another. Thirteen Orphans has none.
- **Settlement** works in single stakes; the game multiplies. It uses `winTransfers` (payments per win, aware of simultaneous wins), `exhaustiveDraw`, optional `kanTransfers` (Sichuan, Guangdong and Kawuxing), `dealerRepeatsAfterWin` for custom rotation, `advance` (dealer rotation, honba, pot, game over), `standings`, and `handLabel` ("East 1", "Hand 5").

## Match formats (`variants/match.ts`)

The match options, their labels and most of the formats are built in one file, so they mean the same at every table. None of them changes how a hand scores.

- **Length.** `length` counts wind rounds (1, 2, 4 or 8) and `hands` counts hands. In a second lap of the winds `hand.roundWind` stays 0–3, because scorers read it, and `hand.lap` counts the laps. `handCap` ends a match whose dealer never stops repeating. It allows 24 hands a round and never fewer than 96.
- **Stakes.** `Game.pay` multiplies payments for wins, kongs and draws as it moves the points, and nothing else does. Scorers, bots and `hand.transfers` work in single stakes, so a multiplier cannot change a bot's plans, and kong income that is refunded or passed on is not multiplied twice. `WinRecord.transfers`, `kongPayments` and `payment` events carry what was really paid. `basePoints` and `value` do not, so text that quotes points from a score must multiply by `stakesOf(view)` or say that it is before stakes. Payments to and from the pot are never multiplied.
- **Money.** `money`, in every ruleset, is roughly what everyone sits down with in dollars. `pointValue` turns it into `CoreRules.pointValue`, a round number of dollars for each point. Only the display uses it: the engine, the bots, saves and the wire count points as ever. Competition Rules have no stack, so theirs is worked out from a nominal 200 points.
- **High stakes** is an ordinary stack worth about a million dollars, with stakes (`Tuning.high`) chosen from bot matches: about half a stack changes hands, and somebody goes broke in a fifth to two thirds of them. Riichi, Sanma and Competition Rules have no stakes and swing that much on their own. If you change payments or the bots, measure this again.
- **Going broke.** With `bust`, a match ends after a hand that leaves anyone below zero. It is checked once the whole hand is settled, so a seat can dip below zero during a hand and recover. Exactly zero plays on. Riichi and Sanma keep their old key for it, `tobi`, on by default.
- **Riichi and Sanma.** No stakes: riichi sticks and honba are fixed amounts, and placement bonuses are counted in thousands. A starting stack above 40,000 is its own target, without oka. Matches never go past North, so those of four rounds or more have no extra round.
- **Competition Rules.** Length and money only. Scores start at zero, so there is no stack to lose.
- **Knockout stacks** are tuned so that 80% or more of bot matches end with somebody broke before the cap. If you change payments or the bots, measure this again.

The client's side is `state/match.ts`. It finds the preset and format that a table's options amount to and words the length and the stakes for setup, the lobby, the table menu and the rule book. `state/money.ts` writes every amount a player sees, in points or dollars, and `state/winnings.ts` keeps the record of solo matches played for money.

## Recipes

### Add or change an option

1. Add an `OptionDef` to the variant's `optionDefs`, with a `default`. The setup screen (`ui/table/ChooseGame.tsx`) builds its controls from `optionDefs`. Give it `group: 'match'` if it is about the match and not the rules.
2. Read it in `coreRules(opts)` (for flow) or in `evaluate`/settlement (for scoring). `defaultsOf(variant)` fills in missing values.
3. Update any `presets` that should set it, or `formats` for a match option. A format may set only match options.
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
   `HandSpec` (`testing.ts`) covers melds (`'pon:555z'`, `'chi:234m'`, `'ankan:1111p'`), flowers, dora, ura, the riichi flags, `missingSuit` and the wild tile (see [Wild tiles](#wild-tiles-hangzhou-and-wuhan)). Use `openingDiscard: true` for Earthly Hand on East’s first uninterrupted discard in Hong Kong, Chinese Classical and Zung Jung. This also sets `renhou`, which covers any uninterrupted discard before the winner’s first draw. Robbing a North extraction in Sanma qualifies for neither.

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
6. tiles that stand for the ruleset in `ui/ruleArt.ts` and `ui/Learn.tsx`, and its row of discards in `POND_SHAPE` (`scene/layout.ts`)
7. payment wording in `rules/scoring.ts`, if the general text doesn't fit
8. scoring tests, the digests in `match.test.ts`, and the simulation
9. new CJK for headings in `UI_CJK`, and the lists in the README and here

The setup screen lists `VARIANT_LIST` automatically, for games with the house and with friends.

## What a hand could win on (`core/outlook.ts`)

A hand one tile from complete is not always a hand that can win: Riichi needs a yaku, Hong Kong a minimum faan, Shanghai a qualifying pattern, Sichuan an empty missing suit. Anything that tells a player or a bot "you are ready" must ask the scorer, not count tiles.

- `previewWin(view, { concealed, kind, tsumo, melds?, riichi?, reveal? })` evaluates a hypothetical win for the viewer with the variant's own `evaluate`. It uses only the viewer's tiles and public facts.
- `waitOutlook(view, concealed, { melds?, riichi?, reveal? })` lists every tile that completes the shape, with the evaluation for a win by discard (`ron`) and by self-draw (`tsumo`), each null when that win would not be legal, and the scorer's `reason`.

Neither considers furiten or situational bonuses (last tile, replacement draws, ippatsu, ura dora). The view carries furiten separately: `view.furiten` and `view.furitenWhy` (`discards`, `passed`, `riichi`).

`readyDrawCount` uses the same scorer to check a hypothetical draw and discard. It applies Riichi's discard restrictions and furiten and requires an unseen winning copy after accounting for the hypothetical draw. It counts individual copies supplied by the caller's visible-tile tally. In Competition Rules, include `proposedDiscards` in the outlook. Throwing back the third copy exposes it, so the fourth can earn Last Tile even when the hand shape stays the same.

`drawOutlook(view, discard)` checks a legal final discard assuming nobody wins on it. It uses the same `Variant.drawStatus` as draw settlement with only the player's tiles and public information. Riichi and Sanma check tenpai and Nagashi Mangan. Sichuan checks the missing suit and the best qualifying ready-hand value. The outlook cannot predict who else pays.

In Riichi and Sanma, `view.fourKansAbort` signals a pending restart when several players have made four kans and abortive draws are enabled. A win on the replacement draw or the next discard still counts. Otherwise the hand ends without an exhaustive draw payment. Bots and hints skip future waits and riichi recommendations here.

## The bots (`packages/ai`)

`decide(view, persona, rand)` returns an `Action` from a `PlayerView` alone. That is what lets the same bot run in the browser, on the server, and as the practice coach.

- **Plans** in `bot.ts` cover free hands, flushes, all pungs, seven pairs, all simples and nearby Thirteen Orphans hands. They respect the ruleset's target set count and whether a quad can count as two pairs. The bot estimates each plan's chance and value. Between discards that leave the same hand, a tile the plan cannot use goes first.
- **Win chance** (`winChance` and `readyChance` in `analysis.ts`) is one model for every distance from ready: the wall that is left is shared between the steps still to take, each step needs one of its tiles to arrive, and then the ready hand has to win. A ready hand is judged by its unseen winning tiles, so a three-tile wait beats a one-tile furiten wait, and a ready hand beats a hand one step back with wide acceptance. Later steps accept fewer tiles for a narrow plan: `breadth` is the share of tiles in play the plan can use, and `SHAPE_BREADTH` cuts it further for All Pungs and Seven Pairs. Seven Pairs is also discounted for its pace (`PAIRS_PACE`): it cannot call. Without those two, every bot in a ruleset that restricts winning hands sits on pairs until the wall runs out.
- **Ready hands are judged by the engine.** A hand one tile from complete is scored once with `waitOutlook` for all plans. The bot checks furiten, including the proposed discard, and the visible copy counts. It discounts the estimated value of unfinished plans when comparing them with a known legal wait.
- **Final discard.** The bot preserves Nagashi Mangan and draw readiness, then compares danger against all active opponents, even those with closed hands. Guangdong sets `CoreRules.noDiscardWins` because only an added kong can be robbed. American players can safely discard a joker.
- **Calls** must bring the hand closer or turn it toward a better plan. The simulation uses actual tile IDs, scores the resulting waits and respects the engine's `kuikaeForbidden` restrictions. A call that leaves the same hand no nearer is passed (a kong excepted). In Sanma, the bot checks for a yakuman wait such as Little Four Winds before extracting a lone North.
- **Defence:** `danger.ts` assesses threats (riichi, three open sets, two or more open sets in one suit from a player who is not discarding that suit) and rates tiles with genbutsu, suji and kabe logic. Open sets count half in a player's first six discards. A discarded tile is proof of safety only where the rules forbid winning on your own discard (`rules.furiten === 'full'`). `foldWeight` weighs pushing against folding. It is the main dial for how many hands end in a draw: fold too readily and nobody wins.
- **What a bot may count.** `seenCounts(view)` counts the tiles face up on the table (own hand, ponds, melds, dora indicators, the tile turned over for the wild one, hands laid open, a winner's winning tile) by tile id. Everything else in play is unseen, wherever it is. At suit-only tables the unseen count for each honor is zero. `packages/ai/test/seen.test.ts` checks that the count matches the tiles really hidden from the seat.
- **`explain(view, persona, rand)`** is `decide` plus what the decision rested on: the plan the move leads to, the plan before a call, how much safety weighed (`fold`), whether safety decided it (`defensive`), and the threats. The coach builds its sentence from this, so it explains the move actually made. `handProgress(view, tiles)` gives the distance to the nearest hand the ruleset can win with.
- **Personas:** `personas.ts` defines eight characters with different aggression and style. `persona(id)` falls back to the first.
- **Levels:** `atLevel(persona, level)` places a character on the skill scale for Easy, Normal or Hard and leaves their temperament alone. `skill` drives every mistake through `lapses`: an error when judging what a discard or a call is worth, calls and riichi that go unnoticed, and threats that register only in part. Mistakes are misjudgements, never random moves, and a win on offer is taken unless holding out is worth more (Hangzhou). At skill 1 nothing is rolled, so the coach (`persona('owl')`) always gives the same advice. `MISREAD_SCALE` in `bot.ts` and the two error sizes in `american.ts` keep a level about equally hard in every ruleset. `SeatSetup.level` carries the level through saves; a seat without one (older saves, a player who is away) plays its best.

`bun run levels all 96` measures the levels: one full-skill player against a cast at each level. That player should take about half the wins at Easy, a third at Normal and a quarter at Hard (a little more in Sanma). Expect a few points of noise, and more draws at Easy.

When you change the bots, compare `bun run sim all 30` before and after (win rate, draws, calls, riichi, deltas per seat). It plays at Hard; `bun run sim all 30 '{}' easy` picks another level. This comparison uses East only where available. Thirty matches is a noisy sample. Watch for sustained increases in the draw rate. Check that the coach still reads well with `bun packages/client/test/advice-sample.ts 3`.

`bun run sim presets 1` runs a full match with each preset’s and each format’s actual options, and checks that it ended the way the format promises. `bun run sim presets 1 hk` keeps to one ruleset, so several can run side by side. Both modes check that the scores plus any deposits on the table balance after every action. Preset mode also replays each action log from its seed and compares the entire final state.
