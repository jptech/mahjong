/**
 * The ways a page reaches the lobby its table is in. `OnlineClient` opens a link, speaks the
 * protocol over the channel it gets, and opens it again when the channel is lost.
 */
import { KEYS } from '../state/storage.ts';
import { awakeClock, claim, keepScreenOn } from './awake.ts';
import { useBus } from './bus.ts';
import type { Channel } from './channel.ts';
import { netConfig } from './config.ts';
import type { TableHost } from './host.ts';
import { call, MeetError, type MeetStep } from './meet.ts';
import type { PairDetails } from './pairing.ts';
import { canSeal } from './seal.ts';

export interface Link {
  /**
   * server: rooms on the server the page came from. table: the one hosted in this page. code: a
   * table in another browser. paired: the same, connected by hand, so it cannot be dialled again.
   */
  readonly kind: 'server' | 'table' | 'code' | 'paired';
  /** The room to join as soon as its lobby answers. */
  readonly code?: string;
  open(signal: AbortSignal, onStep: (s: MeetStep) => void): Promise<Channel>;
  /** Proves to the lobby who we were before. */
  token(): string | undefined;
  remember(token: string): void;
  close(): void;
}

const read = (key: string): string | undefined => {
  try {
    return localStorage.getItem(key) ?? undefined;
  } catch {
    return undefined;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* you can still play, but a reload loses the seat */
  }
};

export class ServerLink implements Link {
  readonly kind = 'server';

  open(signal: AbortSignal): Promise<Channel> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      const channel: Channel = {
        path: 'server',
        onMessage: () => {},
        onClose: () => {},
        send: (text) => ws.readyState === WebSocket.OPEN && ws.send(text),
        close: () => ws.close(1000),
      };
      const stop = () => ws.close();
      signal.addEventListener('abort', stop, { once: true });
      ws.onopen = () => resolve(channel);
      ws.onmessage = (e) => channel.onMessage(String(e.data));
      ws.onclose = (e) => {
        signal.removeEventListener('abort', stop);
        reject(new MeetError('offline')); // has no effect once it was open
        channel.onClose(e.code);
      };
    });
  }

  token = () => read(KEYS.token);
  remember = (token: string) => write(KEYS.token, token);
  close(): void {}
}

/** The host's own seat at the table in this page. */
export class TableLink implements Link {
  readonly kind = 'table';
  private mine: string | undefined;

  constructor(readonly host: TableHost) {
    this.mine = host.token;
  }

  open = async () => this.host.connect();
  token = () => this.mine;
  remember(token: string): void {
    this.mine = token;
  }
  close(): void {
    this.host.close();
  }
}

interface SavedSeat {
  code: string;
  token: string;
  /** The fingerprint of the table it is at. */
  table?: string;
}

/** The seat kept at the last table joined by code. */
export function savedSeat(): SavedSeat | null {
  try {
    const s = JSON.parse(read(KEYS.seat) ?? 'null') as Record<string, unknown> | null;
    if (typeof s?.code !== 'string' || typeof s.token !== 'string') return null;
    return { code: s.code, token: s.token, ...(typeof s.table === 'string' ? { table: s.table } : {}) };
  } catch {
    return null;
  }
}

/** What guests have in common: a seat remembered by its table's code, and a screen that stays on. */
abstract class GuestLink implements Link {
  abstract readonly kind: 'code' | 'paired';
  private mine: string | undefined;
  private letGo: (() => void) | null = null;
  private owner = false;
  private closed = false;
  private readonly letSleep = keepScreenOn();

  constructor(
    readonly code: string,
    /** The fingerprint of the table: from its link, or as it was the first time. */
    public table?: string,
  ) {}

  abstract open(signal: AbortSignal, onStep: (s: MeetStep) => void): Promise<Channel>;

  /** One tab at a time may use the remembered seat. Another is a player of its own. */
  protected async settle(): Promise<void> {
    if (this.owner) return;
    const saved = savedSeat(), seat = saved?.code === this.code && (!saved.table || !this.table || saved.table === this.table) ? saved : null;
    this.table ??= seat?.table;
    const letGo = await claim(`seat:${this.code}`, seat ? 4 : 1);
    // given up in the meantime
    if (this.closed) return letGo?.();
    this.letGo = letGo;
    this.owner = letGo !== null;
    if (this.owner) this.mine ??= seat?.token;
  }

  token = () => this.mine;
  remember(token: string): void {
    this.mine = token;
    if (this.owner) write(KEYS.seat, JSON.stringify({ code: this.code, token, table: this.table } satisfies Record<keyof SavedSeat, unknown>));
  }
  close(): void {
    this.closed = true;
    this.letGo?.();
    this.letSleep();
  }
}

/** A table in another browser, found by its code. */
export class CodeLink extends GuestLink {
  readonly kind = 'code';

  async open(signal: AbortSignal, onStep: (s: MeetStep) => void): Promise<Channel> {
    if (!canSeal()) throw new MeetError('offline');
    await this.settle();
    if (signal.aborted) throw new MeetError('stopped');
    const { bus, release } = useBus();
    const { ice, relayOnly } = netConfig();
    return call(bus, this.code, { ice, clock: awakeClock(), ...(relayOnly ? { relayOnly } : {}), ...(this.table ? { table: this.table } : {}), onTable: (x) => (this.table = x), signal, onStep, done: release });
  }
}

/** A connection made by hand (pairing.ts). */
export class PairedLink extends GuestLink {
  readonly kind = 'paired';
  private used = false;

  constructor(private readonly channel: Channel, details: PairDetails) {
    super(details.code);
  }

  async open(): Promise<Channel> {
    if (this.used) throw new MeetError('nobody');
    this.used = true;
    await this.settle();
    return this.channel;
  }

  override close(): void {
    super.close();
    this.channel.close();
  }
}
