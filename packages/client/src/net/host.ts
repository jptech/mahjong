/**
 * A table hosted in this browser: the server's own lobby, with the host's page connected in memory
 * and each guest by a channel of its own. Everyone, the host included, gets only their seat's view.
 * The room is kept in the browser, so the host can reload and the guests find their way back.
 */
import { signal } from '@preact/signals';
import type { Scheduler } from '@mahjong/host';
import { Lobby } from '@mahjong/server/lobby';
import { isPersistedRoom, type MatchStore, type PersistedRoom } from '@mahjong/server/persist';
import { randomCode } from '@mahjong/server/util';
import { KEYS } from '../state/storage.ts';
import { awakeClock, keepScreenOn } from './awake.ts';
import { useBus, type Bus } from './bus.ts';
import type { Channel } from './channel.ts';
import { netConfig, type NetConfig } from './config.ts';
import { Door } from './meet.ts';
import { Beacon } from './neighbours.ts';
import { nonce } from './pairing.ts';
import { canSeal, fingerprint, keyPair, packKeys, unpackKeys, type KeyPair } from './seal.ts';

/** A table nobody has come back to for this long is not offered again. */
const KEEP_FOR = 12 * 60 * 60 * 1000;
const MAX_MESSAGE = 16 * 1024;

/** The one hosted room, in the browser's storage. */
const store: MatchStore = {
  save(room) {
    localStorage.setItem(KEYS.table, JSON.stringify(room));
  },
  remove() {
    localStorage.removeItem(KEYS.table);
  },
  loadAll() {
    const room = savedTable();
    return room ? [room] : [];
  },
};

/** The table this browser was hosting, if it can be opened again. */
export function savedTable(): PersistedRoom | null {
  try {
    const room: unknown = JSON.parse(localStorage.getItem(KEYS.table) ?? 'null');
    return isPersistedRoom(room) && Date.now() - room.savedAt < KEEP_FOR ? room : null;
  } catch {
    return null;
  }
}
export function forgetTable(): void {
  try {
    store.remove('');
    localStorage.removeItem(KEYS.tableKey);
  } catch {
    /* storage blocked: nothing was kept */
  }
}

/** The table's own key pair. It is kept with the table, so that guests know it again after a reload. */
async function tableKeys(code: string): Promise<KeyPair> {
  try {
    const kept = JSON.parse(localStorage.getItem(KEYS.tableKey) ?? 'null') as { code?: unknown; key?: JsonWebKey } | null;
    if (kept?.code === code && kept.key) return await unpackKeys(kept.key);
  } catch {
    /* a new one, then */
  }
  const keys = await keyPair(true);
  try {
    localStorage.setItem(KEYS.tableKey, JSON.stringify({ code, key: await packKeys(keys) }));
  } catch {
    /* storage blocked: then the table does not outlive the page either */
  }
  return keys;
}

/** Set apart so that tests can do without a network. */
export interface HostOptions {
  net?: NetConfig;
  bus?: Bus;
  clock?: Scheduler;
}

export class TableHost {
  /** Names the table in hand-made invitations (pairing.ts). */
  readonly table = nonce();
  readonly code = signal<string | null>(null);
  /** Names the table's key in invitations, so that nobody else can pass for the host. */
  readonly fingerprint = signal<string | undefined>(undefined);
  /** Whether guests can find the table by its code. */
  readonly reach = signal<'connecting' | 'open' | 'offline'>('connecting');
  /** The host's own token, when the table was open before. */
  readonly token: string | undefined;
  private readonly lobby: Lobby;
  private readonly guests = new Set<Channel>();
  private readonly net: NetConfig;
  private readonly clock: Scheduler;
  private bus: { bus: Bus; release: () => void } | null = null;
  private door: Door | null = null;
  private beacon: Beacon | null = null;
  private unwatch: (() => void) | null = null;
  private readonly letSleep = keepScreenOn();
  private closed = false;

  constructor(private readonly o: HostOptions = {}, resume = false) {
    this.net = o.net ?? netConfig();
    this.clock = o.clock ?? awakeClock();
    this.lobby = new Lobby({
      maxRooms: 1,
      scheduler: this.clock,
      store,
      code: () => {
        const code = randomCode();
        this.open(code);
        return code;
      },
      log: () => {},
    });
    const saved = resume ? savedTable() : null;
    if (saved && this.lobby.restore()) {
      this.token = saved.hostToken ?? undefined;
      this.open(saved.code);
    }
    window.addEventListener('pagehide', this.flush);
  }

  /** The page goes: write down the last moves, and let the guests know now rather than in half a minute. */
  private readonly flush = (): void => {
    this.lobby.flushAll(true);
    for (const g of this.guests) g.close();
  };

  /** Be there for guests. */
  private open(code: string): void {
    this.code.value = code;
    if (!canSeal()) {
      this.reach.value = 'offline';
      return;
    }
    const own = this.o.bus ? { bus: this.o.bus, release: () => {} } : useBus();
    this.bus = own;
    this.unwatch = own.bus.reach.subscribe((r) => (this.reach.value = r));
    const door = (this.door = new Door(own.bus, (c) => this.attach(c), { ice: this.net.ice, clock: this.clock, ...(this.net.relayOnly ? { relayOnly: true } : {}) }));
    void tableKeys(code).then(async (keys) => {
      await door.open(code, keys);
      this.fingerprint.value = await fingerprint(keys.pub);
    });
    this.beacon = new Beacon(own.bus, this.net.ice, () => {
      const room = this.lobby.room(code);
      return room?.listed ? this.lobby.tableInfo(room) : null;
    });
  }

  /** The host's own connection. Messages are text here too, so the page shares nothing with the engine. */
  connect(): Channel {
    let open = true;
    const channel: Channel = { path: 'local', onMessage: () => {}, onClose: () => {}, send: (text) => this.lobby.receive(client, text), close: () => this.close() };
    const client = this.lobby.connect({
      send: (m) => {
        const text = JSON.stringify(m);
        queueMicrotask(() => open && channel.onMessage(text));
        if (m.t === 'room') this.beacon?.answer();
      },
      close: (code) => {
        queueMicrotask(() => {
          open = false;
          channel.onClose(code);
        });
      },
    });
    return channel;
  }

  attach(channel: Channel): void {
    if (this.closed) return channel.close();
    this.guests.add(channel);
    const client = this.lobby.connect({
      send: (m) => channel.send(JSON.stringify(m)),
      close: () => channel.close(),
    });
    channel.onMessage = (text) => {
      if (text.length > MAX_MESSAGE) channel.close();
      else this.lobby.receive(client, text);
    };
    channel.onClose = () => {
      this.guests.delete(channel);
      this.lobby.disconnect(client);
    };
  }

  /** End the table for everyone. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    window.removeEventListener('pagehide', this.flush);
    this.beacon?.close();
    this.door?.close();
    this.unwatch?.();
    this.lobby.close();
    for (const g of this.guests) g.close();
    forgetTable();
    this.letSleep();
    this.bus?.release();
  }
}
