# The client: screens, the 3D table, styles and assets

`packages/client` is Preact with `@preact/signals` for state and three.js for the table. The dev server bundles it from `index.html` on the fly; `bun run build` writes a static copy to `dist/`. How updates reach the client is in [architecture.md](architecture.md).

## Boot and screens

`src/main.tsx` renders `<App />`, waits briefly for fonts, builds the tile atlas, sets up the `?debug`/`?autoplay` handles, and opens the title screen. An invitation (`#table=`, `?room=` on a server, `#nearby=` for [pairing by hand](multiplayer.md)) goes straight to the table, or to the name screen on a first visit. A tab that was at a table goes back to it.

Screens are one signal: `screen` in `state/app.ts` (`'loading' | 'title' | 'setup' | 'game' | 'online' | 'rules' | 'learn' | 'drills'`). Switch with `go(screen)`. `returnTo` remembers where the rule book and settings were opened from. `ui/App.tsx` routes:

| Screen | File | Notes |
| --- | --- | --- |
| title | `ui/Title.tsx` | Main menu; "Continue game" when a local save exists |
| setup | `ui/table/Solo.tsx` | The table with the house: who sits where, what is played, and the standings when a match is over |
| online | `ui/Online.tsx` | Without a table, `ui/Join.tsx` in a panel on the title screen: your name, hosting, a code, tables nearby. At one, `ui/table/Friends.tsx`: the same table as above with an invitation, friends and chat (`ui/Chat.tsx`). `ui/Pairing.tsx` is pairing by hand |
| learn | `ui/Learn.tsx` | The path: basics, *Play well*, practice (drills, coached game), regional rules |
| drills | `ui/Drills.tsx` | Generated exercises with saved best streaks; the logic is in `tutorial/drills.ts` |
| rules | `ui/Rules.tsx` | The rule book, rendered from `rules/content.ts` and the per-ruleset guides it imports |
| game | `ui/game/Game.tsx` | The 3D table plus the HUD |
| (overlay) | `ui/Settings.tsx` | Opened with the `settingsOpen` signal from anywhere |

`ui/TileNames.tsx` is mounted once and names any DOM tile on hover or tap. Opening the rule book keeps the table screen mounted, so returning preserves what was open.

## The table screen (`ui/table/`)

One screen shows a table whenever nobody is playing at it: before a game with the house or with friends, and after a match. People sit around the real 3D table, and a panel says what is played.

- `TableScreen.tsx` is the frame: the people and their cards, the panel, its sections and its foot. Each screen gives it a list of `Place`s (who, which wind, one line about them, what picking them does). `roomSeating` in `scene/framing.ts` places people and cards around the table. Below the `ROOMY` width (`ui/media.ts`) there is no 3D table: the seats are a row of small cards above the sections.
- `Solo.tsx` and `Friends.tsx` fill it. Every choice is kept as it is made: in `state/solo.ts` for the house, by messages to the lobby for friends.
- `Facts.tsx` lists what the table plays, line by line (`tableFacts` in `state/match.ts`). When a host changes something, `changesSince` marks the lines that differ from what a guest said yes to.
- `ChooseGame.tsx` is where the rules and the match are chosen: a ruleset, its presets and formats, and every option from `optionDefs`. It takes the place of the people on a large screen and the whole of a small one.
- `SeatSheet.tsx` (who sits here, and how well they play), `Invite.tsx` (code, link, QR code) and `Standings.tsx` (how the match ended) are the rest.
- `ui/Sheet.tsx` is every dialog here: a card on a large screen, a sheet from the bottom edge of a phone. It holds the focus and gives it back.
- `ui/art.ts` has the pictures: a `portrait` is a face in a circle, a `figure` the same character from the waist up, and `CHAIR` an empty seat.

**One `Stage` for all of it.** `borrowStage` in `ui/stage.ts` lends the 3D table to whichever screen shows it, so going from setup to the game only moves the camera (`Shot`: `room` or `play`). The canvas is transparent: the room behind it is a picture in the page, and people are drawn behind the canvas or in front of it.

## State

- **`state/settings.ts`:** the `settings` signal, persisted under `KEYS.settings`. Change it with `updateSettings(patch)`. When you add a setting, give it a default in `DEFAULTS`; old saved settings are merged over the defaults.
- **`state/session.ts`:** `GameSession` for the match on screen (see architecture.md). The HUD reads its signals: `view`, `decisionId`, `options`, `hover`, `selected`, `stamps`, `notices`, `handWins`, `showResult`, `connection`, `advice` and `autos`.
- **`state/auto.ts`** (`autoMove`): the automatic-play switches (auto-win, no calls, auto-discard) as a pure function from a `PlayerView` to a move or null. It picks only from `view.options`, never passes or throws away a win, and also makes the one discard a locked hand has left (after riichi, or once revealed). `GameSession` plays the move through the transport, so the switches work online too, and hides the prompt of a decision it is about to pass on. Lessons never use it.
- **`state/tables.ts`:** tables with friends: `createTable`, `joinTable`, `reopenTable`, `resumeTable`, invite links, and the step from a room to a `GameSession`. The screens call these and read the signals of `online` (`OnlineClient`). **`state/talk.ts`** has the quick phrases and the words for a connection.
- **`state/storage.ts`:** every storage key (`mahjong:*`). It migrates keys from older builds.
- **`state/words.ts`** (`callWord`) and **`tiles/names.ts`** (`tileInfo`, `tileWords`) hold the words the UI uses for calls and tiles. Use them rather than writing names inline.
- **`state/hints.ts`**: what a hand is waiting on and whether those tiles can win. `discardHint` powers the tile card and the coach, and `handStatus` powers the ready card. `waysNote` and `waitLabel` explain wait restrictions and availability. `discardField` compares the engine's legal discards. Hints are cached per view. The engine's `waitOutlook` scores current waits. `readyDrawCount` checks which unseen draws followed by a discard leave a legal wait with an unseen winning copy. Farther distances are lower bounds, with no draw count.

## The in-game HUD (`ui/game/`)

**One layout decision.** `seatsFor(width, height)` in `scene/framing.ts` picks one of five arrangements. `Game.tsx` puts it on `.game-screen[data-seats]`, and every rule about the HUD's layout in `styles.css` is keyed on that, not on a media query. The camera uses the same decision, so the table and what lies over it always agree.

| `data-seats` | Where | People | The others' cards | Your hand |
| --- | --- | --- | --- | --- |
| `wide` | desktops | beside and behind the table | below each person | on the table |
| `narrow` | a tablet on its side | only the one across | tall, at the edges | on the table |
| `square` | an upright tablet, a square window | in a row above the cards, if there is room | along the top | on the table |
| `phone` | an upright phone | the same | along the top | on a rack, in two rows |
| `side` | a phone on its side | none | at the edges | on a rack, in one row |

`framingFor` gives the camera the part of the screen the table has to itself, `rackFor` the size of a phone's rack, and `playSeating` where the people are. `Game.tsx` measures the result (`stage.spots()`) and passes it on as `--hand`, `--hand-left`, `--after-hand`, `--table`, `--cards`, `--person` and `--across`, which are explained at the top of their section in `styles.css`. To change a layout, change the numbers in `framing.ts` and the rules under that `data-seats`. `test/framing.test.ts` checks the numbers over the screens people have.

**The notch and the home bar.** `index.html` asks for the whole screen (`viewport-fit=cover`), so a phone may cover some of it. In a game everything stands in `.clear-of-edges`, a box that leaves out what `env(safe-area-inset-*)` says is covered, and only the canvas runs on past it (`.stage-canvas`, and `sheet` in `stage.ts`), so the wood of the rack and falling petals reach the edges. Sizes and points the stage gives out are measured from that box. Everywhere else a screen's own padding takes the larger of its margin and the inset. The insets are zero on a screen without a notch, and such a screen must not change for the sake of one that has it. Chrome can pretend: `Emulation.setSafeAreaInsetsOverride` over the DevTools protocol, for example 59 left and right and 21 below at 852×393.

- `Game.tsx`: borrows the `Stage`. Also the top bar, the dora card, the menu, call stamps, the notices (a line of news for each win, kong payment and tile exchange: `GameSession.notify`; they sit beside the table, clear of the hands and the stamps), and the layout of everything below.
- Amounts: write every score, payment and total with `sum`, `change` or `worth` from `state/money.ts`, never with `toLocaleString`. They read as points or as dollars, whichever the table plays for. `short` is for the plates and the console.
- `People.tsx`: the characters you play with. They are behind the canvas, so the table covers them. Nothing in them has to be read: the cards say who they are.
- With friends there is a chat button with an unread count, the menu leads to the table screen (players, levels, invites) while the match goes on, and someone who watches can take a house player's seat.
- `Plates.tsx`: one card for each player with the seat wind, the name, the points, and one line that says what matters now: thinking, choosing, reconnecting, or else who they are. Gold edges mean people, and whoever has the turn has a green card. The clock is a line that runs out, with the seconds beside your name. What somebody just said comes out of their card. A slow connection keeps its signal during their turn too. A card shows a portrait only where its person cannot be seen. Points count to their new value (`ui/CountUp.tsx`, which jumps there under reduced motion).
- `GardenCard.tsx` shows the American card and, with coaching or hints, a recommended pattern for the current rack. Opening the card keeps the match clock running.
- `Autos.tsx`: the switches for automatic play behind one button, with keys A, N and D. The button says when any is on. Hidden in lessons and for spectators.
- `HandStatus.tsx`: the ready card above your own plate (on an upright phone, above the rack). It shows your waits, how many are unseen, and why a wait cannot win. It steps aside when a hand it calls stuck can win right now, because of how the tile came.
- `Actions.tsx`:
  - `ActionBar`: call and win buttons. A win on offer gets its own note, and takes Space and Esc away from Pass, so a winning tile is never waved by with the key that skips calls.
  - `Prompts` handles the Charleston (including votes and courtesy offers), Sichuan exchange and missing-suit choices. `ActionBar` includes Kita (B), exposure (P) and trading a joker (J).
  - `TileTip`: the card for a hovered table tile, with its name, unseen count and discard hint, and for a discard whether it was thrown back as drawn or came from the hand.
- `Result.tsx`: the hand result sheet. After the last hand of a match the table screen takes over (`table/Standings.tsx`), and the next match starts from there. A winning hand is drawn in the sets it was scored as (`evaluation.groups`), with the winning tile outlined in the set it completed; without a split (Thirteen Orphans) the tiles are in a row with the winning tile apart.
- `Coach.tsx`: the lesson coach card (steps, questions and the reply to an answer) and the practice coach. On a wide screen it has the corner to your left, so the person who sits there is not shown. Both wait until the tiles are dealt. On a short landscape screen the reply takes the place of the question until you press *Try again*.

`ui/Tile.tsx` draws tiles in the DOM from the atlas:
- `Tile` draws one tile.
- `TileString` draws notation such as `123m55z`.
- `RichText` renders text with `[notation]` tiles inline.

Each DOM tile carries `data-kind` (and `data-red`), which is how `TileNames.tsx` names it.

## The 3D table (`scene/`)

- **`stage.ts` (`Stage`):** owns the renderer, camera, table and tiles.
  - `update(view, events, snapshot)` turns an update into tile motion and returns `{ duration, cues }`.
  - `setInteraction` sets what is clickable, emphasised or dimmed.
  - Clicks act only on your own legal tiles. Any face-up tile can be inspected. A touch held for 300 ms or moved more than 8 px inspects without playing a tile. A tap can play only the same legal tile in the same view on release. Suppress the synthetic click after touch.
  - The camera fits the table into the part of the screen that `framing.ts` leaves for it. On a phone your hand stands on a rack square to the eye (`layRack`, and `rack.ts` for the board behind it), so its tiles are as large as the width allows. When a hand ends in a win it leans toward the winner (`leanTo`): right in for your own win, less for an everyday win of another player's. Reduced motion keeps it still, and so does a rack. While others play on (Sichuan) it stays put.
  - `seatAnchor` places the call stamps. It measures from where the camera is headed, so a stamp stays clear of the hand it announces.
- **`framing.ts`:** where the table, the people and the rack go at every size of screen. Pure, and shared with the HUD (see above). **`bare.ts`** makes the view of a table nobody plays at, and of a hand whose tiles have not come round yet.
- **`layout.ts`:** a pure function from `PlayerView` to keyed placements. Keys follow a physical tile across updates: `w:<ringPos>` for a wall slot, `id:<tileId>` for a known tile, and `h:<seat>:<i>` for another player's hidden tile. A hand laid open during play lies face up under `id:` keys, yours included, with the tile drawn since standing beside it (hidden from the others as `h:<seat>:<handCount − 1>`); `test/kawuxing.test.ts` follows every tile through such hands. Events rename keys (wall → hand → pond), so tiles fly along believable paths. Seats are laid out relative to the viewer: 0 bottom, 1 right, 2 across, 3 left. Sanma leaves the far side empty. The tile turned over to set the wild one lies face up in the wall. Wild tiles in a hand, a discard or a meld are tinted (`Interaction.wild`), and the plaque in the corner (`WildCard`) names the kind. The wall still has four sides. A hidden kong uses anonymous `k:<seat>:<meld>:<i>` keys. At the end of a hand a winner's tiles lie open in the sets they were scored as (`rules/split.ts`, shared with the result sheet), winning tile included; hands shown at a draw lie in one sorted row. `test/layout.test.ts` checks that no tile goes missing. Discards lie at `POND_SCALE`, in rows whose length and start depend on the ruleset (`POND_SHAPE`): the four sets interlock like a pinwheel and three rows fit in front of the wall, so check any change to them with that test, which fails if a discard touches another tile.
- **`tiles.ts` (`TileField`):** every tile is one `InstancedMesh` with a custom physical material (two-tone body, atlas face, painted glyphs).
  - `reconcile` moves tiles to new placements.
  - `paint` uploads tint and dim attributes only when they change at GPU precision. A discard thrown straight back as drawn (`tsumogiri` in the view) is dimmed, unless the `discardMarks` setting is off.
  - `pick` checks nearby tiles in their local space, raycasting the original geometry at bevels. `test/tile-field.test.ts` checks the hits against full mesh raycasts.
- **`table.ts`:** the felt, rim, centre console (a live canvas), riichi sticks, the last-discard marker and the lights. `contacts.ts` draws soft contact shadows under the tiles. `rooms.ts` is the list of rooms, and `room.ts` makes what each one reflects and casts.
- **Rooms** (`rooms.ts`): a room is one entry of data: the key light and the shade it casts (leaves, window panes), the fill and three lamps, what gloss reflects, the rim's wood and metal, how its picture is toned down, and its sound. `Table.setRoom` and `Stage.applySettings` change it in place, mid-hand. To add one:
  1. Write `scripts/art/room-<id>.txt`, generate the picture, and add the id to `process-images.py` and `ROOM_ART` in `ui/art.ts`. The table hides the middle and the lower half, so the place has to read from the top and the sides.
  2. Add the entry to `ROOMS`, and a loop to `audio/ambience.ts` if it needs a new sound.
  3. Compare it at all three quality levels. `matte` and `flat` stand in for lighting the lower levels leave out, and are matched by eye and by average colour.
  4. Keep shade off the discards (`castTexture` clears the middle): a shaded discard means it was thrown straight back. Check that a light does not glare off the near wall at phone size.
- **`dice.ts`:** the deal's two dice (`view.wall.dice`), thrown at the start of a hand and left by the dealer's corner.
- **`celebrate.ts` (`Celebration`):** the glow and falling petals of a win (banknotes at a table that plays for money), sized by the ruleset's `grade`. Two draw calls while it plays, none after. Saver mode leaves out the petals.
- **On-demand rendering:** the stage draws frames only while something moves or a hint is pulsing (hints settle to a steady highlight after about 3 s). Every method that changes the scene ends with `this.requestFrame()`. A new one must too, or nothing changes until the pointer moves.
- **Adaptive quality** (`quality.ts`): `FrameBudget` samples frame times during motion. If frames stay slow, it steps down (`full` → `balanced` → `saver`) and the device remembers the level for a day (`KEYS.quality`), so the next table opens there. Battery saver in the settings starts in `saver`; changing it forgets the remembered level and builds a new `Stage`, because a canvas keeps the antialiasing it was made with.
  - On a weak graphics chip nearly all of a frame is pixel shading, so the levels differ there first. `balanced` swaps the lacquer, brass and clear coat for matte materials (`setFinish` in `table.ts` and `tiles.ts`) and halves the triangles. `saver` also drops shadows, tile reflections and antialiasing. The matte colours are matched to the average of the glossy ones, so adjust both together.
  - `frameDue` draws at most every second refresh above 100 Hz, so a 120 Hz screen does the work of a 60 Hz one.
  - The `Stage` builds its shaders before the first frame (`stage.ready`), and the session attaches after that.
  - `bun run perf` measures all of this in headless Chrome with a software renderer: the cost of a frame, draw calls, triangles and pixels at each level, then idle frames and stalls. Run it before and after any change to the scene, its materials or lights. Compare its milliseconds only with each other. Tests are in `test/quality.test.ts`.
- The Reduce motion setting also sets `data-still` on the body to suppress HUD and overlay motion. CSS respects the system preference independently.
- **Tile art** (`art/`): `faces.ts` draws every face as SVG from extracted glyph outlines (`glyphs.ts`, generated). `atlas.ts` renders them, plus the painted bird and bonus tiles, into one canvas atlas. Red fives use cells 42–44, backs use 45 and the joker (kind 42) uses 46. The atlas is shared by WebGL and the DOM tiles, and is rebuilt when the "index marks" setting changes.

## Sound (`audio/sfx.ts`)

Everything is synthesized. `sound.play(kind, delayMs, { pan, soft, grade })` places a sound at its player's side of the table, plays other players' tiles softer, and sizes a win's fanfare by its `grade`. Tile sounds vary a little each time. `setAmbience(kind)` runs the room's loop (`audio/ambience.ts`) while a match is on screen and the tab is visible (the "Room sounds" setting). To check levels, render a sound through an `OfflineAudioContext` and compare peaks: a room should stay well below a discard; `test/rooms.test.ts` holds the loops to that.

## Styles

All CSS is in `src/styles.css`.

- **Tokens** (`:root`):
  - colours (`--lacquer*`, `--ivory*`, `--jade*`, `--brass*`, `--cinnabar*`)
  - fonts: `--display` (Kaisei Decol) and `--ui` (Alegreya Sans)
  - the type scale: `--t-xs` … `--t-4xl`, a major third on 16 px
  - `--shadow` and `--ease`

  Use these rather than new literals.
- **Layout:** the HUD floats over the full-screen canvas.
  - In a game, layout follows `[data-seats]` (see the HUD above), all in the section "over the table in a game".
  - The table screen and the other pages use `max-width` / `max-height` media queries. Some sit next to their component and some are collected after it. Search both before you add another.
  - The three sizes to check are 1440×900, 390×844 portrait and 844×390 landscape.
- **Motion:** keep it purposeful. There is a `reducedMotion` setting as well as `prefers-reduced-motion`, and both must give a still alternative.
- **The lesson coach** points at parts of the HUD through `body[data-coach-point]` (`plates`, `actions`, `dora`, `round`, `menu`), and the matching element breathes (`coach-breathe`).

## Words on screen

- Every word goes through `i18n/` and exists in English and Simplified Chinese: see [localization.md](localization.md).
- Sentence case, plain English. Name things the way the player sees them.
- Suits are Characters, Dots and Bamboo; use `tileInfo`. Call names depend on the ruleset; use `callWord`.
- Native script appears beside English (五筒, 自摸), never alone, and not at all beside Chinese. Give it `lang="zh-Hant"` when it stands in its own element, as the title seal and tile cards do.
- The game is "Mahjong". Avoid stereotyped "oriental" naming and decoration in copy.

## Fonts and art

- **Fonts** are self-hosted in `assets/fonts` and fetched by `bun scripts/assets/fetch-fonts.ts`.
  - Kaisei Decol is a subset: ASCII plus `TILE_CJK` and `UI_CJK`. A CJK character outside the subset falls back to Songti TC or a system serif, which looks different. Add display characters (seals, stamps, headings, buttons) to `UI_CJK` and refetch.
  - Noto Serif SC sets the Chinese headings, from a subset of the characters the translations put in headings and buttons (`scripts/assets/zh-chars.ts`). `bun scripts/assets/fetch-fonts.ts zh` rebuilds it, and `localization.test.ts` says when to. Body text uses the system's Chinese font.
  - The rule book's long native names currently fall back, which is accepted.
- **Tile glyph outlines** come from `scripts/assets/glyphs.py` (`uv run --with fonttools --with brotli python scripts/assets/glyphs.py`), which writes `src/art/glyphs.ts`.
- **Artwork** is generated with Codex image generation:
  1. Write a prompt in `scripts/art/<name>.txt`.
  2. Run `scripts/art/run.sh <name>`, which writes `assets/gen/<name>.png`.
  3. Open the image and check it.
  4. Run `uv run --with pillow python scripts/assets/process-images.py`, which writes the WebP the game loads, `assets/img/<name>.webp`.

  A character needs two pictures, `portrait-<id>` and `figure-<id>`. The figure is drawn after the portrait (`run.sh` hands it over), on a transparent background and lit from the table. Look for fringes at its edges.

  Images are imported as modules so the bundler includes them. Portraits and figures are imported in `ui/art.ts` and looked up by persona id; the bonus tiles and the bird are imported by `art/atlas.ts`.

## Checking your work in a browser

1. Start your own server on a free port in the background: `PORT=4600 bun run dev`.
2. Open `http://localhost:4600/?debug`. Get to the state you need with `globalThis.__mj`:
   - `__mj.screen.value = 'learn'` changes screen.
   - `__mj.session.value` is the live `GameSession`. Its `options.value` holds what you may do; act with `clickTile(id)` or `act({ type: 'pon', tiles: [a, b] })`.
   - `__mj.settings.value` holds the settings, and `__mj.stage.value` is the live `Stage`.
   - `?autoplay` lets the house play your seat, which is a fast way to reach a hand result. `?autoplay=hold` stops there.
3. Screenshot at 1440×900, 390×844 and 844×390, and at a tablet size if you changed `framing.ts`. Anything new at an edge of the screen needs a look with a notch as well (see above). Hover tiles, open menus, and step through the flow you changed.
4. Read the console. It should have no errors or warnings. A note about hot-update reloads is expected after you edit files.
5. Saving a client file reloads the page back to the title screen. Re-enter your state after each edit.
6. Stop the server when you are done.
