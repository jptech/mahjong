/**
 * What keeps a table private on brokers anyone can listen to. The code (or the network's address)
 * is stretched into the topic to meet on and a key for the first messages. Each guest then agrees
 * on keys of its own with the host (ECDH), so a code learned later opens nothing said before. The
 * host's side of that includes a key pair that belongs to the table, so a guest who has been there,
 * or has a link that names it, cannot be taken in by someone else who knows the code.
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

export interface KeyPair {
  pub: Bytes;
  secret: CryptoKey;
}

/** With `keep`, one that `packKeys` can write down. */
export async function keyPair(keep = false): Promise<KeyPair> {
  const pair = (await crypto.subtle.generateKey(CURVE, keep, ['deriveBits'])) as CryptoKeyPair;
  return { pub: new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)), secret: pair.privateKey };
}

export const packKeys = (k: KeyPair): Promise<JsonWebKey> => crypto.subtle.exportKey('jwk', k.secret);

/** Throws for anything that is not such a key. */
export async function unpackKeys(jwk: JsonWebKey): Promise<KeyPair> {
  const secret = await crypto.subtle.importKey('jwk', jwk, CURVE, true, ['deriveBits']);
  const part = (s = '') => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
  const pub = new Uint8Array([4, ...part(jwk.x), ...part(jwk.y)]);
  if (pub.length !== PUBLIC_KEY_BYTES) throw new Error('not a key');
  return { pub, secret };
}

/** A name for a public key, short enough for a link and too long to find another key for. */
export const fingerprint = async (pub: Bytes): Promise<string> => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', pub)).subarray(0, 8));

/** One key for each direction: a note sent back to where it came from must not open. */
export interface Keys {
  toHost: CryptoKey;
  toGuest: CryptoKey;
}

/**
 * The keys only these two can work out. Each pair is one's own secret and a key of the other's;
 * both sides give them in the same order. Mixing in all the public keys ties the result to this
 * conversation.
 */
export async function agree(pairs: [CryptoKey, Bytes][], said: Bytes[]): Promise<Keys> {
  const shared = await Promise.all(pairs.map(async ([secret, theirs]) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, CURVE, false, []) }, secret, 256))));
  const key = await crypto.subtle.importKey('raw', concat(shared), 'HKDF', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: concat(said), info: utf8.encode('mahjong guest v1') }, key, 512));
  const [toHost, toGuest] = await Promise.all([aes(bits.slice(0, 32)), aes(bits.slice(32))]);
  return { toHost, toGuest };
}

export function concat(parts: (Uint8Array | number[])[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
