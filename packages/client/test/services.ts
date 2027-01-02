/**
 * Stand-ins for the public services that connect two browsers, on this machine: an MQTT broker and
 * a WebTorrent tracker over WebSocket, and a STUN server. For tests and for the check in real
 * browsers (scripts/e2e.ts). They can be told to lose, repeat and delay what they carry.
 */
import type { ServerWebSocket } from 'bun';

export interface Trouble {
  /** Shares of messages lost, and sent twice. */
  lose?: number;
  repeat?: number;
  /** Longest random delay in ms: messages overtake each other. */
  delay?: number;
  /** How long a broker takes to let someone in. */
  slowStart?: number;
}

export interface Service {
  url: string;
  port: number;
  /** Messages passed on, and every topic seen. */
  passed: number;
  topics: Set<string>;
  trouble: Trouble;
  /** Raw payloads, as the operator of the service sees them. */
  seen: Uint8Array[];
  /** Told of every note and its topic, as someone subscribed to everything would be. */
  onPass?: ((topic: string, note: Uint8Array) => void) | undefined;
  /** Cut every connection, as a restart would. */
  cut(): void;
  stop(): Promise<void>;
}

const text = new TextDecoder();

function deliver(s: Service, send: () => void): void {
  const { lose = 0, repeat = 0, delay = 0 } = s.trouble;
  if (Math.random() < lose) return;
  for (let i = Math.random() < repeat ? 2 : 1; i--; ) {
    if (delay) setTimeout(send, Math.random() * delay);
    else send();
  }
}

/** The parts of MQTT 3.1.1 that `net/mqtt.ts` uses, from the other side, written apart from it. */
export function broker(port = 0): Service {
  type Data = { topics: Set<string>; rest: Uint8Array };
  const all = new Set<ServerWebSocket<Data>>();
  const server = Bun.serve<Data>({
    port,
    fetch: (req, srv) => (srv.upgrade(req, { data: { topics: new Set(), rest: new Uint8Array() }, headers: { 'Sec-WebSocket-Protocol': 'mqtt' } }) ? undefined : new Response('mqtt', { status: 426 })),
    websocket: {
      open: (ws) => void all.add(ws),
      close: (ws) => void all.delete(ws),
      message(ws, data) {
        if (typeof data === 'string') return ws.close();
        let b = new Uint8Array([...ws.data.rest, ...new Uint8Array(data)]);
        for (;;) {
          let n = 0, shift = 0, i = 1;
          for (; i < b.length; i++) {
            n |= (b[i]! & 127) << shift;
            shift += 7;
            if (!(b[i]! & 128)) break;
          }
          i++;
          if (i > b.length || b.length < i + n) break;
          packet(ws, b[0]! >> 4, b.slice(i, i + n));
          b = b.slice(i + n);
        }
        ws.data.rest = b;
      },
    },
  });
  const string = (b: Uint8Array, at: number) => {
    const n = (b[at]! << 8) | b[at + 1]!;
    return { s: text.decode(b.subarray(at + 2, at + 2 + n)), end: at + 2 + n };
  };
  const packet = (ws: ServerWebSocket<Data>, type: number, body: Uint8Array) => {
    if (type === 1) setTimeout(() => ws.send(new Uint8Array([0x20, 2, 0, string(body, 0).s === 'MQTT' ? 0 : 1])), service.trouble.slowStart ?? 0);
    else if (type === 12) ws.send(new Uint8Array([0xd0, 0]));
    else if (type === 8) {
      ws.data.topics.add(string(body, 2).s);
      ws.send(new Uint8Array([0x90, 3, body[0]!, body[1]!, 0]));
    } else if (type === 10) ws.data.topics.delete(string(body, 2).s);
    else if (type === 3) {
      const { s: topic, end } = string(body, 0);
      service.topics.add(topic);
      service.passed++;
      service.seen.push(body.slice(end));
      service.onPass?.(topic, body.slice(end));
      const head = [0x30];
      for (let n = body.length; ; ) {
        head.push(n > 127 ? (n & 127) | 128 : n);
        n >>= 7;
        if (!n) break;
      }
      const out = new Uint8Array([...head, ...body]);
      for (const other of all) if (other.data.topics.has(topic)) deliver(service, () => void other.send(out));
    }
  };
  const service: Service = {
    url: `ws://localhost:${server.port}/mqtt`, port: server.port!, passed: 0, topics: new Set(), trouble: {}, seen: [],
    cut: () => [...all].forEach((ws) => ws.terminate()),
    stop: () => server.stop(true),
  };
  return service;
}

/** A strict tracker: an answer must be to an offer it passed on, and only once. */
export function tracker(port = 0): Service {
  type Data = { peers: Map<string, string> };
  const swarms = new Map<string, Map<string, ServerWebSocket<Data>>>();
  const offers = new Map<string, string>();
  const all = new Set<ServerWebSocket<Data>>();
  const server = Bun.serve<Data>({
    port,
    fetch: (req, srv) => (srv.upgrade(req, { data: { peers: new Map() } }) ? undefined : new Response('tracker', { status: 426 })),
    websocket: {
      open: (ws) => void all.add(ws),
      close(ws) {
        all.delete(ws);
        for (const [peer, hash] of ws.data.peers) swarms.get(hash)?.delete(peer);
      },
      message(ws, data) {
        const m = JSON.parse(String(data));
        const swarm = swarms.get(m.info_hash) ?? new Map<string, ServerWebSocket<Data>>();
        swarms.set(m.info_hash, swarm);
        service.topics.add(m.info_hash);
        if (m.event === 'stopped') return void swarm.delete(m.peer_id);
        swarm.set(m.peer_id, ws);
        ws.data.peers.set(m.peer_id, m.info_hash);
        if (m.answer) {
          const to = swarm.get(m.to_peer_id);
          if (!to || offers.get(m.offer_id) !== m.to_peer_id) return void ws.send(JSON.stringify({ 'failure reason': 'no such offer' }));
          offers.delete(m.offer_id);
          pass(to, { action: 'announce', info_hash: m.info_hash, peer_id: m.peer_id, offer_id: m.offer_id, answer: m.answer }, m.answer.sdp);
          return;
        }
        const others = [...swarm].filter(([peer]) => peer !== m.peer_id).map(([, x]) => x).sort(() => Math.random() - 0.5);
        for (const [i, o] of (m.offers ?? []).entries()) {
          if (!others[i]) break;
          offers.set(o.offer_id, m.peer_id);
          pass(others[i], { action: 'announce', info_hash: m.info_hash, peer_id: m.peer_id, offer_id: o.offer_id, offer: o.offer }, o.offer.sdp);
        }
        ws.send(JSON.stringify({ action: 'announce', info_hash: m.info_hash, interval: 120, complete: 0, incomplete: swarm.size }));
      },
    },
  });
  const pass = (to: ServerWebSocket<Data>, m: object, sdp: string) => {
    service.passed++;
    service.seen.push(Uint8Array.from(atob(sdp), (c) => c.charCodeAt(0)));
    deliver(service, () => void to.send(JSON.stringify(m)));
  };
  const service: Service = {
    url: `ws://localhost:${server.port}`, port: server.port!, passed: 0, topics: new Set(), trouble: {}, seen: [],
    cut: () => [...all].forEach((ws) => ws.terminate()),
    stop: () => server.stop(true),
  };
  return service;
}

/** Tells everyone who asks that their public address is this one, so that all of them are on one network. */
export async function stun(address = '203.0.113.7'): Promise<{ url: string; stop(): void }> {
  const MAGIC = [0x21, 0x12, 0xa4, 0x42];
  const socket = await Bun.udpSocket({
    socket: {
      data(s, b, port, from) {
        if (b.length < 20 || b[0] !== 0 || b[1] !== 1) return;
        const ip = address.split('.').map((x, i) => Number(x) ^ MAGIC[i]!);
        const answer = [1, 1, 0, 12, ...b.subarray(4, 20), 0, 0x20, 0, 8, 0, 1, (port >> 8) ^ MAGIC[0]!, (port & 255) ^ MAGIC[1]!, ...ip];
        s.send(new Uint8Array(answer), port, from);
      },
    },
  });
  return { url: `stun:127.0.0.1:${socket.port}`, stop: () => socket.close() };
}
