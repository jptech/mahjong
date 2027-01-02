import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { INSTANT_PACING, timeoutAction } from '@mahjong/host';
import { PROTOCOL_VERSION, UNTIMED, type ServerMessage } from '@mahjong/protocol';
import { createServer, FileStore, isPersistedRoom, Lobby, type PersistedRoom } from '../src/index.ts';
import { FakeClock } from './helpers.ts';

const lobby = new Lobby({ pacing: INSTANT_PACING, log: () => {} });
const server = createServer({
  lobby,
  port: 0,
  hostname: '127.0.0.1',
  index: new Response('<!doctype html><title>client</title>', { headers: { 'Content-Type': 'text/html' } }),
  assetsDir: resolve(import.meta.dir, '../../../assets'),
  production: true,
  log: () => {},
});
const base = `http://127.0.0.1:${server.port}`;

afterAll(async () => {
  lobby.dispose();
  await server.stop(true);
});

/** A WebSocket client that queues messages and lets tests await specific ones. */
class WsClient {
  readonly ws: WebSocket;
  private inbox: ServerMessage[] = [];
  private waiters: { pred: (m: ServerMessage) => boolean; resolve: (m: ServerMessage) => void }[] = [];
  readonly closed: Promise<CloseEvent>;

  constructor(port = server.port) {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    this.ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as ServerMessage;
      const i = this.waiters.findIndex((w) => w.pred(m));
      if (i >= 0) this.waiters.splice(i, 1)[0]!.resolve(m);
      else this.inbox.push(m);
    };
    this.closed = new Promise((r) => this.ws.addEventListener('close', r));
  }

  opened(): Promise<void> {
    return new Promise((res, rej) => {
      this.ws.onopen = () => res();
      this.ws.onerror = () => rej(new Error('socket error'));
    });
  }

  send(m: object) {
    this.ws.send(JSON.stringify(m));
  }

  next<T extends ServerMessage['t']>(t: T, pred: (m: Extract<ServerMessage, { t: T }>) => boolean = () => true, ms = 5000): Promise<Extract<ServerMessage, { t: T }>> {
    const match = (m: ServerMessage): m is Extract<ServerMessage, { t: T }> => m.t === t && pred(m as Extract<ServerMessage, { t: T }>);
    const i = this.inbox.findIndex(match);
    if (i >= 0) return Promise.resolve(this.inbox.splice(i, 1)[0] as Extract<ServerMessage, { t: T }>);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out waiting for ${t}`)), ms);
      this.waiters.push({
        pred: match,
        resolve: (m) => {
          clearTimeout(timer);
          resolve(m as Extract<ServerMessage, { t: T }>);
        },
      });
    });
  }
}

describe('over a real WebSocket', () => {
  test('hello → createRoom → start with bots → game updates → act', async () => {
    const c = new WsClient();
    await c.opened();
    c.send({ t: 'hello', protocol: PROTOCOL_VERSION, name: 'Socket', avatar: 'fox' });
    const welcome = await c.next('welcome');
    expect(welcome.name).toBe('Socket');
    expect((await c.next('room')).room).toBeNull();

    c.send({ t: 'createRoom', config: { variant: 'riichi', opts: { length: 'east' } }, timing: UNTIMED });
    const lobbyRoom = (await c.next('room')).room!;
    expect(lobbyRoom.phase).toBe('lobby');
    c.send({ t: 'start' });
    const playing = (await c.next('room', (m) => m.room?.phase === 'playing')).room!;
    expect(playing.seats.map((s) => s.kind)).toEqual(['human', 'bot', 'bot', 'bot']);

    // seat 0 deals first, so a turn decision is pending right away
    const first = await c.next('game', (m) => m.update.decisionId !== null);
    expect(first.update.view.seat).toBe(0);
    c.send({ t: 'action', decisionId: first.update.decisionId, action: timeoutAction(first.update.view, null) });
    // after the discard the bots move on and new updates arrive
    const after = await c.next('game', (m) => m.update.seq > first.update.seq && m.update.view.turn !== 0);
    expect(after.update.events.length).toBeGreaterThan(0);

    c.send({ t: 'ping', at: 7 });
    expect((await c.next('pong')).at).toBe(7);

    // reconnect on a fresh socket with the token: the seat is resumed with a snapshot
    c.ws.close();
    await c.closed;
    const d = new WsClient();
    await d.opened();
    d.send({ t: 'hello', protocol: PROTOCOL_VERSION, name: 'Socket', avatar: 'fox', token: welcome.token });
    expect((await d.next('welcome')).token).toBe(welcome.token);
    const resumed = (await d.next('room')).room!;
    expect(resumed.code).toBe(lobbyRoom.code);
    expect(resumed.seats[0]).toMatchObject({ you: true, connected: true });
    const snap = await d.next('game', (m) => m.update.snapshot === true);
    expect(snap.update.view.seat).toBe(0);
    d.send({ t: 'leaveRoom' });
    expect((await d.next('room', (m) => m.room === null)).room).toBeNull();
    d.ws.close();
  });

  test('wrong protocol version closes the socket with 4000', async () => {
    const c = new WsClient();
    await c.opened();
    c.send({ t: 'hello', protocol: PROTOCOL_VERSION + 1, name: 'Old', avatar: 'cat' });
    expect((await c.next('error')).code).toBe('bad_protocol');
    expect((await c.closed).code).toBe(4000);
  });

  test('garbage and oversized frames are rejected', async () => {
    const c = new WsClient();
    await c.opened();
    c.ws.send('{{{');
    expect((await c.next('error')).code).toBe('bad_message');
    c.ws.send(new Uint8Array([1, 2, 3]));
    expect((await c.next('error')).code).toBe('bad_message');
    c.ws.send('x'.repeat(64 * 1024));
    expect((await c.closed).code).toBe(1009);
  });
});

describe('http routes', () => {
  test('index, health, 404, ws without upgrade', async () => {
    const index = await fetch(`${base}/`);
    expect(index.status).toBe(200);
    expect(await index.text()).toContain('<title>client</title>');
    const health = await fetch(`${base}/health`);
    expect(await health.json()).toMatchObject({ ok: true, rooms: expect.any(Number), connections: expect.any(Number) });
    expect((await fetch(`${base}/nope`)).status).toBe(404);
    expect((await fetch(`${base}/ws`)).status).toBe(426);
  });

  test('assets are served with cache headers and without traversal', async () => {
    const ok = await fetch(`${base}/assets/gen/backdrop.png`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('image/png');
    expect(ok.headers.get('cache-control')).toContain('max-age=31536000');
    const etag = ok.headers.get('etag')!;
    await ok.arrayBuffer();
    expect((await fetch(`${base}/assets/gen/backdrop.png`, { headers: { 'If-None-Match': etag } })).status).toBe(304);
    for (const p of ['/assets/gen/missing.png', '/assets/..%2Fpackage.json', '/assets/gen/..%2F..%2Fpackage.json', '/assets/%2e%2e/package.json', '/assets/gen', '/assets/.hidden', '/assets/%E0%A4%A']) {
      const r = await fetch(`${base}${p}`);
      expect([400, 404]).toContain(r.status);
    }
  });
});

describe('FileStore', () => {
  test('a three-player room resumes after a disk-backed server restart mid-Kita turn', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mahjong-sanma-'));
    const launch = () => {
      const store = new FileStore(dir);
      // Hold bot turns and reconnect grace periods still while sockets reconnect.
      const lobby = new Lobby({ store, scheduler: new FakeClock(), seed: () => 'replay5', log: () => {} });
      const restored = lobby.restore();
      const server = createServer({ lobby, hostname: '127.0.0.1', port: 0, production: true, log: () => {} });
      return { store, lobby, restored, server };
    };
    let app = launch();
    const stop = async () => {
      app.lobby.dispose();
      await app.server.stop(true);
    };
    const connect = async (name: string, token?: string) => {
      const client = new WsClient(app.server.port);
      await client.opened();
      client.send({ t: 'hello', protocol: PROTOCOL_VERSION, name, avatar: 'fox', token });
      const welcome = await client.next('welcome');
      if (token) expect(welcome.token).toBe(token);
      return { client, token: welcome.token, room: (await client.next('room')).room };
    };
    try {
      expect(app.restored).toBe(0);
      const host = await connect('East');
      const watcher = await connect('Watcher');
      host.client.send({ t: 'createRoom', config: { variant: 'sanma', opts: {} }, timing: UNTIMED });
      const room = (await host.client.next('room')).room!;
      expect(room.seats).toHaveLength(3);
      watcher.client.send({ t: 'joinRoom', code: room.code });
      await watcher.client.next('room', (m) => m.room?.code === room.code);
      host.client.send({ t: 'start' });
      const first = (await host.client.next('game', (m) => m.update.decisionId !== null)).update;
      const o = first.view.options;
      if (o?.kind !== 'turn' || !o.kita?.length) throw new Error('expected Kita from the fixture seed');
      const tile = o.kita[0]!;
      host.client.send({ t: 'action', decisionId: first.decisionId, action: { type: 'kita', tile } });
      const after = (await host.client.next('game', (m) => m.update.events.some((e) => e.type === 'kita'))).update;
      expect(after.view.players[0]!.flowers).toEqual([tile]);
      expect(after.view.wall.remaining).toBe(49);
      expect(after.view.drawn).not.toBeNull();
      app.lobby.flushAll(true);
      const saved = app.store.loadAll()[0]!;
      expect(saved.match!.seats).toHaveLength(3);
      expect(saved.match!.log).toEqual([{ seat: 0, action: { type: 'kita', tile } }]);
      expect(isPersistedRoom({ ...saved, humans: [...saved.humans, null] })).toBe(false);
      expect(isPersistedRoom({ ...saved, match: { ...saved.match, config: { variant: 'riichi', opts: {} } } })).toBe(false);
      expect(isPersistedRoom({ ...saved, match: { ...saved.match, config: null } })).toBe(false);
      await stop();
      app = launch();
      expect(app.restored).toBe(1);
      const resumed = await connect('East', host.token);
      expect(resumed.room).toMatchObject({ code: room.code, phase: 'playing', youAreHost: true });
      expect(resumed.room!.seats.map((s) => s.kind)).toEqual(['human', 'bot', 'bot']);
      const state = (await resumed.client.next('game', (m) => !!m.update.snapshot)).update;
      expect(state.view).toEqual(after.view);
      const spectator = await connect('Watcher', watcher.token);
      const other = (await spectator.client.next('game', (m) => !!m.update.snapshot)).update;
      expect(other.view).toMatchObject({ seat: null, hand: [], drawn: null, options: null });
      expect(other.view.players[0]!.flowers).toEqual([tile]);
      resumed.client.send({ t: 'action', decisionId: state.decisionId, action: { type: 'discard', tile: state.view.drawn } });
      const next = (await spectator.client.next('game', (m) => m.update.events.some((e) => e.type === 'discard'))).update;
      expect(next.view.players[0]!.discards[0]?.tile).toBe(state.view.drawn!);
      app.lobby.flushAll(true);
      expect(app.store.loadAll()[0]!.match!.log).toHaveLength(2);
    } finally {
      await stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('round-trips matches, ignores junk, refuses bad codes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mahjong-store-'));
    try {
      const logs: string[] = [];
      const store = new FileStore(join(dir, 'matches'), (m) => logs.push(m));
      const room: PersistedRoom = {
        version: 1,
        code: 'ABCDE',
        savedAt: 1,
        match: { version: 1, config: { variant: 'riichi', opts: {} }, seed: 's', seats: [0, 1, 2, 3].map(() => ({ kind: 'bot', name: 'b', avatar: 'owl', persona: 'owl' })), timing: UNTIMED, log: [], savedAt: 1 },
        humans: [{ token: 't', name: 'n', avatar: 'cat' }, null, null, null],
        spectators: [],
        hostToken: 't',
      };
      store.save(room);
      writeFileSync(join(dir, 'matches', 'JUNK1.json'), '{not json');
      writeFileSync(join(dir, 'matches', 'FGHJK.json'), JSON.stringify({ ...room, code: 'ABCDE' })); // name mismatch
      expect(store.loadAll()).toEqual([room]);
      expect(logs.length).toBe(2);
      expect(() => store.save({ ...room, code: '../x' })).toThrow();
      store.remove('ABCDE');
      expect(store.loadAll()).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
