# What multiplayer could do next

Playing with friends works today without a server of ours ([multiplayer.md](multiplayer.md)). This is what more effort or a little money would buy. Prices, limits and reachability were looked up on 2 January 2027; check them again before deciding. Sizes are estimates from reading the code.

## Where the limits are now

1. **The host must stay.** Closing the host's page for good ends the table.
2. **The host's device knows everything.** Fine among friends, useless for strangers or stakes.
3. **Public services promise nothing.** Several are used at once, but all could go.
4. **A relayed game depends on a public broker,** and perhaps 10–30% of pairs of networks need a relay ([callstats.io saw 22% of conferences](https://webrtchacks.com/usage-stats/)).
5. **You need friends.** Nobody else can be found.

## Recommended order

| Step | Cost | Size | Solves |
| --- | --- | --- | --- |
| 1. A broker with an account of our own | $0 | an hour | 3, 4 |
| 2. The Bun server on a small machine, with a domain | $2–7 a month | a day | 1, 2, 3, 4 |
| 3. Hand the table to another browser | $0 | 2–4 days | 1 on the static site |
| 4. Public tables and matchmaking, on the server of step 2 | as 2 | 1–2 weeks | 5 |
| 5. Accounts, ratings, turn-by-turn play with notifications | as 2, plus a database | weeks | |

Steps 1 and 2 are independent. Stop after any of them.

## Without a server

**A broker of our own.** [EMQX Serverless](https://www.emqx.com/en/blog/free-mqtt-broker) is free for 1 million session minutes and 1 GB a month, asks for no card, and stops at the limit instead of charging. Build with `BROKERS='["wss://user:password@…","wss://broker.emqx.io:8084/mqtt"]'`. The password is readable in the page, so give it rights to `mj1/#` only. No code changes.

**TURN** makes the relay a standard part of WebRTC, over UDP, and better on lossy lines than a broker.

| Provider | Free | Works from a static site |
| --- | --- | --- |
| [Metered](https://www.metered.ca/tools/openrelay/) | 20 GB a month by one page, 500 MB by [another](https://www.metered.ca/stun-turn) | yes, with a public key |
| [ExpressTURN](https://www.expressturn.com/) | 1,000 GB a month | probably: a fixed name and password |
| [Cloudflare](https://developers.cloudflare.com/realtime/turn/faq/) | 1,000 GB, then $0.05/GB | no: a server has to [issue credentials](https://developers.cloudflare.com/realtime/turn/generate-credentials/) |

The `ICE` build setting takes any of them. A whole evening for four is a few megabytes, so every quota above is ample.

**Hand the table to another browser.** The room is one JSON document (`PersistedRoom`: seed, moves, seats, tokens) and any browser can open it. The host would send it to a chosen guest when leaving, or keep it with one guest all along for crashes. Guests would call the same code and find the new host. Hard parts: two hosts at once after a network split, and that the document names every hidden tile, so the new host learns them. Hand over between hands, or only on request.

**An installable app.** A manifest and a service worker would let the game start without internet and sit on a home screen. Together with pairing by hand, that is mahjong on a train. Small, and useful by itself.

**Voice.** Direct connections can carry sound. Guests are connected only to the host, who would have to mix it or connect the guests to each other. Medium. Friends usually have a call open already.

**Faster lines for watchers.** Any number may watch, but the host's device sends to each one. Fine up to a dozen.

## With a server

The Bun server in this repository already does all of this today; it only needs a place to run: the host can leave, no player holds the hidden tiles, games survive restarts, connections always work, and a link opens in any browser.

| Place | Cost | Notes |
| --- | --- | --- |
| [Fly.io](https://fly.io/docs/about/pricing/) | $2.19–3.69 a month | Runs as is. Tokyo, Singapore, San Jose. Best fit for China and the US together |
| [Railway](https://docs.railway.com/pricing/plans) | $5 a month including use | Runs as is. Singapore, California, Virginia, Amsterdam |
| [Render](https://render.com/docs/free) | $0, or $7 | The free one sleeps after 15 minutes, needs a minute to wake and forgets running games |
| [Cloudflare Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) | $0 within limits | Needs a port: a Worker in front, `Transport` over its sockets, `MatchStore` on its storage. The free plan fits one object awake all day |
| [Oracle Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) | $0, card needed | A whole machine to look after. Idle ones may be taken back |
| A Mac at home with a [Cloudflare quick tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/) | $0 | For one evening. The address changes each time |

**Recommendation:** Fly.io in Tokyo for groups across the Pacific (China about 95 ms, and no player has to host), or San Jose for groups within North America, with a domain of our own. One process holds all rooms in memory, so run exactly one.

Before a public launch: a Dockerfile, a persistent volume for `DATA_DIR`, and a limit on rooms per address. Rate limits, message checks and saving at shutdown exist.

**Both editions at once** are possible: the static site could try the server first and host in the browser when it is down. Small once a server exists: `serverEnabled` becomes a question asked at run time, and links name the edition.

What a server would make possible:

- **Matchmaking and public tables** (medium). A queue by ruleset and speed, house players after half a minute, reports and blocks. The engine and the information boundary are ready for strangers. It needs enough people to be worth it.
- **Accounts, ratings, history** (large). Sign-in, a database, recovery, privacy rules, and care about players who collude. Replays are nearly free: a match is a seed and a list of moves.
- **Turn-by-turn games over days** (medium to large). The engine does not care how long a move takes. Needs stored games, long limits, and [Web Push](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), which on iPhones works only for a page added to the home screen.
- **Tournaments and leagues** (medium, after accounts). Formats, stakes and standings exist; brackets and schedules do not.
- **Duplicate mahjong** (small to medium). Every table plays the same walls, and results compare across tables. Prepared walls exist (`Game.create(config, seed, { walls })`).

## Reaching players in China

| Host | 2 January 2027 |
| --- | --- |
| `github.io` | loaded from [8 of 8 probes](https://api.globalping.io/v1/measurements/2w8WOgS79fFxwnSwl00021nTV), with [occasional disruption](https://en.greatfire.org/https/github.io) |
| `pages.dev` | [8 of 8](https://api.globalping.io/v1/measurements/2C6lA9aZ47KIm2g9900021nTV) |
| `onrender.com` | 4 of 4, though [others report it blocked](https://en.greatfire.org/https/onrender.com) |
| `workers.dev`, `vercel.app`, `fly.dev` | blocked or failing. A domain of our own avoids the shared name |

- A domain of our own on Cloudflare Pages, or pointing to a server outside the mainland, needs no [ICP filing](https://help.aliyun.com/en/icp-filing/basic-icp-service/product-overview/faq-about-icp-filing-applications-in-different-scenarios). A server inside the mainland does.
- Lines across the border are slow more often than they are broken. Tokyo or Hong Kong (about 95 ms from China) is the usual meeting point.
- Probes were few and only reached the services. Ask a friend in China to open a table before promising anything.

## Other homes for the game

| Idea | For | Against |
| --- | --- | --- |
| Discord Activity | Friends are already there, with voice | [No WebRTC](https://docs.discord.com/developers/activities/development-guides/networking), so it needs the server. Blocked in China |
| Desktop app (Tauri) | Finds tables on a network by itself, hosts for browsers on it | A download per system, signing, updates |
| Steam | Its relay network, invites, friends | [$100](https://partner.steamgames.com/doc/gettingstarted/appfee), a native build, a store page |
| WeChat mini program | Where Chinese players are | Not looked into. Expect another runtime, registration in China and rules for tile games |
