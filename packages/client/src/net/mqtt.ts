/**
 * The small part of MQTT 3.1.1 that passing notes between browsers needs: connect, subscribe and
 * publish at most once, over a WebSocket. Public brokers speak it without an account.
 */

/** A packet from the broker that matters to us. */
export type Packet =
  | { type: 'connack'; ok: boolean }
  | { type: 'suback' }
  | { type: 'pong' }
  | { type: 'publish'; topic: string; payload: Uint8Array<ArrayBuffer> };

const utf8 = new TextEncoder();
const text = new TextDecoder();

function packet(header: number, ...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const length = parts.reduce((n, p) => n + p.length, 0);
  const head = [header];
  // seven bits at a time, lowest first; the eighth says that more follow
  for (let n = length; ; ) {
    const byte = n % 128;
    n = Math.floor(n / 128);
    head.push(n ? byte | 128 : byte);
    if (!n) break;
  }
  const out = new Uint8Array(head.length + length);
  out.set(head);
  let at = head.length;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const bytes = (...b: number[]) => new Uint8Array(b);
function str(s: string): Uint8Array {
  const b = utf8.encode(s);
  const out = new Uint8Array(2 + b.length);
  out.set([b.length >> 8, b.length & 255]);
  out.set(b, 2);
  return out;
}

export function connect(client: string, keepAlive: number, login?: { user: string; password: string }): Uint8Array<ArrayBuffer> {
  const flags = 2 | (login ? 0xc0 : 0); // a clean session
  return packet(0x10, str('MQTT'), bytes(4, flags, keepAlive >> 8, keepAlive & 255), str(client), ...(login ? [str(login.user), str(login.password)] : []));
}
export const subscribe = (id: number, topic: string) => packet(0x82, bytes(id >> 8, id & 255), str(topic), bytes(0));
export const unsubscribe = (id: number, topic: string) => packet(0xa2, bytes(id >> 8, id & 255), str(topic));
export const publish = (topic: string, payload: Uint8Array) => packet(0x30, str(topic), payload);
export const ping = () => packet(0xc0);

/** Cuts a stream of frames into packets: a broker may send several in one, or one in several. */
export class PacketReader {
  private rest = new Uint8Array(0);
  /** Bytes still to come of a packet that is being passed over. */
  private skip = 0;

  /**
   * `max`: larger packets are not ours. They are passed over rather than taken for an error, since
   * anyone may publish to a topic, and would otherwise cut off whoever listens there.
   */
  constructor(private readonly max = 256 * 1024) {}

  /** Throws when the stream cannot be MQTT. */
  read(chunk: Uint8Array): Packet[] {
    const passed = Math.min(this.skip, chunk.length);
    this.skip -= passed;
    const all = new Uint8Array(this.rest.length + chunk.length - passed);
    all.set(this.rest);
    all.set(chunk.subarray(passed), this.rest.length);
    const out: Packet[] = [];
    let at = 0;
    for (;;) {
      let length = 0, size = 1, i = at + 1, more = true;
      for (; more && i < all.length; i++) {
        const b = all[i]!;
        length += (b & 127) * size;
        size *= 128;
        more = (b & 128) !== 0;
        if (more && i - at >= 4) throw new Error('bad packet length');
      }
      if (!more && length > this.max) {
        at = Math.min(all.length, i + length);
        this.skip = i + length - at;
        continue;
      }
      if (more || i + length > all.length) break;
      const p = decode(all[at]!, all.subarray(i, i + length));
      if (p) out.push(p);
      at = i + length;
    }
    this.rest = all.slice(at);
    return out;
  }
}

function decode(header: number, body: Uint8Array<ArrayBuffer>): Packet | null {
  switch (header >> 4) {
    case 2:
      return { type: 'connack', ok: body[1] === 0 };
    case 3: {
      const n = (body[0]! << 8) | body[1]!;
      // above QoS 0, which we never ask for, two bytes of packet id follow the topic
      const start = 2 + n + (header & 6 ? 2 : 0);
      if (start > body.length) throw new Error('bad publish');
      return { type: 'publish', topic: text.decode(body.subarray(2, 2 + n)), payload: body.slice(start) };
    }
    case 9:
      return { type: 'suback' };
    case 13:
      return { type: 'pong' };
    default:
      return null;
  }
}
