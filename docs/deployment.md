# Putting the game online

The public game is a static site on GitHub Pages and needs no server. A Bun server is optional: it keeps tables alive without their host and hides every hand from every player. [multiplayer.md](multiplayer.md) compares the two, and [multiplayer-opportunities.md](multiplayer-opportunities.md) says what a server would make possible. Nothing but the static site is set up today.

Prices and limits below were looked up between 21 December 2026 and 2 January 2027. Check the live pages before relying on them.

## The static site

A push to `main` runs two workflows:

| Workflow | What it does | If it fails |
| --- | --- | --- |
| [pages.yml](../.github/workflows/pages.yml) | typecheck, `bun run test:quick` (a match and a rematch over a server, in a second), `bun run build`, then publishes `dist/`. About a minute | nothing is published, and the old version stays up |
| [checks.yml](../.github/workflows/checks.yml) | every test, and tables with friends in real browsers (`bun run e2e --soft`). A few minutes, also on pull requests | the site is published all the same. Look at the run, which has pictures of a failed table |

Keep the deployment light: a new test belongs in the checks. They run on a machine about four times slower than a laptop, with 30 s for each test that sets no limit of its own.

After a deployment:

1. Open <https://jptech.github.io/mahjong/>. Browsers may keep the old page for ten minutes, so reload.
2. Run `bun run e2e --live`. Three browsers on your computer meet on the published page, through the real public services, and play.

**Updates and open pages.** Everyone at a table needs the same `PROTOCOL_VERSION` (`packages/protocol`). Raise it when a message changes. Players with an older page are then asked to reload, and a host who reloads gets the table back, unless the update changed how matches replay (rule 5 in [AGENTS.md](../AGENTS.md)).

**A fork** selects GitHub Actions as its Pages source. To use other brokers, trackers or STUN and TURN servers, set `BROKERS`, `TRACKERS` and `ICE` when building ([how](multiplayer.md#the-services)).

## A server of your own

`bun run start` is the whole game in one process: the client, the WebSockets, the rooms, the house players and the saves. It uses about 80–115 MB with nobody connected.

- **Run exactly one.** Rooms live in its memory.
- **Keep `DATA_DIR` on a disk that survives,** and running matches survive a restart. Players reconnect by themselves.
- **Stop it with SIGTERM,** which saves every match first. Start Bun directly, so that the signal reaches it.
- **Set `TRUST_PROXY=1` behind a proxy,** as at every host below. The proxy then says where each player comes from. Without it *On your network* stays empty.
- `/health` answers with JSON for health checks. The other variables are in the [README](../README.md#running-it).

### Which to pick

| Situation | Choice |
| --- | --- |
| Friends, now and then | The static site. No server |
| One room, no internet | `bun run start` on a laptop |
| One evening on a server, at no cost | Cloudflare quick tunnel |
| A permanent link, players on both sides of the Pacific | Fly.io, with a domain |
| Already paying for Railway | Railway |
| A permanent link for $0, and willing to port the server | Cloudflare Durable Object |
| A permanent link for $0, without a port | Render's free plan |

### On a laptop, for one network

```sh
bun run start
ipconfig getifaddr en0   # this Mac's address. Others open http://<address>:3000
```

The laptop must stay awake. Guest Wi-Fi often keeps devices from seeing each other. Invite links name the laptop's address, also when its own page says `localhost`.

### Cloudflare quick tunnel: one evening, no account

```sh
brew install cloudflared
TRUST_PROXY=1 bun run start
cloudflared tunnel --url http://localhost:3000   # in a second terminal
```

Everyone, the host too, opens the https address it prints. The address changes each time, the computer must stay on, and Cloudflare [means it for testing](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/).

### Hosts

| Host | Cost | Notes |
| --- | --- | --- |
| [Fly.io](https://fly.io/docs/about/pricing/) | $2.19–3.69 a month, plus a volume | No port. Tokyo, Singapore, San Jose. The smallest machine has 256 MB, so try it under load first |
| [Railway](https://docs.railway.com/pricing/plans) | $5 a month, which includes $5 of use | No port. Singapore, California, Virginia, Amsterdam |
| [Render](https://render.com/docs/free) | $0, or $7 a month | No port. The free plan has no disk and sleeps after 15 minutes without traffic, which ends running matches. It takes a minute to wake |
| [Cloudflare Durable Object](https://developers.cloudflare.com/durable-objects/platform/pricing/) | $0 within 100,000 requests and 13,000 GB-seconds a day | Needs a port. One 128 MB object can stay awake all day. Past a limit requests fail, and there is no bill |
| [Oracle Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) | $0, card needed | A whole machine to look after. Idle ones may be taken back |

**Where to put it:** Tokyo for groups across the Pacific (about 95 ms from China), San Jose for groups within North America. Use a domain of our own: `fly.dev` and `workers.dev` do not open in China ([details](multiplayer-opportunities.md#reaching-players-in-china)).

**Railway.** Mount a volume at `/data` and set `DATA_DIR=/data`. Set `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=10`, since the default of 0 [leaves no time](https://docs.railway.com/deployments/deployment-teardown) for the last save. Each deployment disconnects players for a moment, because two cannot share a volume. Its pages disagree on the price of memory ($10–50 per GB a month), so an idle server uses somewhere between $1 and $6 of it.

**A Durable Object** needs a Worker in front, a `Transport` over its sockets and a `MatchStore` on its storage. `Lobby` already knows nothing of Bun. Prove first that the house players fit the CPU limits, that all rooms fit in 128 MB, and that matches come back when the object restarts.

### Before opening one to the public

- [ ] A Dockerfile and the host's configuration
- [ ] A volume for `DATA_DIR`, and a restart in the middle of a match to prove it
- [ ] A limit on open rooms per address. There is only one for all rooms together (1,000)
- [ ] A domain

Already in place: limits on messages, checks on every message, saving at shutdown, and invite links that work on plain `http://`. `bun run e2e` restarts a server in the middle of a game.

**Checked:** the production server answered at its address on the local network (the page and `/health`), and stopped cleanly on SIGTERM. **Not checked:** any host in the table, or the tunnel.
