/** Browser-hosted tables use the same JSON protocol and seat projections as Bun. */
import { Lobby } from '@mahjong/server/lobby';
import type { ClientMessage, ServerMessage } from '@mahjong/protocol';
import { nonce, type PairDetails, type Peer } from './pairing.ts';
import { KEYS } from '../state/storage.ts';

declare const __STATIC_BUILD__: boolean;
export const serverEnabled = typeof __STATIC_BUILD__ === 'undefined' || !__STATIC_BUILD__;
type Channel = Pick<Peer, 'send' | 'close' | 'onMessage' | 'onClose'>;

export class NearbyHost {
  readonly table = nonce();
  private readonly lobby = new Lobby({ maxRooms: 1 });
  private readonly peers = new Set<Channel>();
  private readonly local = this.lobby.connect({
    // Use a message boundary even on the host so that UI code never shares references with the engine.
    send: m => {
      const raw = JSON.stringify(m);
      queueMicrotask(() => this.receive(raw));
    },
    close: () => this.disconnected(),
  });
  receive: (raw: string) => void = () => {};
  disconnected: () => void = () => {};

  send(m: ClientMessage): void {
    this.lobby.receive(this.local, JSON.stringify(m));
  }

  attach(peer: Channel): void {
    this.peers.add(peer);
    const client = this.lobby.connect({
      send: m => peer.send(JSON.stringify(m)),
      close: () => peer.close(),
    });
    peer.onMessage = raw => {
      if (new TextEncoder().encode(raw).length > 16384) peer.close();
      else this.lobby.receive(client, raw);
    };
    peer.onClose = () => {
      this.peers.delete(peer);
      this.lobby.disconnect(client);
    };
  }

  close(): void {
    for (const peer of this.peers) peer.close();
    this.lobby.dispose();
  }
}

export class NearbyGuest {
  receive: (raw: string) => void = () => {};
  disconnected: () => void = () => {};

  constructor(private peer: Channel, readonly details: PairDetails) {
    peer.onMessage = text => this.receive(text);
    peer.onClose = () => this.disconnected();
  }

  // Never send the WebSocket account token to another player's browser.
  get token(): string | undefined {
    try {
      const saved = JSON.parse(sessionStorage.getItem(KEYS.nearby) ?? 'null');
      return saved?.table === this.details.table ? saved.token : undefined;
    } catch {
      return undefined;
    }
  }

  remember(m: Extract<ServerMessage, { t: 'welcome' }>): void {
    try {
      sessionStorage.setItem(KEYS.nearby, JSON.stringify({ table: this.details.table, token: m.token }));
    } catch {
      /* The guest can still play, but refreshing will lose their seat. */
    }
  }

  send(m: ClientMessage): void {
    this.peer.send(JSON.stringify(m));
  }

  close(): void {
    this.peer.close();
  }
}

export type Nearby = NearbyHost | NearbyGuest;
