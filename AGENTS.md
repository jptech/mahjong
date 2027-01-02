# Working on this repo

Browser mahjong has fourteen rulesets (Riichi, Hong Kong Old Style, Sichuan Bloody Battle, Shanghai, Taiwanese 16-Tile, Guangdong Push Down, Zung Jung, Chinese Classical, Sanma, Kawuxing, Hangzhou, Wuhan, American and Mahjong Competition Rules) on one deterministic engine, a three.js table, games with friends (hosted in a player’s browser, or on a Bun WebSocket server), and guided lessons with a coach, in English and Simplified Chinese. `README.md` describes the product. This file says how to work on it. Read the relevant notes in `docs/` before changing an area.

| Changing | Read first |
| --- | --- |
| a ruleset, scoring, options, the engine or the bots | [docs/rulesets.md](docs/rulesets.md) |
| how a match runs: host, transports, the wire protocol, saves | [docs/architecture.md](docs/architecture.md) |
| playing with friends: codes, connections, the relay, the public services | [docs/multiplayer.md](docs/multiplayer.md) |
| what multiplayer gets next: a broker of our own, a server, matchmaking | [docs/multiplayer-opportunities.md](docs/multiplayer-opportunities.md) |
| where the game runs: the Pages workflow, a server of our own | [docs/deployment.md](docs/deployment.md) |
| screens, the 3D table, styles, art, fonts | [docs/client.md](docs/client.md) |
| lessons, drills or the practice coach | [docs/lessons.md](docs/lessons.md) |
| any words a player sees, or a language | [docs/localization.md](docs/localization.md) |

## The bar

The owner wants a finished, polished game, not a demo. A change is done when it works in every ruleset it touches, has tests where logic changed, and has been looked at in the browser if anything visible changed. Finish one thing completely before starting the next. Report exactly what you verified and what you could not.

Keep this file and `docs/` true. When a change moves a path, renames a command, or bends one of the rules below, update the docs in the same change.

## Commands

Use Bun 1.5+ for everything JS/TS (not npm, node or yarn). Use `uv run --with <pkg>` for Python.

```sh
bun install
bun run dev                     # server + client with hot reload on :3000 (PORT=4600 bun run dev for another port)
bun run typecheck               # ~0.2 s (TypeScript 7)
bun test --parallel=4           # every package, or bun test packages/engine
bun run test:quick              # the second's worth of them that the deployment waits for
bun run e2e                     # friends at one table, each in a real browser (half a minute, needs Chrome; --soft without graphics, --public with the real services, --live on the published page)
bun run sim all 4               # bot-vs-bot games for each ruleset with stats and point checks
bun run sim presets 1           # full match per preset and match format with point conservation and exact replay checks (add a ruleset id for just that one)
bun run levels all 96           # how hard Easy, Normal and Hard are in each ruleset
bun packages/client/test/drive.ts basics-1    # play one lesson headlessly and print its log (--ranks: what each discard would leave)
bun packages/client/test/advice-sample.ts 2   # one example of every kind of coach advice (--hands shows the hand each was said of, --zh says it in Chinese)
bun run perf                    # what a frame of the 3D table costs at each quality level (needs Chrome)
bun run build                   # static client in dist/: everything, with tables hosted in the players' browsers
```

Run typecheck, tests and the simulation after every meaningful change. The full suite needs loopback sockets for its online matches.

## Map

```
packages/engine    rules only, no I/O
  tiles.ts           tile ids, kinds, notation parser
  hand/              agari (complete hands), shanten, waits
  core/game.ts       the game loop: phases, decisions, claims, settlement
  core/view.ts       projectView / redactEvent: what one seat may see
  core/outlook.ts    waitOutlook / previewWin: which waits could really win, by the variant's scorer
  core/stack.ts      stackWall: prepared walls for lessons and tests
  core/card.ts       Charleston phases and joker exchanges
  core/wild.ts       wild tiles: which kind, and the hand forms that go with it
  core/last-copy.ts  public evidence for Last Tile
  core/deal.ts       shared deal order for the engine, prepared walls and animation
  core/variant.ts    the Variant interface every ruleset implements
  variants/          one entry per ruleset, index.ts (registry), match.ts (length, stakes, money, going broke, formats), shared.ts and traditional.ts (helpers)
  testing.ts         scoreHand({...}): score a hand from notation without a game
packages/ai        house players: bot.ts (decide, explain, handProgress), analysis.ts, danger.ts, personas.ts (the cast and the difficulty levels)
packages/protocol  wire types and validators: GameUpdate, ClientMessage, ServerMessage, the quick phrases
packages/host      MatchHost: engine + bots + timers + autoplay + saves; runs in browser and server
packages/server    rooms.ts (Lobby, Room, Session; protocol notes at the top), persist.ts and util.ts also run in a browser that hosts a table; files.ts, server.ts (Bun.serve), main.ts only on the server
packages/client    Preact + @preact/signals + three.js
  ui/                screens (Title, Online, Join, Learn, Drills, Rules, Settings), Chat, Pairing, Sheet (dialogs), icons, stage.ts (the one 3D table, lent to each screen); ui/table/ is the table before and after a game, with the house or friends; ui/game/ is the in-game HUD
  state/             session.ts (match ↔ stage ↔ HUD), match.ts (a table's preset and format, in words), money.ts (amounts in points or play money), winnings.ts (money won from the house), auto.ts (auto-win and the other switches), settings, storage keys, app routing, call words, hints, people.ts (who sits where, by name), solo.ts (the table set up to play the house), tables.ts (open, join and come back to a table with friends), talk.ts (quick phrases, connections in words)
  scene/             stage.ts (renderer, camera, picking), framing.ts (where the table, people, cards and a phone's rack go at each screen size), layout.ts (view → placements), rack.ts, bare.ts (a table without tiles), tiles.ts (instanced tiles), table.ts, rooms.ts (the rooms, as data), room.ts (reflections and cast shade), dice.ts, celebrate.ts (a win's glow, and its petals or banknotes), quality.ts (what each quality level spends)
  net/               transport.ts (interface), local.ts (single-player + save), online.ts (the client of a lobby), links.ts (ways to reach one), host.ts (a lobby in this page), meet.ts, rtc.ts, relay.ts, bus.ts, … (two browsers finding each other: docs/multiplayer.md)
  tutorial/          lessons.ts, strategy.ts, runner.ts (TutorialMatch), judge.ts (how good a move is), drills.ts, coach.ts, solve.ts, play.ts, american.ts (what the coach says about a card hand), local.ts (a lesson in the player's language), types.ts
  rules/             content.ts and imported guides (rule book), scoring.ts (result-sheet explanations), split.ts (a win in its sets), local.ts (the book in the player's language)
  i18n/              index.ts (t, tr, setLang), detect.ts (languages, first choice), zh/ (every word in Chinese)
  tiles/names.ts     tile names for people ("5 Dots", 五筒)
  art/ audio/        procedural tile faces and atlas; synthesized sound
  styles.css         all styles
scripts            simulate.ts, levels.ts, perf.ts, e2e.ts, chrome.ts (headless Chrome for the last two), build.ts, assets/ (fonts, glyphs, images), art/ (image prompts + run.sh)
assets             fonts/, gen/ (original generated PNGs), img/ (WebP the game loads)
```

## Rules that keep the design sound

1. **The engine is pure and deterministic.** All randomness comes from the seeded `Rng`. Nothing in `packages/engine` uses `Math.random`, `Date`, the DOM or I/O. State is plain JSON-serializable data, and `Game.replay(config, seed, log)` reproduces any match exactly.
2. **Hidden information stays in the engine.** Clients and bots receive only `projectView(game, seat)` and `redactEvent(event, seat)`. Bots decide from a `PlayerView`, never from `GameState`. Never put the wall order, other players' concealed tiles or RNG state into views, events or protocol messages. Hints, tips and the coach count only tiles face up on the table and in your own hand (`seenCounts(view)`), and say "unseen", not "left".
3. **The engine decides what is legal.** `Game.decisions()` lists who must act and their options, and `Game.act` rejects anything else with `IllegalActionError`. The UI and the bots choose from `view.options`. Don't re-derive legality in the client. That includes "you are ready": a hand one tile from complete may still be unable to win (no yaku, too few faan, the wrong pattern, furiten), so hints, the coach and the bots ask `waitOutlook` and `view.furitenWhy` instead of counting tiles.
4. **Rulesets plug in; the loop stays shared.** Behaviour specific to a ruleset lives in `variants/<id>.ts` behind the `Variant` interface. A new kind of game flow becomes a `CoreRules` flag that variants set. Don't branch on `variant === '…'` in `core/game.ts`, the host or the client.
5. **A save is a seed plus an action log.** Browser saves (localStorage) and server persistence (`data/matches`) both replay through the current engine. A change to dealing, RNG use or legal options makes old saves replay differently, or fail (the save is then dropped). That is fine during development, but say so when you make such a change.
6. **The rule book is the engine's spec.** `packages/client/src/rules/content.ts` states what the engine does, including option defaults. Change both together, and the Chinese under `i18n/zh/rules/` with them. Result-sheet explanations look up the engine's `ScoreItem` names in the rule book, so keep those names in step.
7. **One transport interface.** The UI reaches a match only through `MatchTransport` (local, online, tutorial). Single-player features should work online without UI changes.

## Conventions

- TypeScript is strict, with `noUncheckedIndexedAccess`. Imports use explicit `.ts`/`.tsx` extensions. Across packages, import `@mahjong/<pkg>`, never a relative path. Fix types instead of casting, and don't use `any`.
- Dependencies are deliberately few (preact, @preact/signals, three). Don't add one without a strong reason.
- Each file opens with a short comment saying what it is for. Comments explain why, not what.
- Tests use `bun:test` in `packages/<pkg>/test/`. Tile notation: `parseTiles('123m456p789s11z')`, `0p` is the red five, `1234f`/`1234y` are flowers/seasons. `scoreHand({ variant, hand, win, melds, tsumo, … })` scores a hand directly.
- UI text: sentence case, plain English, short.
  - Name tiles with `tileInfo`/`tileWords` from `tiles/names.ts`. The suits are Characters, Dots and Bamboo.
  - Name calls with `callWord(variant, kind)` from `state/words.ts` (Pon in Riichi, Pung in Chinese rules).
  - Native terms (立直, 自摸) appear beside the English, not instead of it.
  - Write it as a whole sentence through `t('…')`, never in pieces, and add its Chinese to `i18n/zh/messages.ts` in the same change. Names and labels from the engine go through `tr`, with their Chinese in `i18n/zh/data.ts`. Compare ids, never words.
  - The game is just "Mahjong": no stereotyped "oriental" names or branding.
- Styles live in `packages/client/src/styles.css`. Use the `:root` tokens for colour, fonts (`--display`, `--ui`), the `--t-*` type scale and `--ease`. Respect reduced motion: there is a setting as well as the media query.
- Storage keys come only from `KEYS` in `state/storage.ts` (prefix `mahjong:`).

## Verifying

- Always run `bun run typecheck && bun test`.
- For engine or AI changes, also run `bun run sim all 4`. For scoring changes, add `scoreHand` cases under `packages/engine/test/`.
- For lessons or the coach, `bun test packages/client` plays every lesson to its end and fails if a lesson hides a win from the player. `strategy.test.ts` tries every answer where the learner decides and recounts the numbers in the feedback; `drills.test.ts` checks hundreds of generated exercises by brute force. `drive.ts <id>` prints one lesson's log. `advice-sample.ts 3 --hands` prints the coach's sentences with the hand each was said of, to read in bulk. `coach-facts.test.ts` recounts every number the coach states from the visible table and fails if advice changes with hidden tiles.
- For bot changes, compare `bun run sim all 30` before and after: the share of hands that end in a draw is the number to watch. Then check `bun run levels all 96`.
- For changes to the 3D scene, run `bun run perf` before and after.
- For anything about playing with friends, run `bun run e2e`. Try both editions in a browser: `/?debug` is the server's, `/?p2p&debug` the static site's.
- For anything visible, look at it in a browser:
  1. Start `PORT=<free port> bun run dev` in the background and open `/?debug`.
  2. Check desktop (1440×900), phone portrait (390×844) and phone landscape (844×390).
  3. The console should show no errors or warnings.
  4. Stop the server you started.
- Debug handles:
  - `?debug` exposes `globalThis.__mj = { session, online, atlas, settings, screen, stage }`, all Preact signals. Examples: `__mj.screen.value = 'learn'`; `__mj.session.value.options.value`; `__mj.session.value.clickTile(id)`; `__mj.session.value.act({ type: 'tsumo' })`.
  - `?autoplay` lets the house play your seat. `?autoplay=hold` also stops at each hand result.
  - Saving client code reloads the page to the title screen. Online matches survive `--hot` reloads, except after edits to the lobby code (`rooms.ts`, …), which need a restart.

## Gotchas

- `view.hand` excludes the drawn tile, which is in `view.drawn`.
- Use `forms.sets` (default 4) to size hands. Taiwanese play starts with 16 tiles, needs five sets and a pair, and can have a 17th tile on the rack.
- The host's `botPolicy` is asked about every seat, humans included (lessons use it to script a timed-out player). Return null for seats it should leave alone.
- Decision ids are `${phaseId}:${seat}`. A stale id is ignored (online, the lobby answers `late`; an illegal move gets `rejected`).
- The HUD shows the view only after the 3D stage has animated it (`GameSession`), so prompts never appear before the tiles land. A snapshot update discards queued updates.
- The table renders on demand. Every `Stage` method that changes the scene ends with `this.requestFrame()`. A new one must do the same, or the change appears only on the next pointer move.
- Tile ids: 0–135 are suit and honor tiles (kind = `id >> 2`; the red fives are ids 16, 52, 88), 136–143 are flowers and seasons, and 144–151 are jokers (kind 42, notation `1j`). Conventional hand analysis uses 34 kinds. Card analysis treats all flowers and seasons as kind 34 and keeps jokers separate.
- The lobby runs in browsers too. Keep `@mahjong/server/lobby`, `/persist` and `/util` free of Bun, Node and the file system, and treat every guest's message as hostile.
- `DeadlineInfo.used` is the time already gone when the update left the host, negative while the deal is still being watched. Measure countdowns from when the update arrived, never from the host's clock.
- On a slow line your own discard is on screen before the table has confirmed it (`net/ahead.ts`). If the engine changes what a discard does to the view, `ahead.test.ts` fails.
- Anything that must keep time while the tab is in the background uses `awakeClock()`, not `setTimeout`.
- Use `seatCount(config)` before starting a match and `view.players.length` at the table. Sanma and Kawuxing use three seats, and Sanma an 18-tile reserve. Extracted Norths sit in `flowers`.
- With a wild tile (`view.wild`, Hangzhou and Wuhan), analyse hands with `formsOf(view)`, never `rules.forms`. Wild tiles sort to the left end of `view.hand`. In Wuhan the `kita` action lays a Red Dragon or wild tile down as a kong, and it stays in `flowers`.
- `CoreRules.reveal` (Kawuxing) lets a ready hand be laid open. Its tiles and waits are then public in `players[seat].reveal`; a tile drawn since stays hidden.
- American `exchange` includes passes, votes and offers. Use `options.charleston` and the supplied count. Card wins and exposures must match a Garden card line.
- Competition Rules conceal all four tiles of another player’s concealed kong until settlement. The UI must not assume every meld has visible tile ids.
- Stakes are applied once, in `Game.pay`. Variants, bots and `hand.transfers` work in single stakes; what a `HandResult` says was paid is at the table's stakes. Text that quotes points from a score must multiply by `stakesOf(view)`.
- Some tables play for money (`CoreRules.pointValue`, dollars a point). It is display only. Write every amount a player sees with `state/money.ts`.
- `hand.roundWind` is always 0–3. In a match that goes around the winds again, `hand.lap` counts the laps.
- Sichuan: the dealer draws their 14th tile only after the exchange and the missing-suit choice, and tiles of the missing suit must be discarded first.
- Shanghai, Hangzhou, Wuhan and Kawuxing rules vary from table to table. This game plays one documented house version of each (README, rule book).
- The display font is a subset. CJK characters missing from `UI_CJK`/`TILE_CJK` in `scripts/assets/fetch-fonts.ts` fall back to Songti TC or a system serif. Add prominent ones (headings, seals, stamps, buttons), then run `bun scripts/assets/fetch-fonts.ts`. Chinese headings use a subset of Noto Serif SC, whose characters are collected from the translations: run `bun scripts/assets/fetch-fonts.ts zh` when `localization.test.ts` says one is missing.

## Art

Artwork is generated with Codex image generation:

1. Write a prompt in `scripts/art/<name>.txt`.
2. Run `scripts/art/run.sh <name>`. It runs `codex exec … $imagegen` with GPT-6.2 Sol (`MODEL=` overrides it) and writes `assets/gen/<name>.png`.
3. Open the image and check it.
4. Run `uv run --with pillow python scripts/assets/process-images.py` to write `assets/img/<name>.webp`, the file the game loads.

`packages/client/src/art/glyphs.ts` is generated by `scripts/assets/glyphs.py`, so don't edit it by hand.
