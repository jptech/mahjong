/**
 * The public services that let two browsers find each other without a server of our own. All are
 * free and need no account, and none is relied on: a table listens on all of them at once, and one
 * that both players reach is enough. docs/multiplayer.md says what each one sees and allows.
 *
 * A build can name others (`wss://user:password@host/mqtt` for a broker with an account):
 *   BROKERS='["wss://…"]' TRACKERS='["wss://…"]' ICE='[{"urls":"turn:…","username":"…","credential":"…"}]' bun run build
 */
declare const __STATIC_BUILD__: boolean;
declare const __BROKERS__: string[] | null;
declare const __TRACKERS__: string[] | null;
declare const __ICE__: RTCIceServer[] | null;

export interface NetConfig {
  /** MQTT brokers over WebSocket: they pass any note, to any number of listeners. */
  brokers: string[];
  /** WebTorrent trackers: they introduce two browsers and nothing more. */
  trackers: string[];
  /** STUN tells a browser its public address; TURN relays when two cannot connect directly. */
  ice: RTCIceServer[];
  /** Never connect directly (tests). */
  relayOnly?: boolean;
}

const DEFAULTS: NetConfig = {
  brokers: ['wss://broker.emqx.io:8084/mqtt', 'wss://test.mosquitto.org:8081/mqtt'],
  trackers: ['wss://tracker.openwebtorrent.com', 'wss://tracker.webtorrent.dev'],
  // the last one is in China. Browsers advise against five or more
  ice: [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302', 'stun:stun.chat.bilibili.com:3478'] }],
};

/** What the page was built with. Tests put their own in `__mjNet` before the page loads. */
export function netConfig(): NetConfig {
  const test = (globalThis as { __mjNet?: Partial<NetConfig> }).__mjNet;
  return {
    brokers: (typeof __BROKERS__ === 'undefined' ? null : __BROKERS__) ?? DEFAULTS.brokers,
    trackers: (typeof __TRACKERS__ === 'undefined' ? null : __TRACKERS__) ?? DEFAULTS.trackers,
    ice: (typeof __ICE__ === 'undefined' ? null : __ICE__) ?? DEFAULTS.ice,
    ...test,
  };
}

/**
 * Whether the page came from our own server, which then hosts the tables. A static site has none,
 * and its tables live in the players' browsers. `?p2p` tries that way out in development.
 */
export const serverEnabled =
  (typeof __STATIC_BUILD__ === 'undefined' || !__STATIC_BUILD__) && !(typeof location !== 'undefined' && new URLSearchParams(location.search).has('p2p'));
