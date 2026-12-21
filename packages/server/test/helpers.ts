import { timeoutAction, type Scheduler } from '@mahjong/host';
import { PROTOCOL_VERSION, type GameUpdate, type RoomInfo, type ServerMessage } from '@mahjong/protocol';
import type { Client, Lobby } from '../src/rooms.ts';

/** Deterministic virtual clock. */
export class FakeClock implements Scheduler {
  t = 1_000_000;
  private q: { at: number; fn: () => void; id: number }[] = [];
  private id = 0;
  now() {
    return this.t;
  }
  setTimeout(fn: () => void, ms: number) {
    const id = ++this.id;
    this.q.push({ at: this.t + Math.max(0, ms), fn, id });
    return id;
  }
  clearTimeout(h: unknown) {
    this.q = this.q.filter((x) => x.id !== h);
  }
  get pending(): number {
    return this.q.length;
  }
  /** Run the next timer. Returns false when nothing is scheduled. */
  step(): boolean {
    if (!this.q.length) return false;
    this.q.sort((a, b) => a.at - b.at || a.id - b.id);
    const next = this.q.shift()!;
    this.t = Math.max(this.t, next.at);
    next.fn();
    return true;
  }
  /** Move time forward, running everything due on the way. */
  advance(ms: number) {
    const end = this.t + ms;
    for (;;) {
      this.q.sort((a, b) => a.at - b.at || a.id - b.id);
      const next = this.q[0];
      if (!next || next.at > end) break;
      this.q.shift();
      this.t = Math.max(this.t, next.at);
      next.fn();
    }
    this.t = end;
  }
  runUntil(pred: () => boolean, limit = 2_000_000) {
    let n = 0;
    while (!pred() && this.step()) if (++n > limit) throw new Error('clock runaway');
  }
}

type Msg<T extends ServerMessage['t']> = Extract<ServerMessage, { t: T }>;

/** A fake connection: records what the lobby sends, and a close behaves like a real socket closing. */
export class TestConn {
  msgs: ServerMessage[] = [];
  closed: { code: number; reason: string } | null = null;
  readonly client: Client;
  private answered = new Set<string>();

  constructor(
    readonly lobby: Lobby,
    readonly clock: FakeClock,
  ) {
    this.client = lobby.connect({
      send: (m) => this.msgs.push(JSON.parse(JSON.stringify(m)) as ServerMessage),
      close: (code, reason) => {
        if (this.closed) return;
        this.closed = { code, reason };
        clock.setTimeout(() => lobby.disconnect(this.client), 0);
      },
    });
  }

  send(m: object | string) {
    this.lobby.receive(this.client, typeof m === 'string' ? m : JSON.stringify(m));
  }

  hello(name: string, token?: string) {
    this.send({ t: 'hello', protocol: PROTOCOL_VERSION, name, avatar: 'cat', ...(token ? { token } : {}) });
    return this;
  }

  /** Simulate a network drop. */
  drop() {
    this.closed = { code: 1006, reason: 'dropped' };
    this.lobby.disconnect(this.client);
  }

  all<T extends ServerMessage['t']>(t: T): Msg<T>[] {
    return this.msgs.filter((m): m is Msg<T> => m.t === t);
  }
  last<T extends ServerMessage['t']>(t: T): Msg<T> | undefined {
    const a = this.all(t);
    return a[a.length - 1];
  }
  clear() {
    this.msgs = [];
  }

  get token(): string {
    return this.last('welcome')!.token;
  }
  get room(): RoomInfo | null {
    const r = this.last('room');
    if (!r) throw new Error('no room message received');
    return r.room;
  }
  get errors(): string[] {
    return this.all('error').map((e) => e.code);
  }
  get updates(): GameUpdate[] {
    return this.all('game').map((g) => g.update);
  }

  /** Answer the latest pending decision with a simple legal action. Returns whether it acted. */
  act(): boolean {
    const u = this.last('game')?.update;
    if (!u || !u.decisionId || !u.view.options || this.answered.has(u.decisionId)) return false;
    this.answered.add(u.decisionId);
    this.send({ t: 'action', decisionId: u.decisionId, action: timeoutAction(u.view, null) });
    return true;
  }
}

/** Advance the clock, letting the given humans answer their decisions, until `done`. */
export function play(clock: FakeClock, humans: TestConn[], done: () => boolean, limit = 1_000_000) {
  let n = 0;
  while (!done()) {
    let acted = false;
    for (const h of humans) if (!h.closed && h.act()) acted = true;
    if (!acted && !clock.step()) break;
    if (++n > limit) throw new Error('play runaway');
  }
}
