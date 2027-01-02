/**
 * Pairing by hand, for two devices on one network with no internet: one offer and one reply per
 * connection, carried by camera or clipboard. Nothing outside the two devices takes part.
 */
import { DirectChannel } from './rtc.ts';

export const INVITE = '#nearby=';
const REPLY = 'mj-reply-';
const MAX = 16384;
const invalid = 'Check the code and try again. Use the latest invite and reply.';
export interface PairDetails {
  table: string;
  code: string;
  id: string;
}

export function nonce(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
}

export async function pack(details: PairDetails, description: RTCSessionDescriptionInit): Promise<string> {
  const text = JSON.stringify({ ...details, type: description.type, sdp: description.sdp });
  const bytes = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  const packed = new Uint8Array(await new Response(bytes).arrayBuffer());
  if (packed.length > MAX) throw new Error('Connection details are too large. Try another network.');
  const data = btoa(String.fromCharCode(...packed)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  return (description.type === 'offer' ? INVITE : REPLY) + data;
}

export async function unpack(input: string, expected?: PairDetails): Promise<PairDetails & { sdp: string }> {
  try {
    const prefix = expected ? REPLY : INVITE;
    const start = input.indexOf(prefix);
    if (start < 0 || (expected && start !== 0)) throw Error();
    const data = input.slice(start + prefix.length).trim();
    if (data.length > MAX * 2 || !/^[a-zA-Z0-9_-]+$/.test(data)) throw Error();
    const bytes = Uint8Array.from(atob(data.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.length) > MAX) {
        await reader.cancel();
        throw Error();
      }
      chunks.push(value);
    }
    const { table, id, code, type, sdp } = JSON.parse(await new Blob(chunks).text());
    if (![table, id].every(v => typeof v === 'string' && /^[a-f0-9]{24}$/.test(v)) ||
        typeof code !== 'string' || !/^[A-Z2-9]{5,6}$/.test(code) ||
        type !== (expected ? 'answer' : 'offer') || typeof sdp !== 'string' || !sdp.startsWith('v=0') ||
        (expected && (expected.id !== id || expected.table !== table || expected.code !== code))) throw Error();
    return { table, code, id, sdp };
  } catch {
    throw new Error(invalid);
  }
}

/** One side of a hand-made connection. Every address it has goes into the code, since a scan happens once. */
export class Peer {
  readonly channel = new DirectChannel([]);

  async describe(details: PairDetails, offer?: string): Promise<string> {
    if (offer) await this.channel.meet({ sdp: offer, ice: [] }, true);
    else await this.channel.offer();
    return pack(details, await this.channel.gathered(12_000));
  }

  async accept(text: string, details: PairDetails): Promise<void> {
    const { sdp } = await unpack(text, details);
    await this.channel.meet({ sdp, ice: [] }, false);
  }
}
