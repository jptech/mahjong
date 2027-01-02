# Playing with friends

Up to four people play at one table (three in Sanma and Kawuxing), others can watch, and the house fills empty seats. It works in two ways from the same code and the same screens:

| | Static site (GitHub Pages) | Bun server (`bun run start`) |
| --- | --- | --- |
| The table runs | in the host's browser | on the server |
| Players reach it | directly (WebRTC), or through a public broker where no direct way exists | by WebSocket |
| The host leaves for good | the table ends | someone else becomes host |
| The host reloads | the table comes back, game and all | nothing happens to it |
| Needs | free public services, best effort | [a machine to run on](deployment.md#a-server-of-your-own) |

`serverEnabled` in `net/config.ts` decides which one a page is. In development `?p2p` tries the static way on the Bun server.

What a server of our own, or other services, would add is in [multiplayer-opportunities.md](multiplayer-opportunities.md). Where and how to run one is in [deployment.md](deployment.md).

## For players

1. Choose **Host a table for friends**. The table gets a six-character code, a link and a QR code. A table you have set up to play the house can be opened too, with **Open the table**.
2. Friends open the link, scan the square, or type the code under **Join a table**. On the same Wi-Fi they see the table there by itself and press **Join**. They are seated and ready at once.
3. Pick any seat to choose who of the house plays there and how well. **Change** picks the rules and the length. Then start.

Everyone sees the same table: who sits where, who is ready, and what is played. If the host changes the rules after somebody said yes, the lines that changed are marked and that person is asked again. After the last hand everyone is back at this table with the standings, one button away from another match.

The host's page runs the table, so it has to stay open. Another tab in front is fine. A computer or phone that sleeps is not; the page asks the screen to stay on. After a reload or a crash, the same browser offers the table again, and guests return by themselves.

**No internet, only Wi-Fi:** *Pair devices by hand* connects two devices by showing each other a QR code, without any service.

### When something does not work

| What you see | Why, and what helps |
| --- | --- |
| No table answers to that code | The host's page is closed or asleep, or the code is wrong. |
| The services that connect players cannot be reached | A firewall or an ad blocker stops `broker.emqx.io`, `test.mosquitto.org` and the trackers, or there is no internet. Pair by hand on one Wi-Fi, or use another network. |
| Your networks would not let the two browsers connect | No direct way and no broker to relay. A phone hotspot for one side usually solves it. |
| *Connection* says *Through a relay* | It works, with a little more delay. The direct way was blocked, often by company or mobile networks. |
| The table is not under *On your Wi-Fi* | The devices have different public addresses (a VPN, mobile data, separate IPv4 and IPv6 routes), or the host turned the listing off. The code works regardless. |
| A friend has an older version | Both reload the page. The protocol version must match. |

## How two browsers find each other

```
host                             public services                          guest
 │  code 7KQ2MX → topic + key        │                                     │
 │── listens on topic ──────────────▶│◀──────────── knock (public key) ────│  sealed with the code's key
 │── its keys, WebRTC offer ────────▶│────────────────────────────────────▶│  sealed with a key only
 │◀──────────────────────────────────│◀── WebRTC answer, addresses ────────│  these two share
 │◀═══════════════ direct WebRTC data channel ════════════════════════════▶│
 │                                                                         │
 │◀═══ or, after 7 s without one: numbered, sealed frames by broker ══════▶│
```

- **The code** is stretched (PBKDF2, 250,000 rounds) into a meeting topic and a key. Neither shows the code. `net/seal.ts`.
- **Each guest gets keys of its own** (ECDH P-256, HKDF, AES-GCM), one for each direction. Learning the code later opens nothing said before, and a note sent back to where it came from does not open. `net/meet.ts`: `Door` is the host's side and `call` the guest's. The notes on the wire are listed at its top.
- **The table has a key too.** The host makes a key pair when the table opens and keeps it with the table (`KEYS.tableKey`). Its fingerprint is the second half of an invite link, `#table=7KQ2MX.0123456789abcdef`, and a guest's browser remembers it with the seat. From then on only the real host can answer, although others know the code. Whoever types the code for the first time trusts the first answer.
- **Every service at once.** `net/bus.ts` sends a note to all services and hears it once, so any one that both reach is enough. Both sides repeat their latest state until they are connected, so a lost note costs a second or two at most.
- **The relay** (`net/relay.ts`) numbers, acknowledges, orders and repeats frames. It measures the round trip and repeats sooner on a quick line. Each end asks the other for a sign of life every 5 s and gives up after 20 s without one. The questions and answers are numbered, so a stranger who sends old frames again cannot keep a dead line alive. A hand takes about 30–140 KB per guest.
- **Tables nearby** (`net/neighbours.ts`): everyone behind one router has the same public address. A STUN server tells each browser its own, and that address becomes the secret of a meeting topic where hosts answer. On the Bun server the same list comes from the addresses of the connections (`browse`; `TRUST_PROXY=1` behind a proxy).
- **Background tabs** slow down their timers, which would stall the house players and the relay. `net/awake.ts` takes time from a worker instead.

### The services

| Service | Used for | What it can see | Terms |
| --- | --- | --- | --- |
| `broker.emqx.io` (MQTT) | introductions, nearby tables, relay | sealed notes, their size and time, IP addresses | [for prototypes, learning and tests](https://www.emqx.com/en/mqtt/public-mqtt5-broker) |
| `test.mosquitto.org` (MQTT) | the same | the same | [any use, but don't rely on it](https://test.mosquitto.org/) |
| `tracker.openwebtorrent.com`, `tracker.webtorrent.dev` | introductions | the same | [free, no registration](https://openwebtorrent.com/) |
| STUN at Cloudflare, Google, Bilibili | finding the public address | an IP address | none needed |

None needs an account or costs anything, and none promises anything. That is what best effort means here: each can change or vanish, and the others then carry on. `bun run e2e --public` checks that they still answer. To use others, for example a broker with an account of your own, build with them:

```sh
BROKERS='["wss://user:password@host:8084/mqtt"]' TRACKERS='[]' \
ICE='[{"urls":"stun:stun.cloudflare.com:3478"},{"urls":"turn:…","username":"…","credential":"…"}]' bun run build
```

Anything in a static site is public, including a password given this way.

Left out on purpose: HiveMQ's public broker (its terms forbid this), `broker-cn.emqx.io` (an alias of the first broker, unreachable from China in our probes) and PeerJS's cloud (one more service to trust for nothing the trackers do not do).

## Trust

- Guests receive only their own seat's view, as on the server, and the lobby checks every message. The **host's device holds all hands and the wall**. Its page shows only the host's seat, but someone with developer tools could look. Play with people you trust.
- **Whoever has the code can join**, and everyone at the table sees them arrive. The host can **remove** anyone, also those who only watch. That keeps their browser out, but someone determined could come back as a stranger. To be rid of them, end the table and open another: it has a new code.
- **Six characters keep out passers-by, not a determined attacker.** All codes could be worked through in something like a day on a good graphics card (our estimate), and then tables could be found as they open. What that wins is a seat in plain sight. Hands stay sealed between each guest and the host, and a link, unlike a typed code, cannot lead to a false host.
- **Nobody sees two hands of one deal.** Someone who leaves a seat, or watches from one, cannot take another seat until the next hand (`seen_hand`).
- **What a stranger on a broker can do** is slow things down. They see topics and sealed notes, and can send any of them again. An old knock costs the host one answer. When 24 callers are at the door, the one who has waited longest without proving itself makes room. A note too large to be ours is passed over (`PacketReader`).
- Players who connect directly learn each other's IP address, as in any WebRTC call.
- **A listed table can be found by anyone with the same public address**: the household, but also strangers on a mobile network, in an office or a dormitory, and anyone who knows that address and goes to some trouble. They see the host's name, the ruleset and the open seats, and they can join. *Friends on your Wi-Fi can see this table* turns it off, and the choice is remembered.

## Far apart: China to the US, coast to coast

Typical round trips: US coast to coast 70 ms, US east to Europe 90 ms, China to the US 190–250 ms. Mahjong tolerates that as long as the game does not feel stuck and nobody loses time to the line.

- **Your own discard moves at once** when the table is 70 ms or more away (`net/ahead.ts`). The table's answer then fills in the rest. Calls and wins wait for the table, since others may have a better claim.
- **Time spent on the line is not yours.** The client reports its round trip, and the host waits that much longer (up to 2.5 s, plus 0.6 s for everyone) before it plays for you. The countdown you see is measured from when the decision reached you. The time it takes to watch the deal does not count either.
- **A late click is not an error.** If a decision closed while your answer was travelling, the table says `late` and the screen simply moves on.
- **The signal** beside a player's name shows their connection: under 150 ms good, under 400 ms fair, slower beyond.
- **Pick the host in the middle.** Each player's delay is the trip to the host. With players on both US coasts and in Shanghai, a host on the west coast is best.
- **Language:** quick phrases arrive in each reader's own language.
- **From China:** `github.io` and `broker.emqx.io` answered all eight probes on 2 January 2027; `workers.dev` and `vercel.app` are blocked. One STUN server is inside China. WebRTC between real devices in China and the US has not been tried by us.

## When a connection drops

| Who | What happens |
| --- | --- |
| A guest loses the connection | The house plays for them at once. Their seat is theirs for 90 s. The page keeps trying for six minutes. |
| A guest comes back later, or joins mid-game | They get their old seat if the house still plays it. Otherwise they watch and can take over any house seat. |
| A guest reloads | Same tab, same seat. |
| The host reloads or the page crashes | The browser kept the table (`KEYS.table`). A reload reopens it and everyone finds their way back, usually within two seconds. The table still knows who was removed, whose seat was whose, and who has seen a hand (`PersistedRoom.past`). |
| The host opens the game in a second tab | That tab cannot open a table, and does not offer the kept one until the first tab has closed. |
| A guest gives up waiting, and opens the link again | The page looks for the table again, also in the same tab. |
| The host's device sleeps | Guests wait and keep calling. The table goes on when it wakes. |
| The host chooses *End the table*, or leaves | The page asks first, then everyone is told. |
| Answers take long, but come | Nothing. A line counts as lost after 20 s without any. |

Only one tab can host, and only one can sit in a remembered seat (Web Locks).

## The code

| File | What it does |
| --- | --- |
| `net/config.ts` | The services, and which edition this page is |
| `net/mqtt.ts`, `carriers.ts`, `bus.ts` | A small MQTT client, brokers and trackers as carriers of notes, all of them as one |
| `net/seal.ts`, `meet.ts` | Keys, and the introduction |
| `net/channel.ts`, `rtc.ts`, `relay.ts` | The one interface for a connection, and its two kinds |
| `net/host.ts` (`TableHost`) | The lobby from `packages/server/src/rooms.ts` in the page, with its guests |
| `net/neighbours.ts` | Tables on this network |
| `net/links.ts` | How a page reaches a lobby: server, own page, code, or by hand |
| `net/online.ts` (`OnlineClient`) | The room, chat, match, latency and coming back, the same for every link |
| `net/ahead.ts` | Your discard before the answer |
| `net/awake.ts` | Timers in the background, the wake lock, one tab at a time |
| `net/pairing.ts`, `ui/Pairing.tsx` | Pairing by hand |
| `state/tables.ts` | What the screens call: open, join, reopen, resume, invite links |
| `ui/Online.tsx`, `Join.tsx` | Getting to a table: your name, hosting, a code, tables nearby |
| `ui/table/Friends.tsx`, `Invite.tsx`, `ui/Chat.tsx` | The table before, between and after matches ([client.md](client.md#the-table-screen-uitable)) |

The browser may import only `@mahjong/server/lobby`, `/persist` and `/util`. Files belong in `files.ts`, which the browser never loads.

The wire protocol is documented at the top of `packages/server/src/rooms.ts` and typed in `packages/protocol`. See [architecture.md](architecture.md) for how to add a message.

## Testing

| What | How |
| --- | --- |
| Carriers, sealing, introductions, relay under loss, repeats and delay | `packages/client/test/net.test.ts`, with a local broker, tracker and STUN server (`services.ts`) |
| Strangers on the broker: notes sent back, knocks and frames repeated, a false host (also one with the real public key), notes too large, a flood of frames | the same file, and `table.test.ts` |
| A hosted table: every preset dealt, nobody sees hidden tiles, reconnects, host reload, one tab to a seat | `packages/client/test/table.test.ts` |
| The client on slow and silent lines; invitations; a whole match and its rematch on a real server | `packages/client/test/client.test.ts`, `tables.test.ts` |
| The discard shown ahead equals the engine's, in every preset | `packages/client/test/ahead.test.ts` |
| Pairing codes | `packages/client/test/pairing.test.ts` |
| Lobby, seats, levels, latency, persistence, WebSockets | `packages/server/test/` |
| Real browsers, real WebRTC: direct, tracker only, by hand, relay with the delay of another continent, reloads of guest and host, second tabs, links opened at a table, a match and a rematch, the Bun server restarting mid-game | `bun run e2e` (half a minute, needs Chrome) |
| The same on a machine without graphics, such as a CI runner | `bun run e2e --soft` (about two minutes, one scene at a time) |
| The real public services | `bun run e2e --public`, or `--live` on the published page |

`--shots <dir>` keeps pictures and `--only <words>` plays the scenes with that in their name. In the page, `globalThis.__mjNet = { brokers, trackers, ice, relayOnly }`, set before it loads, replaces the services, and `?debug` exposes `__mj.online`.

The automated checks run in Chrome. On 2 January 2027 the engines of Safari (Playwright's WebKit) and Firefox hosted and joined each other's tables and Chrome's by hand, directly and through the relay, with reloads on both sides.

What nobody has tried: real home routers, mobile networks, Safari on an iPhone, and devices in different countries. Try those before relying on a particular combination.
