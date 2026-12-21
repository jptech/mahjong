/**
 * Synthesised sound: no audio files. Tile clacks are filtered noise bursts with a resonant body, no
 * two quite alike; calls and wins use soft bell partials. The rain outside is a short loop made once.
 */
export type Sfx =
  | 'draw' | 'discard' | 'clack' | 'call' | 'riichi' | 'win' | 'lose' | 'slam' | 'reveal' | 'dice'
  | 'shuffle' | 'tick' | 'turn' | 'select' | 'deny' | 'end';

interface SfxOptions {
  /** Left (−1) to right (1): where at the table the sound is. */
  pan?: number;
  /** Further away: another player's hand rather than yours. */
  soft?: boolean;
  /** How big a win is, 0 to 3. */
  grade?: number;
}

/** Level of the rain: measured, its loudest drops stay a few decibels under a discard. */
const RAIN = 0.02;
const RAIN_SECONDS = 7;

class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private volume = 0.7;
  private muted = false;
  /** Where the sound being played goes: the master, or a panner in front of it. */
  private out: AudioNode | null = null;
  private wantRain = false;
  private rain: { src: AudioBufferSourceNode; gain: GainNode } | null = null;

  setLevel(volume: number, muted: boolean): void {
    this.volume = volume;
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : volume;
    this.syncRain();
  }

  /** Rain while there is a table to sit at. Starts with the first sound if the page is not yet allowed any. */
  setAmbience(on: boolean): void {
    this.wantRain = on;
    this.syncRain();
  }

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
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.syncRain();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  /** Call from a user gesture to unlock audio on mobile. */
  unlock(): void {
    this.ensure();
  }

  private syncRain(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const on = this.wantRain && !this.muted && this.volume > 0;
    if (on === !!this.rain) return;
    if (!on) {
      const { src, gain } = this.rain!;
      this.rain = null;
      gain.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
      src.stop(ctx.currentTime + 1.5);
      return;
    }
    const src = ctx.createBufferSource();
    src.buffer = this.rainLoop ??= makeRain(ctx);
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(RAIN, ctx.currentTime + 0.3, 1.4);
    src.connect(gain).connect(this.master);
    src.start();
    this.rain = { src, gain };
  }
  private rainLoop: AudioBuffer | null = null;

  play(kind: Sfx, delayMs = 0, o: SfxOptions = {}): void {
    if (this.muted || this.volume <= 0) return;
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + Math.max(0, delayMs) / 1000;
    this.out = this.master;
    if (o.pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = o.pan;
      p.connect(this.master);
      this.out = p;
    }
    // every tile lands a little differently
    const vary = 0.9 + Math.random() * 0.2;
    const grade = o.grade ?? 0;
    const far = o.soft ? 0.75 : 1;
    switch (kind) {
      case 'draw':
        this.clack(t, 2600 * vary, o.soft ? 0.05 : 0.18, 0.05);
        break;
      case 'clack':
        this.clack(t, 2200 * vary, 0.3, 0.06);
        break;
      case 'discard':
        this.clack(t, 1900 * vary, (0.44 + Math.random() * 0.1) * far, 0.07);
        this.clack(t + 0.028 + Math.random() * 0.02, 3100 * vary, (0.1 + Math.random() * 0.1) * far, 0.03);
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
      case 'slam':
        // the winning tile put down hard on the wood
        this.clack(t, 1500 * vary, 0.75, 0.1);
        this.clack(t + 0.012, 2700 * vary, 0.3, 0.05);
        this.thud(t, 92, 0.55, 0.22);
        break;
      case 'reveal':
        for (let i = 0; i < 13; i++) this.clack(t + i * 0.028, 1900 + i * 45 + Math.random() * 250, 0.1 + Math.random() * 0.06, 0.035);
        this.clack(t + 0.4, 1700, 0.3, 0.08);
        break;
      case 'dice': {
        // the gaps between knocks shorten as they settle
        let at = t;
        for (let i = 0; i < 9; i++) {
          this.clack(at, 3000 + Math.random() * 1500, 0.2 * (1 - i / 11), 0.022);
          at += 0.14 * Math.pow(0.82, i) + Math.random() * 0.012;
        }
        break;
      }
      case 'win': {
        const run = [523.3, 659.3, 784, 1046.5, 1318.5, 1568];
        run.slice(0, 4 + Math.min(2, grade)).forEach((f, i) => this.bell(t + i * 0.09, f, 0.22, 2.2));
        if (grade >= 1) this.gong(t, 0.16 + grade * 0.05, 2.4 + grade * 0.7);
        if (grade >= 2) [1046.5, 1318.5, 1568, 2093].forEach((f, i) => this.bell(t + 0.75 + i * 0.07, f, 0.1, 2.6));
        break;
      }
      case 'lose':
        [392, 466.2].forEach((f, i) => this.bell(t + i * 0.13, f, 0.15, 1.5));
        if (grade >= 2) this.gong(t, 0.2, 2.8);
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
    src.connect(bp).connect(g).connect(this.out!);
    src.start(t, Math.random() * 0.4, len + 0.02);
    // body resonance
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq * 0.42, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.3, t + len);
    const og = ctx.createGain();
    og.gain.setValueAtTime(gain * 0.35, t);
    og.gain.exponentialRampToValueAtTime(0.0005, t + len * 0.9);
    o.connect(og).connect(this.out!);
    o.start(t);
    o.stop(t + len + 0.02);
  }

  /** The table itself taking a knock. */
  private thud(t: number, freq: number, gain: number, len: number): void {
    const o = this.ctx!.createOscillator();
    o.frequency.setValueAtTime(freq * 1.6, t);
    o.frequency.exponentialRampToValueAtTime(freq, t + 0.05);
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0005, t + len);
    o.connect(g).connect(this.out!);
    o.start(t);
    o.stop(t + len + 0.02);
  }

  /** A low gong: close, slightly beating partials under a slow swell. */
  private gong(t: number, gain: number, len: number): void {
    for (const [f, amp] of [[98, 1], [99.3, 0.7], [147.5, 0.45], [233, 0.3], [311, 0.16]] as const) {
      const o = this.ctx!.createOscillator();
      o.frequency.value = f;
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain * amp, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0004, t + len * Math.sqrt(98 / f));
      o.connect(g).connect(this.out!);
      o.start(t);
      o.stop(t + len + 0.05);
    }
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
      o.connect(g).connect(this.out!);
      o.start(t);
      o.stop(t + len + 0.05);
    }
  }
}

/**
 * A seamless loop of rain heard through a window: a low hush, and drops on the sill. Everything wraps
 * around the end of the buffer, so there is no seam to hear.
 */
function makeRain(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const n = Math.floor(rate * RAIN_SECONDS);
  const buffer = ctx.createBuffer(2, n, rate);
  for (let c = 0; c < 2; c++) {
    const out = buffer.getChannelData(c);
    const noise = Float32Array.from({ length: n }, () => Math.random() * 2 - 1);
    const low = 1 - Math.exp((-2 * Math.PI * 1100) / rate);
    const rumble = 1 - Math.exp((-2 * Math.PI * 160) / rate);
    let a = 0;
    let b = 0;
    // the first lap only settles the filters, so the end runs into the start
    for (let i = 0; i < n * 2; i++) {
      a += (noise[i % n]! - a) * low;
      b += (a - b) * rumble;
      if (i >= n) out[i - n] = (a - b * 0.7) * 1.7;
    }
    for (let d = 0; d < RAIN_SECONDS * 16; d++) {
      const at = Math.floor(Math.random() * n);
      const f = (2 * Math.PI * (900 + Math.random() * 2300)) / rate;
      const len = Math.floor(rate * (0.012 + Math.random() * 0.03));
      const amp = 0.12 + Math.random() ** 3 * 0.75;
      for (let i = 0; i < len; i++) {
        const j = (at + i) % n;
        out[j] = out[j]! + Math.sin(f * i) * amp * Math.exp((-6 * i) / len);
      }
    }
  }
  return buffer;
}

export const sound = new Sound();
