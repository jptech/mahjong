# Mahjong

Four-player mahjong in the browser, at a 3D table. Play against the house or with friends online, or learn from scratch with guided lessons. Four rulesets share one engine:

| Ruleset | What makes it different |
| --- | --- |
| **Riichi** 立直麻雀 | The Japanese game: yaku, riichi, dora and ura dora, furiten, han and fu scoring, uma and oka. Presets: Standard (hanchan), Quick (east only), Classic. |
| **Hong Kong Old Style** 香港古典麻雀 | Cantonese faan scoring with flowers and seasons, a minimum faan, self-draw doubling and the limit hands. |
| **Sichuan Bloody Battle** 四川血战到底 | 108 suit tiles. You pass three tiles, give up one suit, and winners leave while play goes on until three have won. Kongs pay at once, and settlement at a draw covers flower pigs and players who aren't ready. |
| **Shanghai** 上海麻将 | Flower-heavy scoring with a fence (a cap on every win). By default a win needs a pure or mixed one-suit hand, all pungs, or seven pairs. See the note below. |

Each ruleset has options (17 for Riichi), presets, and an in-game rule book with worked examples. Every hand in those examples was scored by the real engine.

## Learning to play

- **Lessons** (*Learn to play* on the title screen). Each lesson is one short hand at the real table, with a coach card that explains each step and waits for you. The basics come first: tiles and turns, pung, chow and winning on a discard, and kongs. Then there are lessons for each ruleset: yaku, dora and riichi, then calling and furiten, for Riichi; flowers and faan for Hong Kong; exchange, missing suit and the bloody battle for Sichuan; flowers and the fence for Shanghai. The walls are stacked so every lesson plays out as written. The other players follow a script, and the coach highlights the tile or button it is talking about. A wrong move gets a gentle nudge and isn't played. Finished lessons are ticked off.
- **Coached game**. A normal game against the house, where the coach suggests a move at every decision and gives the reason in one sentence. The reason might be "it doesn't fit the hand you're building, Mixed One Suit (bamboo and honors only)", or that a tile is safe against a player close to winning, or which tiles you would then be waiting on. Turn it on in Settings, from the in-game menu, or with *Coached game* on the Learn screen.
- **Tile names**. Hover over any tile, or tap it on a touch screen, to see its name, its Chinese name and its kind: in your hand, in a discard pile, in a meld, on the result sheet or in the rule book. On your turn the same card also shows the discard hint, if hints are on. Turn it off with *Name tiles* in Settings.

## At the table

- **Automatic play**. Switches beside your hand play the routine moves: *Auto-win* (A) takes any win the moment it is offered, *No calls* (N) passes on every pung, chow and kong, and *Auto-discard* (D) throws back each tile you draw until the hand ends. None of them ever passes up a win. After riichi, a discard you have no choice about is made for you.
- **Winning**. The winning tile goes down, the hand turns over in the sets it was scored as, and the points count across. The bigger the hand, the bigger the moment. Click, or press Enter or Space, to go straight to the score.
- **Reading the discards**. A shaded discard was drawn and thrown straight back; an unshaded one came out of the hand. Turn the shading off with *Shade drawn discards* in Settings.
- **Room ambience**. Quiet rain while you play. Turn it off in Settings.

## Running it

Requires [Bun](https://bun.sh) 1.5+.

```sh
bun install
bun run dev        # game server with hot reload at http://localhost:3000 (single-player and online)
bun run start      # the same server in production mode
bun run build      # static build in dist/ (plays offline against the house on any static host)
bun test           # engine, AI, host, server and lesson tests
bun run typecheck
bun run sim all 5  # bot-vs-bot games for every ruleset, with stats
```

Server environment variables: `PORT` (default 3000), `HOST`, `DATA_DIR` (default `./data`; running matches are saved there and survive restarts), `PERSIST=0`, `GRACE_SECONDS` (how long a disconnected player keeps their seat; default 90).

URL flags for development: `?autoplay` lets the house play your seat, `?autoplay=hold` also stops at each hand result, and `?debug` exposes the app state as `globalThis.__mj`.

Lesson tools: `bun packages/client/test/drive.ts [lesson-id]` plays a lesson headlessly and prints its log. `bun packages/client/test/advice-sample.ts [games]` prints one example of each kind of coach advice from bot games, for reading the wording in bulk.

## How to play online

Choose **Play online with friends**, then **Create a room**, and share the code or the invite link. The house fills empty seats. The host picks the ruleset, the seats and the turn timer. If a player closes the tab or loses their connection, the house plays safe moves for them until they return. Reloading the page puts them back in their seat.

## Architecture

Working on the code, yourself or with a coding agent? Start with [AGENTS.md](AGENTS.md): commands, the repo map, the rules that keep the design sound, and how to verify a change. Deeper notes are in [docs/](docs/): [architecture](docs/architecture.md), [rulesets and bots](docs/rulesets.md), [client](docs/client.md) and [lessons](docs/lessons.md).

```
packages/
  engine/    rules: tiles, hand analysis, the deterministic game loop, four variant plugins
  ai/        the house players: eight personas over a shared shanten / efficiency / defence core
  protocol/  wire messages and validators shared by client and server
  host/      MatchHost: engine + bots + timers + autoplay; transport-agnostic, runs in browser and server
  server/    Bun.serve WebSocket lobby: rooms, seats, reconnect tokens, persistence, rate limits
  client/    Preact UI + three.js table; lessons and coach in client/src/tutorial
scripts/     simulation, static build, asset pipelines (fonts, glyphs, images, Codex art prompts)
```

**Engine.** All state is plain data, and every random choice comes from a seeded RNG, so `Game.replay(config, seed, actions)` reproduces any match exactly. Each turn the engine lists the decisions waiting on each seat with their legal options. Callers submit actions, and the engine rejects any action that isn't one of those options. Variants plug in through one interface: `coreRules` flags (honors, flowers, chi, kan, furiten style, bloody battle, exchange, missing suit, …) drive the shared game loop, and `evaluate` / `winTransfers` / `exhaustiveDraw` / `advance` / `standings` handle scoring and progression.

**Information boundary.** `projectView(state, seat)` and `redactEvent(event, seat)` are the only way state leaves the engine. Concealed tiles become `HIDDEN`, and the wall order is never sent. A client cannot learn what it shouldn't, even by reading the network.

**One host for both modes.** Single-player runs `MatchHost` in the browser behind the same `MatchTransport` interface that the online client uses. Decisions carry a decision id, so stale or duplicate submissions are ignored. Timeouts and disconnected players fall back to the AI. A match serializes to its seed plus its action log. That one format is the browser save and the server's crash-safe persistence.

**Lessons on the real engine.** A lesson is data: a ruleset config, a wall plan (each player's starting hand and the order of later draws, the dead wall and the dora), the other players' scripted choices, and a list of coach beats. `stackWall` in the engine turns the wall plan into a full, valid wall permutation for any dealer seat, and `Game.create` accepts prepared walls, so a lesson is an ordinary match. `MatchHost` takes a `botPolicy` hook for the scripted players. The tutorial runner sits between the host and the UI as a `MatchTransport`. It pauses the scheduler while you read, limits your options to the move the beat asks for, and moves on when the engine's events show that the beat is done. A test plays every lesson to the end and checks that no beat is skipped.

**Rendering.** All 168 tile slots are one `InstancedMesh`. A custom physical-material shader draws the two-tone ivory and jade body, the face from a canvas-built atlas, ink roughness, and per-tile highlight and dim. Layout is a pure function from a `PlayerView` to keyed placements, and the scene animates between layouts. Engine events rename keys (wall slot → hand → pond) so tiles fly along believable paths. Tile faces are drawn procedurally: glyphs are extracted from Kaisei Decol and set into SVG. Bonus tiles and the 1-bamboo bird use generated paintings.

The table renders on demand. Lesson hints pulse briefly, then stay lit while the table is idle. During sustained slow animation the renderer lowers resolution and shadow detail for the current table. Battery saver selects the lightest mode immediately, using simpler bevels, diffuse lighting and contact shadows. Tile artwork and UI text stay the same across modes.

## The Shanghai ruleset

Shanghai mahjong has no single standard: flower counts, fan values, bases and fences differ from family to family and district to district. This app plays one clearly defined house ruleset. By default a win must be pure one suit, mixed one suit, all pungs or seven pairs (*qing hun peng*), or a limit hand. Flowers and certain pungs and kongs add points, and the fence caps every win (100 points by default). The in-game rule book documents it exactly, and the options cover the most common variations. Your home table may still differ.

## Sources

Rules were checked against these references. Where traditions disagree, the rule book says which choice this table makes.

- [Japanese mahjong](https://en.wikipedia.org/wiki/Japanese_mahjong)
- [Hong Kong mahjong scoring rules](https://en.wikipedia.org/wiki/Hong_Kong_mahjong_scoring_rules)
- [Scoring in mahjong](https://en.wikipedia.org/wiki/Scoring_in_Mahjong)
- [Mahjong](https://en.wikipedia.org/wiki/Mahjong)

## Assets

- **Artwork** (title key art, backdrop, the eight player portraits, flowers, seasons, and the 1-bamboo bird) was generated for this project with Codex image generation. The prompts are in `scripts/art/*.txt`, and `scripts/art/run.sh` regenerates them. `scripts/assets/process-images.py` (`uv run --with pillow`) trims and encodes them to `assets/img/*.webp`.
- **Fonts**: [Kaisei Decol](https://fonts.google.com/specimen/Kaisei+Decol) and [Alegreya Sans](https://fonts.google.com/specimen/Alegreya+Sans), both SIL Open Font License, self-hosted under `assets/fonts` (`bun scripts/assets/fetch-fonts.ts`). Tile glyph outlines are extracted from Kaisei Decol by `scripts/assets/glyphs.py`.
- **Sound**, the rain outside included, is synthesized at runtime with WebAudio. There are no audio files.
