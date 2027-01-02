/** A browser's worth of globals, hurried time, and a WebRTC that connects inside this process. */
import type { Scheduler } from '@mahjong/host';
import type { Channel } from '../src/net/channel.ts';

/** Time that runs `k` times as fast. */
export const hurried = (k: number): Scheduler => {
  const t0 = performance.now();
  return {
    now: () => Math.round((performance.now() - t0) * k),
    setTimeout: (fn, ms) => setTimeout(fn, ms / k),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  };
};

export async function until(what: string, ok: () => unknown, ms = 4000): Promise<void> {
  for (const end = performance.now() + ms; !ok(); await Bun.sleep(4)) if (performance.now() > end) throw new Error(`timed out: ${what}`);
}

/** Collects what arrives on a channel. */
export function listen(c: Channel): { got: string[]; closed: () => boolean } {
  const got: string[] = [];
  let closed = false;
  c.onMessage = (t) => got.push(t);
  c.onClose = () => (closed = true);
  return { got, closed: () => closed };
}

const GLOBALS = ['window', 'document', 'location', 'history', 'localStorage', 'sessionStorage', 'RTCPeerConnection', 'navigator'] as const;

class Store {
  private m = new Map<string, string>();
  getItem = (k: string) => this.m.get(k) ?? null;
  setItem = (k: string, v: string) => void this.m.set(k, String(v));
  removeItem = (k: string) => void this.m.delete(k);
  clear = () => this.m.clear();
  key = (i: number) => [...this.m.keys()][i] ?? null;
  get length() {
    return this.m.size;
  }
}

/** The browser's locks, as far as `net/awake.ts` asks for them. Each one is held until its promise is done. */
export class FakeLocks {
  readonly held = new Set<string>();
  async request(name: string, _: { ifAvailable: true }, use: (lock: object | null) => unknown): Promise<void> {
    if (this.held.has(name)) return void (await use(null));
    this.held.add(name);
    await use({});
    this.held.delete(name);
  }
  query = async () => ({ held: [...this.held].map((name) => ({ name })) });
}

/** Put the globals in place. Call the result to take them away again: other tests must not find them. */
export function pretendBrowser(more: Record<string, unknown> = {}): () => void {
  const g = globalThis as Record<string, unknown>;
  const before = GLOBALS.map((k) => [k, Object.getOwnPropertyDescriptor(g, k)] as const);
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible', hidden: false });
  const set = { window: new EventTarget(), document: doc, localStorage: new Store(), sessionStorage: new Store(), ...more };
  for (const [k, value] of Object.entries(set)) Object.defineProperty(g, k, { value, configurable: true, writable: true });
  return () => {
    for (const [k, was] of before) {
      if (was) Object.defineProperty(g, k, was);
      else delete g[k];
    }
  };
}

/** Enough of RTCPeerConnection for `net/rtc.ts`. Two connect once each has the other's description and an address. */
export class FakeRtc {
  static all = new Map<string, FakeRtc>();
  /** No route between any two browsers. */
  static blocked = false;
  static links = 0;
  private static n = 0;
  readonly id = `v=0 fake-${++FakeRtc.n}`;
  connectionState = 'new';
  iceGatheringState = 'new';
  localDescription: { type: string; sdp: string } | null = null;
  onicecandidate: ((e: { candidate: unknown }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  onicegatheringstatechange: (() => void) | null = null;
  private remote: string | null = null;
  private addresses = 0;
  private peer: FakeRtc | null = null;
  readonly dc = {
    readyState: 'connecting', bufferedAmount: 0,
    onopen: null as (() => void) | null, onclose: null as (() => void) | null, onerror: null, onmessage: null as ((e: { data: string }) => void) | null,
    send: (data: string) => {
      const to = this.peer;
      setTimeout(() => to?.dc.onmessage?.({ data }), 1);
    },
    close: () => this.shut(),
  };
  constructor() {
    FakeRtc.all.set(this.id, this);
  }
  createDataChannel = () => this.dc;
  createOffer = async () => ({ type: 'offer', sdp: this.id });
  createAnswer = async () => ({ type: 'answer', sdp: this.id });
  async setLocalDescription(d: { type: string; sdp: string }) {
    this.localDescription = d;
    for (const ms of [1, 30]) setTimeout(() => this.onicecandidate?.({ candidate: { candidate: `candidate:${ms}`, toJSON: () => ({ candidate: `candidate:${ms}`, sdpMid: '0' }) } }), ms);
  }
  async setRemoteDescription(d: { type: string; sdp: string }) {
    if (!FakeRtc.all.has(d.sdp)) throw new Error('bad description');
    // as in a browser, one's own offer is no answer to it
    if (d.type === 'answer' && d.sdp === this.id) throw new Error('not an answer');
    this.remote = d.sdp;
  }
  async addIceCandidate() {
    this.addresses++;
    const other = FakeRtc.all.get(this.remote!);
    if (!other || this.peer || FakeRtc.blocked || other.remote !== this.id || !other.addresses) return;
    this.peer = other;
    other.peer = this;
    FakeRtc.links++;
    for (const side of [this, other]) {
      side.connectionState = 'connected';
      side.dc.readyState = 'open';
      setTimeout(() => side.dc.onopen?.(), 1);
    }
  }
  private shut() {
    if (this.dc.readyState === 'closed') return;
    this.dc.readyState = 'closed';
    const other = this.peer;
    this.peer = null;
    if (other) setTimeout(() => other.lose(), 1);
  }
  private lose() {
    if (this.dc.readyState === 'closed') return;
    this.dc.readyState = 'closed';
    this.peer = null;
    this.dc.onclose?.();
  }
  /** From now on the other end hears nothing of this one, not even its goodbye. */
  hush() {
    this.peer = null;
  }
  close() {
    this.shut();
    this.connectionState = 'closed';
  }
  /** Pull the cable: both ends find out. */
  static cutAll() {
    for (const r of FakeRtc.all.values()) if (r.connectionState === 'connected') {
      r.connectionState = 'failed';
      r.onconnectionstatechange?.();
    }
  }
}
