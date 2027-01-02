# Mahjong

[Play Mahjong](https://jptech.github.io/mahjong/) in the browser at a 3D table. Play with friends in the same room or across the world, challenge the house, or learn from scratch with guided lessons. Fourteen rulesets share one engine, and every one comes in matches from a single round to a marathon.

Play in **English** or **简体中文**. The game starts in your browser's language, and the switch is at the top of the title screen.

| Ruleset | What makes it different |
| --- | --- |
| **Riichi** 立直麻雀 | The Japanese game with yaku, riichi, dora and ura dora, furiten, han and fu, uma and oka. Choose Standard, Classic or Tournament rules. |
| **Hong Kong Old Style** 香港古典麻雀 | Cantonese faan scoring, flowers and seasons, limit hands and a three-faan minimum by default. Choose Standard, Club or Casual, or set your own minimum, payout table and liability rules. |
| **Sichuan Bloody Battle** 四川血战到底 | 108 suit tiles. You pass three tiles, give up one suit, and winners leave while play goes on until three have won. Kongs pay at once, and settlement at a draw covers flower pigs and players who aren't ready. |
| **Shanghai** 上海麻将 | Flower-heavy scoring with a fence (a cap on every win). By default a win needs a pure or mixed one-suit hand, all pungs, or seven pairs. See the note below. |
| **Taiwanese 16-Tile** 台灣十六張 | Make five sets and a pair. Score a base plus tai, with bonuses for East and consecutive deals. |
| **Guangdong Push Down** 廣東推倒胡 | 108 suit tiles. No chows. Kongs pay immediately. Win by self-draw or, when enabled, by robbing an added kong. |
| **Zung Jung** 中庸麻雀 | Alan Kwan’s additive scoring system. East rotates after every hand. Who pays for a high-scoring hand can depend on an earlier discard. |
| **Chinese Classical** 中國古典麻將 | Count points and doubles on all four hands. The other players pay the winner and settle differences among themselves. Payments involving East double. |
| **Three-player Riichi** 三人麻雀 | Sanma. Play with two opponents, no Chi and no 2–8 Characters. Keep North or extract it for a bonus and a replacement draw. |
| **Xiangyang Kawuxing** 襄阳卡五星 | Three players, two suits and the dragons, with no chows. Lay a ready hand open to double everything it wins or loses. The favorite win is a 5 between a 4 and a 6. |
| **Hangzhou** 杭州麻將 | White Dragons are wild, and every win is self-drawn. Any hand wins a point, so the game is in holding a wild tile back until any tile at all would finish the hand, for double. The dealer pays and collects at least double. |
| **Wuhan** 武漢麻將 | A tile is turned over each hand and the next one up is wild. Red Dragons and wild tiles can be laid down alone as kongs. You must call before you can win, and everybody’s calls and kongs double what is paid. |
| **Mahjong Competition Rules** 國標麻將 | Combine 81 fan patterns including knitted hands. Reach eight fan before flowers. Matches of sixteen hands or more award 4/2/1/0 table points, with ties shared. |
| **American Mahjong** 美式麻將 | Play the Charleston, trade jokers and match a 14-tile hand on the original 26-line Garden card. Open the card during play to see patterns and a rack suggestion. |

The Garden card is independent of annual league cards. Sanma uses tsumo loss with two opponents paying their regular shares. Competition Rules keep the physical seats fixed while winds rotate and omit tournament clock penalties. See [the ruleset notes](docs/rulesets.md) for the scoring conventions and references, and [the audit of the first eleven](docs/audit-eleven-rulesets.md) for what was tested. The Hangzhou, Wuhan and Kawuxing games each play one house version of rules that vary from table to table, and the rule book states every choice.

Open the rule book from setup to check the table’s conventions and worked scoring examples. The tests score the diagrams with the same engine that runs the table. Regional rules vary, and the presets, including Tournament, describe the choices this game implements.

## Choosing a match

You set up a game at the table itself, with the people you will play around it. Pick any seat to change who sits there and how well they play. *Change* asks two things apart: which rules to play, and how long and for how much. Take a ready-made match, or set each part yourself. The table always says how many hands to expect and what everyone begins with, and next time it is set up as you left it. A table can count points or play money.

| Rulesets | Matches (the usual one in bold) |
| --- | --- |
| Hong Kong, Shanghai, Taiwanese, Zung Jung, Chinese Classical | Quick (one wind round), Half (two), **Standard (four)**, Marathon (eight), High stakes, Knockout |
| Sichuan, Guangdong, Hangzhou, Wuhan, Kawuxing | Quick (4 hands), **Standard (8)**, Long (16), Marathon (32), High stakes, Knockout |
| American | One hand, **Standard (4 hands)**, Long (16), Marathon (32), High stakes, Knockout |
| Riichi | Quick (East only), **Standard (hanchan)**, Long (four winds), Big stacks (100,000 points), High stakes, Knockout, Tournament |
| Three-player Riichi | Quick, **Standard**, Long, Big stacks, High stakes, Knockout |
| Mahjong Competition Rules | Quick (4 hands), Half (8), **Standard (16)**, Marathon (32), High stakes |

- **Play for money.** *Play for* turns every score at the table into dollars, from about $100,000 each up to $1 billion, in every ruleset and online too. A win brings banknotes and coins with it, and the result sheet says what a point is worth. Against the house, what you win and lose adds up from match to match, and the title screen says how far up or down you are. It is play money. It has no real value, can't be bought or cashed in, and being down never closes a table to you. Settings can clear the record.
- **High stakes** seats everyone with about a million dollars and raises the payments until a bad hand hurts. Somebody below zero ends the match, except in Competition Rules, which have no starting stack.
- **Stakes** multiply every payment, from ×2 to ×100. Hands score the same as ever. Riichi, Sanma and Competition Rules keep their set payments.
- **Knockout** ends after the first hand that leaves anybody below zero, or at a fixed length if nobody gets there. Exactly zero plays on. *Going broke ends the match* can be switched on for any length, except in Competition Rules, which have no starting stack. Riichi and Sanma have it on by default.

## Learning to play

- **Learn to play** offers 27 short hands in three parts. *The basics* covers tiles, turns, calls and winning. *Play well* teaches judgement: which tile to throw, which waits are worth having, when to call and when to play safe. You make the decisions, and the coach explains what each answer leads to and lets you try again. It ends with a hand you play entirely by yourself. Then there is at least one lesson for every ruleset, from reading a riichi to making a fifth set in Taiwan. The other players follow a script and finished lessons are ticked off.
- **Drills** are endless short exercises: find every tile that completes a hand, or choose the best discard. Each has three steps of difficulty, shows the reason straight after your answer, and remembers your best streak.
- **Coached game**. A normal game against the house, where the coach suggests a move at every decision and explains why. The reason might be "it doesn't fit the hand you're building, Mixed One Suit (bamboo and honors only)", or that a tile is safe against a player close to winning, or which tiles you would then be waiting on. Turn it on where you set up the table, from the in-game menu, or with *Coached game* on the Learn screen.
- **Tile names and hints** appear when you hover. On a touch screen, hold a tile in your hand to inspect it, slide across the rack to compare discards and lift to finish. Tap a tile to play it. Turn on *Confirm discards* in Settings to require a second tap. You can also tap tiles on the table, result sheet or rule book to see their names.

## At the table

- **Automatic play**. The switches under *Auto*, beside your hand, play the routine moves: *Auto-win* (A) takes any win the moment it is offered, *No calls* (N) passes on every pung, chow and kong, and *Auto-discard* (D) throws back each tile you draw until the hand ends, pausing for a joker exchange or North extraction. None of them ever passes up a win. After riichi, a discard you have no choice about is made for you.
- **Winning**. The winning tile goes down, the hand turns over in the sets it was scored as, and the points count across. The bigger the hand, the bigger the moment. Click, or press Enter or Space, to go straight to the score.
- **Reading the discards**. A shaded discard was drawn and thrown straight back; an unshaded one came out of the hand. Turn the shading off with *Shade drawn discards* in Settings.
- **Two languages**. Everything is in English and Simplified Chinese: menus, table talk, the rule book, lessons, the coach and the result sheets, in the terms players of each ruleset use. Switch on the title screen or in Settings, even in the middle of a hand. Players at one online table can each use their own.
- **Four rooms**. Play in a rainy teahouse, a garden in the morning, on a rooftop at night or beside a winter fire. Each has its own light, table wood and quiet sound. Choose one in Settings, where you can also turn the sounds off.

## Running it

Requires [Bun](https://bun.sh) 1.5+.

```sh
bun install
bun run dev        # game server with hot reload at http://localhost:3000 (single-player and online)
bun run start      # the same server in production mode
bun run build      # static build in dist/ (everything; tables with friends run in the host's browser)
bun test --parallel=4  # engine, AI, host, server, network and lesson tests
bun run e2e        # friends at one table, each in a real browser (needs Chrome)
bun run typecheck
bun run sim all 5  # bot-vs-bot games for every ruleset, with stats
bun run sim presets 1  # play and replay a full match for every preset and match format, checking point totals
```

Server environment variables: `PORT` (default 3000), `HOST`, `DATA_DIR` (default `./data`; running matches are saved there and survive restarts), `PERSIST=0`, `GRACE_SECONDS` (how long a disconnected player keeps their seat; default 90), `TRUST_PROXY=1` (behind a reverse proxy).

URL flags for development: `?autoplay` lets the house play your seat, `?autoplay=hold` also stops at each hand result, `?debug` exposes the app state as `globalThis.__mj`, and `?p2p` hosts tables in the browser as the static site does.

Lesson tools: `bun packages/client/test/drive.ts [lesson-id]` plays a lesson headlessly and prints its log. `bun packages/client/test/advice-sample.ts [games]` prints one example of each kind of coach advice from bot games, for reading the wording in bulk (`--zh` for the Chinese).

## Playing with friends

Open [the game](https://jptech.github.io/mahjong/) and choose **Host a table for friends**. You get a code, a link and a QR code.

- **Anywhere.** Friends open the link or type the code and are seated. No account, no install, no server to run. The browsers connect directly, and through a relay when a network will not let them.
- **On the same Wi-Fi.** Your table shows up by itself under *Join a table* on the other devices. Without internet, two devices can still pair by showing each other a QR code.
- **The house fills empty seats**, each player at a level you choose: a beginner, an expert and two friends at one table.
- **Everyone sees the same table.** Who sits where, who is ready and what you play are in one place, and a change of rules is pointed out to those who had already agreed.
- **Come and go.** Friends can join a running match, take over a seat from the house, or watch. Someone who drops out gets their seat back. If the host's page reloads, the table comes back with the game as it was.
- **Made for distance.** Your own discards never wait for the connection, slow lines get extra time, and a signal shows who is far away. Quick phrases and chat work across languages.

The host's browser runs the game, so keep that page open, and play with people you trust: that device holds every hand. Finding each other relies on free public services, which are best effort. [Playing with friends](docs/multiplayer.md) explains how it works, what those services see, and what to try when a network gets in the way.

**With a server of your own,** run `bun run start` on any machine that allows WebSockets. The screens are the same, but the server holds the table, so the host can leave, no player's device knows the hands, and nothing depends on public services. [Putting the game online](docs/deployment.md) compares places to run it, and [what multiplayer could do next](docs/multiplayer-opportunities.md) says what more it would allow.

Everyone at a table needs the same version of the game. After an update, reload the page.

## Architecture

Working on the code, yourself or with a coding agent? Start with [AGENTS.md](AGENTS.md): commands, the repo map, the rules that keep the design sound, and how to verify a change. Deeper notes are in [docs/](docs/): [architecture](docs/architecture.md), [rulesets and bots](docs/rulesets.md), [client](docs/client.md), [playing with friends](docs/multiplayer.md) and [what could come next](docs/multiplayer-opportunities.md), [deployment](docs/deployment.md), [lessons](docs/lessons.md) and [languages](docs/localization.md).

```
packages/
  engine/    rules: tiles, hand analysis, the deterministic game loop, fourteen variant plugins
  ai/        the house players: eight personas at three difficulty levels over a shared shanten / efficiency / defence core
  protocol/  wire messages and validators shared by client and server
  host/      MatchHost: engine + bots + timers + autoplay; transport-agnostic, runs in browser and server
  server/    the lobby: rooms, seats, reconnect tokens, persistence, rate limits. Runs in Bun over WebSockets, or in a host's browser
  client/    Preact UI + three.js table; lessons and coach in client/src/tutorial, languages in client/src/i18n
scripts/     simulation, static build, asset pipelines (fonts, glyphs, images, Codex art prompts)
```

**Engine.** All state is plain data, and every random choice comes from a seeded RNG, so `Game.replay(config, seed, actions)` reproduces any match exactly. Each turn the engine lists the decisions waiting on each seat with their legal options. Callers submit actions, and the engine rejects any action that isn't one of those options. Variants plug in through one interface: `coreRules` flags (honors, flowers, chi, kan, furiten style, bloody battle, exchange, missing suit, …) drive the shared game loop, and `evaluate` / `winTransfers` / `exhaustiveDraw` / `advance` / `standings` handle scoring and progression.

**Information boundary.** `projectView(game, seat)` and `redactEvent(event, seat)` control what players receive. Concealed tiles become `HIDDEN`, and the wall order is never sent. The authority runs on the Bun server, or on the device of the player who hosts the table.

**One host for every mode.** Single-player runs `MatchHost` in the browser behind the same `MatchTransport` interface that the online client uses. A table with friends runs the same lobby on the Bun server or in the host's page. Decisions carry a decision id, so stale or duplicate submissions are ignored. Timeouts and disconnected players fall back to the AI. A match serializes to its seed plus its action log. That one format is the browser save and the server's crash-safe persistence.

**Lessons on the real engine.** A lesson is data: a ruleset config, a wall plan (each player's starting hand and the order of later draws, the dead wall and the dora), the other players' scripted choices, and a list of coach beats. `stackWall` in the engine turns the wall plan into a full, valid wall permutation for any dealer seat, and `Game.create` accepts prepared walls, so a lesson is an ordinary match. `MatchHost` takes a `botPolicy` hook for the scripted players. The tutorial runner sits between the host and the UI as a `MatchTransport`. It pauses the scheduler while you read, limits your options to the move the beat asks for (or leaves them open and explains the answer, where the lesson asks you to decide), and moves on when the engine's events show that the beat is done. A test plays every lesson to the end and checks that no beat is skipped.

**Rendering.** All 168 tile slots are one `InstancedMesh`. A custom physical-material shader draws the two-tone ivory and jade body, the face from a canvas-built atlas, ink roughness, and per-tile highlight and dim. Layout is a pure function from a `PlayerView` to keyed placements, and the scene animates between layouts. Engine events rename keys (wall slot → hand → pond) so tiles fly along believable paths. Tile faces are drawn procedurally: glyphs are extracted from Kaisei Decol and set into SVG. Bonus tiles and the 1-bamboo bird use generated paintings.

The table renders on demand. Lesson hints pulse briefly, then stay lit while the table is idle. During sustained slow animation the renderer lowers resolution and shadow detail for the current table. Battery saver selects the lightest mode immediately, using simpler bevels, diffuse lighting and contact shadows. Tile artwork and UI text stay the same across modes.

## The Shanghai ruleset

Shanghai mahjong has no single standard: flower counts, fan values, bases and fences differ from family to family and district to district. This app plays one clearly defined house ruleset. By default a win must be pure one suit, mixed one suit, all pungs or seven pairs (*qing hun peng*), or a limit hand. Flowers and certain pungs and kongs add points, and the fence caps every win (100 points by default). The in-game rule book documents it exactly, and the options cover the most common variations. Your home table may still differ.

## Sources

Rules were checked against these references. Where traditions disagree, the rule book says which choice this table makes.

- [American Mahjong and the Charleston, Yellow Mountain Imports](https://www.ymimports.com/pages/how-to-play-american-mahjong)
- [Three-player Riichi, Tenhou](https://tenhou.net/man/)
- [Mahjong Competition Rules, World Mahjong Organization](https://www.mindmahjong.com/adobe/MCR2021.pdf)
- [Japanese mahjong](https://en.wikipedia.org/wiki/Japanese_mahjong)
- [Hong Kong Mahjong Association rules](https://www.hkmahjong.org/rules?lang=en)
- [Bloody Mahjong, Mahjong International League](https://mahjong-mil.org/wp-content/uploads/2024/08/Brief_Introduction_to_Bloody_Mahjong-1.pdf)
- [Shanghai table rules, Pook](https://www.pook.com/games/shmaj.html)
- [Taiwanese scoring variations](https://mahjong.wikidot.com/rules%3Ataiwanese-scoring)
- [Guangdong Push Down, Mahjong Pros](https://mahjongpros.com/blogs/how-to-play/beginners-guide-to-guangdong-push-down-and-win-mahjong)
- [Hangzhou mahjong, hi8](https://hi8.com/g/hangzhoumajiang) and [Hangzhou scoring, Sohu](https://www.sohu.com/a/775637743_121894852) (Chinese)
- [Wuhan mahjong, Xiaomi game guides](https://game.xiaomi.com/viewpoint/1347096638_1617088150362_13) and [Wuhan scoring, Tongcheng](https://m.tcy365.com/news/d30713.html) (Chinese)
- [Kawuxing, Maigoo](https://m.maigoo.com/citiao/281441.html) and [Xiangyang Kawuxing, 5158wan](http://www.5158wan.com/news/201810/7653.html) (Chinese)
- [Zung Jung v3.3, Alan Kwan](https://www.zj-mahjong.info/zj33_rules_eng.html)
- [Chinese Classical, Four Winds](https://www.4windsmj.com/kb/rules/chinese_classical/rules05.htm)
- [Hong Kong mahjong scoring rules](https://en.wikipedia.org/wiki/Hong_Kong_mahjong_scoring_rules)
- [Scoring in mahjong](https://en.wikipedia.org/wiki/Scoring_in_Mahjong)
- [Mahjong](https://en.wikipedia.org/wiki/Mahjong)

## Assets

- **Artwork** (title key art, backdrop, the four rooms, the eight characters and their portraits, the empty chair, flowers, seasons, and the 1-bamboo bird) was generated for this project with Codex image generation. The prompts are in `scripts/art/*.txt`, and `scripts/art/run.sh` regenerates them. `scripts/assets/process-images.py` (`uv run --with pillow`) trims and encodes them to `assets/img/*.webp`.
- **Fonts**: [Kaisei Decol](https://fonts.google.com/specimen/Kaisei+Decol) and [Alegreya Sans](https://fonts.google.com/specimen/Alegreya+Sans), with [Noto Serif SC](https://fonts.google.com/specimen/Noto+Serif+SC) for Chinese headings, all SIL Open Font License, self-hosted under `assets/fonts` (`bun scripts/assets/fetch-fonts.ts`). Tile glyph outlines are extracted from Kaisei Decol by `scripts/assets/glyphs.py`.
- **Sound**, the rooms' own sounds included, is synthesized at runtime with WebAudio. There are no audio files.

## Deployment and license

The [Pages workflow](.github/workflows/pages.yml) builds and publishes the static client on pushes to `main`. The full tests run [apart from it](.github/workflows/checks.yml) and never hold it up. To deploy a fork, select GitHub Actions as the Pages source. The static site needs no game server or API keys. [Putting the game online](docs/deployment.md) has the details, and how to run a server of your own.

Mahjong is available under the [MIT License](LICENSE). Bundled dependencies retain their own licenses. The fonts and derived glyphs use the SIL Open Font License ([Kaisei Decol](assets/fonts/KaiseiDecol-OFL.txt), [Alegreya Sans](assets/fonts/AlegreyaSans-OFL.txt), [Noto Serif SC](assets/fonts/NotoSerifSC-OFL.txt)). The static build includes these notices in `licenses.txt`.
