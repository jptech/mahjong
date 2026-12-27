/** One offer and one reply per direct connection. No external discovery or relay. */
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
        typeof code !== 'string' || !/^[A-Z2-9]{5}$/.test(code) ||
        type !== (expected ? 'answer' : 'offer') || typeof sdp !== 'string' || !sdp.startsWith('v=0') ||
        (expected && (expected.id !== id || expected.table !== table || expected.code !== code))) throw Error();
    return { table, code, id, sdp };
  } catch {
    throw new Error(invalid);
  }
}

export class Peer {
  private pc = new RTCPeerConnection({ iceServers: [] });
  private channel = this.pc.createDataChannel('mahjong', { negotiated: true, id: 0, ordered: true });
  private timer = 0;
  private closed = false;
  onMessage: (text: string) => void = () => {};
  onClose: () => void = () => {};

  constructor(open: () => void) {
    this.channel.onopen = () => {
      if (!this.closed) open();
    };
    this.channel.onmessage = e => {
      if (typeof e.data !== 'string' || e.data.length > 65536) this.close();
      else this.onMessage(e.data);
    };
    this.channel.onclose = this.channel.onerror = () => this.close();
    this.pc.onconnectionstatechange = () => {
      window.clearTimeout(this.timer);
      if (this.pc.connectionState === 'failed') this.close();
      if (this.pc.connectionState === 'disconnected') this.timer = window.setTimeout(() => this.close(), 10000);
    };
  }

  async describe(details: PairDetails, offer?: string): Promise<string> {
    if (offer) await this.pc.setRemoteDescription({ type: 'offer', sdp: offer });
    await this.pc.setLocalDescription(offer ? await this.pc.createAnswer() : await this.pc.createOffer());
    // Gather before sharing. A scan is a single message and can't trickle more candidates.
    if (this.pc.iceGatheringState !== 'complete') {
      await new Promise<void>(resolve => {
        const timer = window.setTimeout(resolve, 12000);
        this.pc.onicegatheringstatechange = () => {
          if (this.pc.iceGatheringState === 'complete') {
            window.clearTimeout(timer);
            resolve();
          }
        };
      });
    }
    const local = this.pc.localDescription;
    if (!local) throw new Error('Could not prepare this connection.');
    return pack(details, local);
  }

  async accept(text: string, details: PairDetails): Promise<void> {
    const { sdp } = await unpack(text, details);
    await this.pc.setRemoteDescription({ type: 'answer', sdp });
  }

  send(text: string): void {
    if (this.closed) return;
    if (this.channel.readyState !== 'open' || this.channel.bufferedAmount > 1024 * 1024) return this.close();
    try {
      this.channel.send(text);
    } catch {
      this.close();
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    window.clearTimeout(this.timer);
    this.channel.close();
    this.pc.close();
    this.onClose();
  }
}
