/**
 * HTTP/WebSocket front end: adapts Bun.serve to the transport-independent Lobby.
 *   /          the browser client (Bun HTML import, passed in by main.ts)
 *   /assets/*  files under the repo's assets/ directory (no traversal, no dotfiles)
 *   /ws        WebSocket endpoint (JSON text frames, permessage-deflate)
 *   /health    JSON status
 *   /lan       this computer's address on the local network, for a browser on this computer
 */
import { realpathSync, statSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { resolve, sep } from 'node:path';
import type { HTMLBundle, Server } from 'bun';
import type { Client, Lobby } from './rooms.ts';
import { errText, networkOf } from './util.ts';

export interface ServerOptions {
  lobby: Lobby;
  port?: number;
  hostname?: string;
  /** The client page (an HTML import). Tests may pass any Response or omit it. */
  index?: HTMLBundle | Response;
  /** Directory served under /assets/. */
  assetsDir?: string;
  /** Long-lived cache headers for assets. */
  production?: boolean;
  development?: false | { hmr: boolean; console: boolean };
  /** Largest accepted WebSocket frame, bytes. */
  maxPayload?: number;
  /** Behind a reverse proxy that sets X-Forwarded-For: believe the address it adds. */
  trustProxy?: boolean;
  /** Seconds without traffic before a socket is dropped (Bun pings before then). */
  idleTimeout?: number;
  log?: (msg: string) => void;
}

export interface WsData {
  client: Client | null;
  network?: string;
}

/**
 * The network a request comes from. Behind a proxy everyone has the proxy's address, so unless the
 * proxy is trusted nobody is taken for a neighbour.
 */
export function requestNetwork(address: string | undefined, forwarded: string | null, trustProxy: boolean): string | undefined {
  if (forwarded === null) return address ? networkOf(address) : undefined;
  const last = forwarded.split(',').at(-1)?.trim();
  return trustProxy && last ? networkOf(last) : undefined;
}

/** The address other devices on the local network reach this computer at: an invitation to localhost goes nowhere. */
export function lanAddress(interfaces = networkInterfaces()): string | null {
  const all = Object.values(interfaces).flatMap((x) => x ?? []).filter((x) => x.family === 'IPv4' && !x.internal && !x.address.startsWith('169.254.'));
  // home networks first: virtual machines and VPNs like the others
  const rank = (a: string) => (a.startsWith('192.168.') ? 0 : a.startsWith('10.') ? 1 : 2);
  return all.map((x) => x.address).sort((a, b) => rank(a) - rank(b))[0] ?? null;
}
const LOOPBACK = /^(::1|127\.|::ffff:127\.)/;

export function createServer(o: ServerOptions): Server<WsData> {
  const { lobby } = o;
  const log = o.log ?? ((m: string) => console.log(`[server] ${m}`));
  const assetsDir = o.assetsDir ? resolve(o.assetsDir) : null;
  const production = o.production ?? false;

  return Bun.serve({
    port: o.port ?? 3000,
    ...(o.hostname ? { hostname: o.hostname } : {}),
    development: o.development ?? false,
    routes: {
      '/': o.index ?? notFound(),
      '/health': () =>
        Response.json(
          { ok: true, uptime: Math.round(process.uptime()), ...lobby.stats() },
          { headers: { 'Cache-Control': 'no-store' } },
        ),
      // nobody else has any business with it
      '/lan': (req: Request, server: Server<WsData>) => (LOOPBACK.test(server.requestIP(req)?.address ?? '') && !req.headers.has('x-forwarded-for') ? Response.json({ address: lanAddress() }, { headers: { 'Cache-Control': 'no-store' } }) : notFound()),
      '/assets/*': (req: Request) => (assetsDir ? serveAsset(req, assetsDir, production) : notFound()),
      '/ws': (req, server) => {
        if (!lobby.canAccept) return new Response('server full', { status: 503, headers: { 'Retry-After': '30' } });
        const network = requestNetwork(server.requestIP(req)?.address, req.headers.get('x-forwarded-for') ?? req.headers.get('forwarded'), o.trustProxy ?? false);
        if (server.upgrade(req, { data: { client: null, ...(network ? { network } : {}) } })) return;
        return new Response('expected a WebSocket upgrade', { status: 426 });
      },
    },
    fetch: () => notFound(),
    error(e) {
      log(`request error: ${errText(e)}`);
      return new Response('internal server error', { status: 500 });
    },
    websocket: {
      data: {} as WsData,
      maxPayloadLength: o.maxPayload ?? 16 * 1024,
      idleTimeout: o.idleTimeout ?? 60,
      sendPings: true,
      perMessageDeflate: true,
      backpressureLimit: 1024 * 1024,
      closeOnBackpressureLimit: true,
      open(ws) {
        try {
          ws.data.client = lobby.connect({
            send: (msg) => {
              ws.send(JSON.stringify(msg));
            },
            close: (code, reason) => ws.close(code, reason),
            ...(ws.data.network ? { network: ws.data.network } : {}),
          });
        } catch (e) {
          log(`ws open error: ${errText(e)}`);
          ws.close(1011, 'internal error');
        }
      },
      message(ws, message) {
        const c = ws.data.client;
        // Binary frames are not part of the protocol: hand over null so they are rejected.
        if (c) lobby.receive(c, typeof message === 'string' ? message : null);
      },
      close(ws) {
        const c = ws.data.client;
        ws.data.client = null;
        if (c) lobby.disconnect(c);
      },
      error(e) {
        log(`ws error: ${errText(e)}`);
      },
    },
  });
}

function notFound(): Response {
  return new Response('not found', { status: 404 });
}

/** Serve one file below `root`, refusing traversal, dotfiles and symlinks that escape. */
export function serveAsset(req: Request, root: string, production: boolean): Response {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  const pathname = new URL(req.url).pathname;
  const prefix = '/assets/';
  if (!pathname.startsWith(prefix)) return notFound();
  let rel: string;
  try {
    rel = decodeURIComponent(pathname.slice(prefix.length));
  } catch {
    return new Response('bad request', { status: 400 });
  }
  if (!rel || rel.length > 512 || /[\0\\:]/.test(rel)) return notFound();
  if (rel.split('/').some((seg) => seg === '' || seg.startsWith('.'))) return notFound();
  const full = resolve(root, rel);
  if (!full.startsWith(root + sep)) return notFound();
  let real: string;
  let realRoot: string;
  try {
    real = realpathSync(full);
    realRoot = realpathSync(root);
    if (!real.startsWith(realRoot + sep)) return notFound();
    const st = statSync(real);
    if (!st.isFile()) return notFound();
    const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    const headers: Record<string, string> = {
      ETag: etag,
      'Cache-Control': production ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    };
    if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
    const file = Bun.file(real);
    if (req.method === 'HEAD') return new Response(null, { headers: { ...headers, 'Content-Type': file.type, 'Content-Length': String(st.size) } });
    return new Response(file, { headers });
  } catch {
    return notFound();
  }
}
