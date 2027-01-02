/** A direct connection between two browsers: one ordered, reliable WebRTC data channel. */
import { MAX_FRAME, type Channel } from './channel.ts';

/**
 * Everything one side has to tell the other to connect. It only grows, so the whole of it can be
 * sent again whenever something may have been lost.
 */
export interface RtcState {
  sdp: string;
  ice: RTCIceCandidateInit[];
}

export const canConnect = (): boolean => typeof RTCPeerConnection !== 'undefined';

/** Enough for a phone to move between networks; a connection seldom comes back after it. */
const LOST_AFTER = 10_000;
const MAX_BUFFERED = 1024 * 1024;

export class DirectChannel implements Channel {
  readonly path = 'direct' as const;
  onMessage: (text: string) => void = () => {};
  onClose: () => void = () => {};
  /** This side's half of the introduction has grown. */
  onState: (s: RtcState) => void = () => {};
  onOpen: () => void = () => {};
  private readonly pc: RTCPeerConnection;
  private readonly channel: RTCDataChannel;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private telling: ReturnType<typeof setTimeout> | undefined;
  private closed = false;
  private sdp = '';
  private readonly ice: RTCIceCandidateInit[] = [];
  private applied = 0;
  private theirs: RTCIceCandidateInit[] = [];
  private met: Promise<void> | null = null;

  constructor(iceServers: RTCIceServer[]) {
    this.pc = new RTCPeerConnection({ iceServers });
    this.channel = this.pc.createDataChannel('mahjong', { negotiated: true, id: 0, ordered: true });
    this.channel.onopen = () => {
      if (!this.closed) this.onOpen();
    };
    this.channel.onmessage = (e) => {
      if (typeof e.data !== 'string' || e.data.length > MAX_FRAME) this.close();
      else this.onMessage(e.data);
    };
    this.channel.onclose = this.channel.onerror = () => this.close();
    this.pc.onicecandidate = (e) => {
      if (!e.candidate?.candidate) return;
      this.ice.push(e.candidate.toJSON());
      // they come in a burst
      this.telling ??= setTimeout(() => {
        this.telling = undefined;
        this.tell();
      }, 60);
    };
    this.pc.onconnectionstatechange = () => {
      clearTimeout(this.timer);
      if (this.pc.connectionState === 'failed') this.close();
      else if (this.pc.connectionState === 'disconnected') this.timer = setTimeout(() => this.close(), LOST_AFTER);
    };
  }

  get state(): RtcState | null {
    return this.sdp ? { sdp: this.sdp, ice: this.ice } : null;
  }

  private tell(): void {
    if (this.sdp && !this.closed) this.onState({ sdp: this.sdp, ice: this.ice });
  }

  /** Make the offer. Its candidates follow as they are found. */
  async offer(): Promise<void> {
    await this.pc.setLocalDescription(await this.pc.createOffer());
    this.sdp = this.pc.localDescription?.sdp ?? '';
    this.tell();
  }

  /** What the other side has to say, as often as it says it: an offer is answered. */
  async meet(other: RtcState, answer: boolean): Promise<void> {
    if (other.ice.length > this.theirs.length) this.theirs = other.ice;
    this.met ??= (async () => {
      await this.pc.setRemoteDescription({ type: answer ? 'offer' : 'answer', sdp: other.sdp });
      if (!answer) return;
      await this.pc.setLocalDescription(await this.pc.createAnswer());
      this.sdp = this.pc.localDescription?.sdp ?? '';
      this.tell();
    })();
    try {
      await this.met;
    } catch (e) {
      // the next one may be better
      this.met = null;
      throw e;
    }
    while (!this.closed && this.applied < this.theirs.length) {
      // one address the browser cannot use does not spoil the others
      await this.pc.addIceCandidate(this.theirs[this.applied++]!).catch(() => {});
    }
  }

  /** The description with every candidate in it, for when it can be sent only once. */
  async gathered(limit: number): Promise<RTCSessionDescription> {
    if (this.pc.iceGatheringState !== 'complete') {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, limit);
        this.pc.onicegatheringstatechange = () => {
          if (this.pc.iceGatheringState !== 'complete') return;
          clearTimeout(timer);
          resolve();
        };
      });
    }
    if (!this.pc.localDescription) throw new Error('Could not prepare this connection.');
    return this.pc.localDescription;
  }

  send(text: string): void {
    if (this.closed) return;
    if (this.channel.readyState !== 'open' || this.channel.bufferedAmount > MAX_BUFFERED) return this.close();
    try {
      this.channel.send(text);
    } catch {
      this.close();
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    const open = this.channel.readyState === 'open';
    this.channel.close();
    // closing the connection drops what is still on its way, such as why it is being closed
    if (open) setTimeout(() => this.pc.close(), 500);
    else this.pc.close();
    this.onClose();
  }
}
