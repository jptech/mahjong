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
   in the browser                                on the server
   LocalMatch (net/local.ts)                     Room (server/rooms.ts) → WebSocket
   TutorialMatch (tutorial/runner.ts)            → OnlineClient (net/online.ts)
          └───────────────────┬────────────────────────┘
                              │ MatchTransport: subscribe / submit / resync / close
                     GameSession (client/src/state/session.ts)
                     ├─ Stage (scene/): turns events into tile motion, picks tiles
                     └─ HUD (ui/game/): reads the session's signals
```

The same `MatchHost` runs single-player games in the browser and online games on the server. The client cannot tell which it is talking to, apart from `transport.kind`.

## Engine (`packages/engine`)

**State.** `GameState` (`core/state.ts`) is plain data: config, seed, RNG state, points, round, dealer, the current `HandState` (wall, players, phase) and optional prepared `walls`. It serializes to JSON as it is.

**Phases.** A hand moves through `exchange` → `dingque` (Sichuan only) → `turn` ⇄ `claim` → `handEnd`, and the game ends in `gameEnd`. `turn` records how its tile arrived (live draw, kan replacement, flower replacement, or none after a call). `claim` holds each seat's claim options and responses until every seat has answered. Claims are then resolved by priority, and `multiWin` decides how many players may win on one discard.

**Decisions.** `Game.decisions()` returns `{ seat, options }` for every seat that must act now: one seat on a turn, several during a claim or a simultaneous choice. `Options` is one of `turn`, `claim`, `exchange`, `dingque` or `continue` (acknowledging a hand result). `Game.act(seat, action)` applies an action, returns the resulting `GameEvent[]`, and throws `IllegalActionError` for anything not offered.

**Events.** `handStart`, `exchangeDone`, `dingque`, `draw`, `flower`, `discard`, `riichi`, `call`, `kan`, `dora`, `payment`, `win`, `handEnd`, `gameEnd` (see `GameEvent` in `core/types.ts`). The client animates from events and renders from views.

**Views.** `projectView(game, seat)` builds a `PlayerView`. It contains your own hand (`hand`, plus `drawn` separately), every player's public state (melds, discards, flowers, riichi, missing suit, points), the visible wall, the options for `seat` if it must act, and the last result. Other players' concealed tiles are `HIDDEN` (−1). Pass `seat: null` for a spectator. `redactEvent` does the same for events (other players' draws become hidden, and so do the concealed tiles of a player who wins while the hand plays on, along with the scored split that would name them: only `players[seat].winTile`, the tile laid face up beside them, is public until the hand ends). These two functions are the only way state leaves the engine. When the hand ends, `lastResult.revealed` lists the hands laid open: every winner's, and those the ruleset shows at a draw, sorted and without the winning tile (which is in the win record). Every other hand stays hidden.

**The wall.** The deal takes ring positions 0–51 (dealer first, three rounds of four tiles, then one each). Live draws continue from 52. Replacement draws come from the tail in `tailPosition(n, k)` order, and dora indicators sit near the tail. `stackWall` (`core/stack.ts`) inverts this: given the hands and draws you want, it builds a full valid wall for any dealer seat. Lessons and some tests use it. `Game.create(config, seed, { walls })` deals prepared walls in place of shuffled ones, one per hand.

**Determinism.** `Rng` (`rng.ts`, sfc32) is seeded from the match seed and its state lives in `GameState`. Shuffles, dice and the Sichuan exchange direction all draw from it. `Game.replay(config, seed, log, opts)` replays an action log to the identical state.

## Host (`packages/host`)

`MatchHost` owns one `Game` and four seats (`human` or `bot`, each with a persona).

- After every change it computes the open decisions and gives each one an id, `${phaseId}:${seat}`. It sends each human a `GameUpdate`: `{ seq, events (redacted), view, decisionId, deadline, snapshot? }`.
- `submit(seat, decisionId, action)` checks the id (a stale id is rejected), applies the action, and broadcasts the resulting updates synchronously, before returning.
- Bots act through a `Scheduler` after a think time from `Pacing` (`DEFAULT_PACING`; `INSTANT_PACING` in tests). The bot's random choices come from a host RNG seeded from the match seed.
- Disconnected humans are played by their persona after `pacing.autoplay`. With timing on, each decision has a base time plus a per-hand time bank. On timeout, `timeoutAction` plays a plain default: it takes a win that is on offer; otherwise on a turn it discards the drawn tile, on a claim it passes, and for setup choices it asks the AI.
- `botPolicy(seat, view)` can override the AI for any automatic move (lessons script the other players with it). `create` is passed through to `Game.create` (prepared walls).
- `serialize()` returns a `SavedMatch` (config, seed, seats, timing, action log, create options). `MatchHost.restore(saved, opts)` replays it. This one format is both the browser save (`mahjong:save:v1`) and the server's crash-safe persistence.

Tests drive a host with a fake scheduler and instant pacing. See `packages/host/test/host.test.ts`.

## Online (`packages/protocol`, `packages/server`)

`packages/protocol` holds the wire types (`ClientMessage`, `ServerMessage`, `GameUpdate`, `RoomInfo`, `TimingConfig`), `PROTOCOL_VERSION`, and validators for everything that arrives from a client (`parseClientMessage`, `validAction`, `validConfig`). The server never trusts a client value it has not validated. It also passes configs through `sanitizeConfig`, which keeps only known options with legal values.

`packages/server`:
- `rooms.ts` holds the `Lobby`, with its sessions, rooms, seats and one `MatchHost` per running room. Its header comment documents the whole client–server conversation: hello and token, create or join, seats, start, actions, resync, disconnects and the grace period. Read it before touching online play.
- `server.ts` holds `Bun.serve`, with the WebSocket upgrade, static assets and the client bundle.
- `persist.ts` holds `FileStore`, which writes `$DATA_DIR/matches`; running matches survive a restart.
- `main.ts` reads the environment: `PORT`, `HOST`, `DATA_DIR`, `PERSIST=0`, `GRACE_SECONDS`.

The lobby state survives `bun --hot` reloads. Edits to the lobby code itself need a restart.

A new client message type needs four things: the type in `ClientMessage`, a branch in `parseClientMessage`, handling in `Lobby`, and a test in `packages/server/test/lobby.test.ts`. Bump `PROTOCOL_VERSION` if old clients would misbehave.

## Client session (`packages/client/src/state/session.ts`)

`GameSession` sits between a transport, the `Stage` and the HUD.

- Updates are processed strictly in order. Each one goes to `stage.update(view, events, snapshot)`, which starts the tile motion and returns its duration plus cues (sounds, call stamps) to fire on time.
- The HUD's signals (`view`, `decisionId`, `options`, …) update only once the motion has landed, so a "Pung?" prompt never appears before the discard does.
- A `snapshot` update clears the queue and jumps without animation. When more than a few updates are queued (for example, after the tab slept), the session also jumps ahead.
- User input goes through `session.act(action)` and `session.clickTile(id)`. These attach the current `decisionId` and call `transport.submit`.
- `syncInteraction()` tells the stage which tiles are clickable, emphasised (hints, lesson pulses, coach advice) or dimmed.

## Saves and compatibility

The browser save, server persistence and lesson replays all depend on the engine replaying a log to the same state. If a change alters dealing, RNG consumption or which options are offered, old logs replay differently. A replay that throws is dropped (single-player clears its save; the server logs and skips the room). Say so in your summary when a change does this.
