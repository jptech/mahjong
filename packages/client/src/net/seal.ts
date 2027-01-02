/**
 * What keeps a table private on brokers anyone can listen to. The code (or the network's address)
 * is stretched into the topic to meet on and a key for the first messages. Each guest then agrees
 * on a key of its own with the host (ECDH), so a code learned later opens nothing said before.
 */
const utf8 = new TextEncoder();
const CURVE = { name: 'ECDH', namedCurve: 'P-256' } as const;
/** About a tenth of a second: nothing for a player, a lot for someone trying every code. */
const ROUNDS = 250_000;
export const PUBLIC_KEY_BYTES = 65;
const IV_BYTES = 12;

export type Bytes = Uint8Array<ArrayBuffer>;

export const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/** Web Crypto exists only on https and localhost. */
export const canSeal = (): boolean => typeof crypto !== 'undefined' && !!crypto.subtle;

export interface Meeting {
  /** Where to meet. Says nothing about the secret it came from. */
  topic: string;
  key: CryptoKey;
}

/** Everyone who knows the secret arrives at the same place with the same key. */
export async function meeting(purpose: 'table' | 'network', secret: string): Promise<Meeting> {
  const raw = await crypto.subtle.importKey('raw', utf8.encode(secret), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: utf8.encode(`mahjong ${purpose} v1`), iterations: ROUNDS }, raw, 384));
  return { topic: `mj1/${hex(bits.subarray(0, 16))}`, key: await aes(bits.slice(16)) };
}

const aes = (raw: Bytes) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

/** iv + ciphertext. */
export async function seal(key: CryptoKey, plain: Uint8Array): Promise<Bytes> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const box = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new Uint8Array(plain)));
  const out = new Uint8Array(IV_BYTES + box.length);
  out.set(iv);
  out.set(box, IV_BYTES);
  return out;
}

/** Null for anything not sealed with this key. */
export async function unseal(key: CryptoKey, sealed: Bytes): Promise<Bytes | null> {
  if (sealed.length < IV_BYTES + 16) return null;
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.slice(0, IV_BYTES) }, key, sealed.slice(IV_BYTES)));
  } catch {
    return null;
  }
}

export async function keyPair(): Promise<{ pub: Bytes; secret: CryptoKey }> {
  const pair = (await crypto.subtle.generateKey(CURVE, false, ['deriveBits'])) as CryptoKeyPair;
  return { pub: new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)), secret: pair.privateKey };
}

/** The key only these two can work out. Mixing in both public keys ties it to this conversation. */
export async function agree(secret: CryptoKey, theirs: Bytes, guest: Bytes, host: Bytes): Promise<CryptoKey> {
  const pub = await crypto.subtle.importKey('raw', theirs, CURVE, false, []);
  const shared = await crypto.subtle.importKey('raw', await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, secret, 256), 'HKDF', false, ['deriveBits']);
  const salt = new Uint8Array(guest.length + host.length);
  salt.set(guest);
  salt.set(host, guest.length);
  return aes(new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: utf8.encode('mahjong guest v1') }, shared, 256)));
}
