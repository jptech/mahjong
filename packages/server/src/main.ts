/**
 * Server entry: `bun run dev` (hot reload, HMR for the client) or `bun run start` (production).
 *
 * Environment:
 *   PORT           listen port (default 3000)
 *   HOST           bind address (default all interfaces)
 *   DATA_DIR       persistence root; running matches go to $DATA_DIR/matches (default <repo>/data)
 *   PERSIST=0      disable match persistence
 *   GRACE_SECONDS  how long a disconnected player keeps their seat (default 90)
 *   TRUST_PROXY=1  behind a reverse proxy: take players' addresses from X-Forwarded-For, so that
 *                  tables are listed to others on the host's network
 */
import { resolve } from 'node:path';
import index from '../../client/index.html';
import { FileStore } from './files.ts';
import { Lobby } from './rooms.ts';
import { createServer, type WsData } from './server.ts';
import { errText } from './util.ts';
import type { Server } from 'bun';

const production = process.env.NODE_ENV === 'production';
const ROOT = resolve(import.meta.dir, '../../..');

function envInt(name: string, fallback: number, lo: number, hi: number): number {
  const v = Number(process.env[name]);
  return Number.isInteger(v) && v >= lo && v <= hi ? v : fallback;
}

const log = (msg: string) => console.log(`${new Date().toISOString()} ${msg}`);

/** State that survives `bun --hot` reloads, so editing code does not drop running games (edits to the
 * lobby code itself — rooms.ts etc. — take effect after a full restart). */
interface HotState {
  lobby: Lobby;
  server: Server<WsData> | null;
  restored: number;
}
const g = globalThis as typeof globalThis & { __mahjong?: HotState };

let state = g.__mahjong;
if (!state) {
  const persist = process.env.PERSIST !== '0';
  const dataDir = resolve(process.env.DATA_DIR ?? resolve(ROOT, 'data'));
  const store = persist ? new FileStore(resolve(dataDir, 'matches'), log) : null;
  const lobby = new Lobby({ store, graceMs: envInt('GRACE_SECONDS', 90, 5, 3600) * 1000, log });
  const restored = lobby.restore();
  const st: HotState = { lobby, server: null, restored };
  g.__mahjong = state = st;

  // Periodic safety flush (changes are also persisted ~2 s after they happen).
  setInterval(() => st.lobby.flushAll(true), 60_000);

  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    log(`${signal}: saving matches and shutting down`);
    try {
      st.lobby.flushAll(true);
    } catch (e) {
      log(`flush failed: ${(e as Error).message}`);
    }
    void st.server?.stop(true);
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('uncaughtException', (e) => log(`uncaught exception: ${e.stack ?? e.message}`));
  process.on('unhandledRejection', (e) => log(`unhandled rejection: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`));
}

const server = createServer({
  lobby: state.lobby,
  port: envInt('PORT', 3000, 0, 65535),
  ...(process.env.HOST ? { hostname: process.env.HOST } : {}),
  index,
  assetsDir: resolve(ROOT, 'assets'),
  production,
  trustProxy: process.env.TRUST_PROXY === '1',
  development: !production && { hmr: true, console: true },
  log,
});
const reloaded = state.server !== null;
state.server = server;
// Bun bundles the client at the first visit. After a restart nobody may visit: open pages only ask
// for the images they still need, and would not get them.
if (production) void fetch(server.url).catch((e) => log(`could not prepare the client: ${errText(e)}`));

if (!reloaded) {
  log(`Mahjong server ${production ? '(production)' : '(development)'} listening on ${server.url.href}` + (state.restored ? ` — ${state.restored} match(es) restored` : ''));
}
