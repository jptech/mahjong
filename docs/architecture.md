# Architecture

How a match runs, from an action to the pixels, and where each responsibility lives. For the ruleset plug-in interface, see [rulesets.md](rulesets.md). For the UI and the 3D table, see [client.md](client.md).

## One match, end to end

```
                     packages/engine: Game
   action ────────▶  act(seat, action) → GameEvent[]
                     decisions()       → who must act now, with their legal options
                     projectView(game, seat) / redactEvent(event, seat)
                              ▲
                              │ act / decisions / projectView
                     packages/host: MatchHost
                     bots (packages/ai), timers, autoplay, serialize()/restore()
                     send(to, GameUpdate) to each human seat, already redacted
                              │
          ┌───────────────────┴────────────────────────┐
   alone                                         with friends
   LocalMatch (net/local.ts)                     Room (server/rooms.ts), on the server or in
   TutorialMatch (tutorial/runner.ts)            the host's page → OnlineClient (net/online.ts)
          └───────────────────┬────────────────────────┘
                              │ MatchTransport: subscribe / submit / resync / close
                     GameSession (client/src/state/session.ts)
                     ├─ Stage (scene/): turns events into tile motion, picks tiles
                     └─ HUD (ui/game/): reads the session's signals
```

The same `MatchHost` runs single-player games, tables hosted in a browser and tables on the server. The client cannot tell which it is talking to, apart from `transport.kind`.

## Engine (`packages/engine`)

**State.** `GameState` (`core/state.ts`) is plain data: config, seed, RNG state, points, round, dealer, the current `HandState` (wall, players, phase) and optional prepared `walls`. It serializes to JSON as it is.

**Phases.** Sichuan begins with an optional `exchange` followed by `dingque`. American Mahjong uses successive `exchange` phases for the Charleston when enabled, unless East wins on the deal. Play follows `turn` ⇄ `claim` → `handEnd`, and the game ends in `gameEnd`. The turn records how its tile arrived (live draw, Kan or North replacement, flower replacement, or none after a call). A claim window can follow a discard, Kan or Kita. It holds the eligible seats' responses until everyone has answered. Claims resolve by priority, and `multiWin` decides how many players may win on one tile.

**Decisions.** `Game.decisions()` returns `{ seat, options }` for every seat that must act now: one seat on a turn, several during a claim or a simultaneous choice. `Options` is one of `turn`, `claim`, `exchange`, `dingque` or `continue` (acknowledging a hand result). `Game.act(seat, action)` applies an action, returns the resulting `GameEvent[]`, and throws `IllegalActionError` for anything not offered.

**Events.** `handStart`, `exchangeDone`, `dingque`, `draw`, `flower`, `kita`, `redeem`, `discard`, `riichi`, `call`, `kan`, `dora`, `payment`, `win`, `handEnd`, `gameEnd` (see `GameEvent` in `core/types.ts`). The client animates from events and renders from views.

Decisions, events and projected views are snapshots. Editing a local copy cannot change the engine’s legal options, scores or earlier plays. The engine copies pending claims while other players decide. At game end, `handsPlayed` counts the final hand and `handLabel` still identifies that hand.

**Views.** `projectView(game, seat)` builds a `PlayerView`. It contains your own hand (`hand`, plus `drawn` separately), every player's public state (melds, discards, flowers, riichi, missing suit, points), the visible wall, the options for `seat` if it must act, and the last result. Other players' concealed tiles are `HIDDEN` (−1). Where the rules let a ready hand be laid open (`CoreRules.reveal`), its tiles and waits are public in `players[seat].reveal`, and the discard event that did it carries them too. A tile its owner draws afterwards stays hidden. Pass `seat: null` for a spectator. `redactEvent` does the same for events (other players' draws become hidden, and so do the concealed tiles of a player who wins while the hand plays on, along with the scored split that would name them: only `players[seat].winTile`, the tile laid face up beside them, is public until the hand ends). These two functions are the only way state leaves the engine. When the hand ends, `lastResult.revealed` lists the hands laid open: every winner's, and those the ruleset shows at a draw, sorted and without the winning tile (which is in the win record). Every other hand stays hidden.

Competition rules set `hiddenKongs`. Other seats and spectators see four hidden tiles for each concealed kong until the hand ends. The engine marks its declaration event with `hidden` so redaction applies on both live updates and reconnect snapshots. In Sanma an extracted North is visible to everyone in the public bonus row (`flowers`). American flowers and jokers remain private rack tiles until shown. An exchange event reveals the viewer's own given and received tiles only.

**The wall.** The engine, prepared walls and table animation share `dealOrder(dealer, size, players)` in `core/deal.ts`. Starting with the dealer, each player gets packets of four followed by a final single tile when needed. The dealer's first live draw is at index 39 in Sanma, 64 in Taiwanese play and 52 elsewhere. Replacements come from the tail in `tailPosition(n, k)` order. `doraPosition` leaves room for four replacements in Riichi or eight in Sanma. `stackWall` (`core/stack.ts`) builds a valid wall for any dealer seat from the same tile set as a shuffled game. `Game.create(config, seed, { walls })` deals these prepared walls in order for lessons and tests.

**Determinism.** `Rng` (`rng.ts`, sfc32) is seeded from the match seed and its state lives in `GameState`. Shuffles, dice, blind Charleston passes and the Sichuan exchange direction all draw from it. `Game.replay(config, seed, log, opts)` replays an action log to the identical state.

## Host (`packages/host`)

`MatchHost` owns one `Game` and exactly `seatCount(config)` seats (`human` or `bot`). Sanma and Kawuxing use three seats. Other tables use four.

- After every change it computes the open decisions and gives each one an id, `${phaseId}:${seat}`. It sends each human a `GameUpdate`: `{ seq, events (redacted), view, decisionId, deadline, snapshot? }`.
- `submit(seat, decisionId, action)` checks the id (a stale id gets `late`), applies the action, and broadcasts the resulting updates synchronously, before returning.
- Bots act through a `Scheduler` after a think time from `Pacing` (`DEFAULT_PACING`; `INSTANT_PACING` in tests). The bot's random choices come from a host RNG seeded from the match seed.
- Disconnected humans are played by their persona after `pacing.autoplay`. With timing on, each decision has a base time plus a per-hand time bank. The clock starts once the deal has been watched (`DEAL_MS`), and runs longer for a seat on a slow connection (`HostOptions.lag`). On timeout, `timeoutAction` plays a plain default: it takes a win that is on offer; otherwise on a turn it discards the drawn tile, on a claim it passes, and for setup choices it asks the AI.
- A bot seat has a `persona` and a `level` (Easy, Normal or Hard; see [rulesets.md](rulesets.md)). Online, the host sends `setLevel` for one seat or for all of them, also in the middle of a match. A house player who takes over a seat gets the room's level, which is also what `setLevel` changes when the seat is still open.
- `botPolicy(seat, view)` can override the AI for any automatic move (lessons script the other players with it). `create` is passed through to `Game.create` (prepared walls).
- `serialize()` returns a `SavedMatch` (config, seed, seats, timing, action log, create options). `MatchHost.restore(saved, opts)` replays it. This one format is both the browser save (`mahjong:save:v1`) and the server's crash-safe persistence.

Tests drive a host with a fake scheduler and instant pacing. See `packages/host/test/host.test.ts`.

## With friends (`packages/protocol`, `packages/server`)

One `Lobby` holds the sessions, rooms and seats, and runs a `MatchHost` for each match. It does not know how its messages travel. On the Bun server it speaks over WebSockets. On the static site it runs in the host's page, which talks to it in memory while guests come in over WebRTC or a relay. [multiplayer.md](multiplayer.md) covers those connections. Everything above them is the same: `OnlineClient`, the screens, the match transport.

`packages/protocol` holds the wire types (`ClientMessage`, `ServerMessage`, `GameUpdate`, `RoomInfo`, `TimingConfig`), `PROTOCOL_VERSION`, and validators for everything that arrives from a client (`parseClientMessage`, `validAction`, `validConfig`). The lobby never trusts a client value it has not validated. It also passes configs through `sanitizeConfig`, which keeps only known options with legal values.

`packages/server`:
- `rooms.ts` holds the `Lobby`. Its header comment documents the whole conversation: hello and token, create or join, seats, start, actions, resync, disconnects and the grace period. Read it before touching online play. Exported as `@mahjong/server/lobby`.
- `persist.ts` describes a stored room (`PersistedRoom`) and checks one before use. `files.ts` (`FileStore`) writes them to `$DATA_DIR/matches`; a hosting browser keeps its one room in `localStorage`. On restart the config is checked, and the seats and players must match the table size. `past` carries what the room knows by token of people who may have left: removed by the host, a seat given up, a hand seen. `server.test.ts` resumes a Sanma turn after a North extraction for both a player and a spectator.
- `util.ts` has the codes, tokens, rate limits and cleaning of names, chat and configs.
- `server.ts` holds `Bun.serve`: the WebSocket upgrade, static assets, the client bundle, `/health`, and `/lan`, which tells a browser on this computer its address on the local network so that invite links work.
- `main.ts` reads the environment: `PORT`, `HOST`, `DATA_DIR`, `PERSIST=0`, `GRACE_SECONDS`, `TRUST_PROXY=1`.

A connection that says no hello within 15 s is closed (`CLOSE.silent`, 4003), and so is one whose seat was opened elsewhere (4001) or that speaks another protocol (4000). Whoever has seen one hand of a deal cannot sit down at another before the next (`Room.knows`, error `seen_hand`).

`rooms.ts`, `persist.ts` and `util.ts` must stay free of Bun and Node. The lobby state survives `bun --hot` reloads. Edits to the lobby code itself need a restart.

`bun test packages/server/test/matches.test.ts` plays every preset and a few of the longer formats on localhost with one WebSocket per player and another for a spectator. On every move it compares the views and events received over the wire to the corresponding projections of a local game with the same seed. It also checks the final state against replay. `packages/client/test/table.test.ts` deals every preset at a table hosted in a page.

A new client message type needs four things: the type in `ClientMessage`, a branch in `parseClientMessage`, handling in `Lobby`, and a test in `packages/server/test/`. Bump `PROTOCOL_VERSION` if old clients would misbehave. Both sides must match: after an update, open tabs need a reload, and the page says so.

Protocol 5 gives each house player a level, lets members watch, sit down in a running match, be removed and be listed to their network, adds quick phrases, connection quality and `late`, and sends deadlines as time used instead of a start time. Protocol 4 added `reveal`. Protocol 3 added variable seat counts, North extraction and the optional `WinRecord.robbedKita` marker, concealed kong privacy, Charleston passes, exposures and joker trades. `HandResult.kongPayments` records transfers already settled during play; the result sheet shows these separately from wins and draw payments, including any refunds.

A room can shrink only if everyone seated still fits. Switching to four seats adds an open place.

## Client session (`packages/client/src/state/session.ts`)

`GameSession` sits between a transport, the `Stage` and the HUD.

- Updates are processed strictly in order. Each one goes to `stage.update(view, events, snapshot)`, which starts the tile motion and returns its duration plus cues (sounds, call stamps) to fire on time.
- The HUD's signals (`view`, `decisionId`, `options`, …) update only once the motion has landed, so a "Pung?" prompt never appears before the discard does. At the start of a hand they show everybody at the table with no tiles yet (`undealt` in `scene/bare.ts`, while `dealing` is true) until the deal has landed.
- A `snapshot` update clears the queue and jumps without animation. When more than a few updates are queued (for example, after the tab slept), the session also jumps ahead.
- A decision's countdown (`Countdown`) is measured from when its update arrived, by this page's clock.
- At a distant table `OnlineClient` shows your own discard before the answer comes (`net/ahead.ts`), then lets the real update fill in the rest.
- User input goes through `session.act(action)` and `session.clickTile(id)`. These attach the current `decisionId` and call `transport.submit`.
- `syncInteraction()` tells the stage which tiles are clickable, emphasised (hints, lesson pulses, coach advice) or dimmed.

## Saves and compatibility

The browser save, server persistence and lesson replays all depend on the engine replaying a log to the same state. If a change alters dealing, RNG consumption or which options are offered, old logs replay differently. A replay that throws is dropped (single-player clears its save; the server logs and skips the room). Say so in your summary when a change does this.
