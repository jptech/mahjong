/**
 * Synthesised sound: no audio files. Tile clacks are filtered noise bursts with a resonant body;
 * calls and wins use soft bell partials.
 */
export type Sfx = 'draw' | 'discard' | 'clack' | 'call' | 'riichi' | 'win' | 'tsumo' | 'shuffle' | 'tick' | 'turn' | 'select' | 'deny' | 'end';

class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  volume = 0.7;
  muted = false;

  private ensure(): AudioContext | null {
    if (typeof AudioContext === 'undefined') return null;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      this.master.connect(comp).connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 0.5;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    this.master!.gain.value = this.muted ? 0 : this.volume;
    return this.ctx;
  }

  /** Call from a user gesture to unlock audio on mobile. */
  unlock(): void {
    this.ensure();
  }

  play(kind: Sfx, delayMs = 0): void {
    if (this.muted || this.volume <= 0) return;
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + Math.max(0, delayMs) / 1000;
    switch (kind) {
      case 'draw':
        this.clack(t, 2600, 0.18, 0.05);
        break;
      case 'clack':
        this.clack(t, 2200, 0.3, 0.06);
        break;
      case 'discard':
        this.clack(t, 1900, 0.5, 0.07);
        this.clack(t + 0.035, 3100, 0.16, 0.03);
        break;
      case 'select':
        this.clack(t, 3400, 0.12, 0.025);
        break;
      case 'shuffle':
        for (let i = 0; i < 26; i++) this.clack(t + i * 0.045 + Math.random() * 0.03, 1500 + Math.random() * 1800, 0.1 + Math.random() * 0.1, 0.04);
        break;
      case 'call':
        this.bell(t, 392, 0.32, 0.9);
        this.bell(t + 0.07, 587.3, 0.2, 0.8);
        break;
      case 'riichi':
        this.bell(t, 784, 0.25, 1.4);
        this.bell(t + 0.12, 1174.7, 0.18, 1.4);
        break;
      case 'tsumo':
      case 'win':
        [523.3, 659.3, 784, 1046.5].forEach((f, i) => this.bell(t + i * 0.09, f, 0.22, 2.2));
        break;
      case 'turn':
        this.bell(t, 880, 0.06, 0.35);
        break;
      case 'tick':
        this.clack(t, 4200, 0.08, 0.015);
        break;
      case 'deny':
        this.bell(t, 220, 0.12, 0.25);
        break;
      case 'end':
        [392, 523.3, 659.3].forEach((f, i) => this.bell(t + i * 0.16, f, 0.2, 2.6));
        break;
    }
  }

  private clack(t: number, freq: number, gain: number, len: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = 6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0005, t + len);
    src.connect(bp).connect(g).connect(this.master!);
    src.start(t, Math.random() * 0.4, len + 0.02);
    // body resonance
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq * 0.42, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.3, t + len);
    const og = ctx.createGain();
    og.gain.setValueAtTime(gain * 0.35, t);
    og.gain.exponentialRampToValueAtTime(0.0005, t + len * 0.9);
    o.connect(og).connect(this.master!);
    o.start(t);
    o.stop(t + len + 0.02);
  }

  private bell(t: number, freq: number, gain: number, len: number): void {
    const ctx = this.ctx!;
    for (const [mult, amp] of [[1, 1], [2.76, 0.35], [5.4, 0.12]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq * mult;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain * amp, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0004, t + len / mult);
      o.connect(g).connect(this.master!);
      o.start(t);
      o.stop(t + len + 0.05);
    }
  }
}

export const sound = new Sound();
