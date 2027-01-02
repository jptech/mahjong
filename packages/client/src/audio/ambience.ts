/**
 * What you hear of each room: seamless loops made once from noise and a few oscillators. The maths
 * is kept apart from WebAudio so it can be tested. Everything wraps around the end of the loop, so
 * there is no seam to hear.
 */
export type Ambience = 'rain' | 'garden' | 'night' | 'fire';

type Rand = () => number;
/** One stereo loop. `gain` sets it beside the others: measured, they average −45 to −48 dB, with peaks well under a discard. */
interface Loop { seconds: number; gain: number; make(rate: number, n: number, rand: Rand): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] }

/** Sample rate of the loops. Nothing in them reaches higher than 9 kHz, and they take half the memory. */
export const AMBIENCE_RATE = 24_000;

/** Noise through two one-pole filters, which pass what lies between `from` and `to` (Hz). */
function hush(rate: number, n: number, rand: Rand, from: number, to: number, level: number): Float32Array<ArrayBuffer> {
  const noise = Float32Array.from({ length: n }, () => rand() * 2 - 1);
  const out = new Float32Array(n);
  const high = 1 - Math.exp((-2 * Math.PI * to) / rate);
  const low = 1 - Math.exp((-2 * Math.PI * from) / rate);
  let a = 0;
  let b = 0;
  // the first lap only settles the filters, so the end runs into the start
  for (let i = 0; i < n * 2; i++) {
    a += (noise[i % n]! - a) * high;
    b += (a - b) * low;
    if (i >= n) out[i - n] = (a - b) * level;
  }
  return out;
}

/** Swell and fall a whole number of times in the loop, never quite to nothing. */
function breathe(out: Float32Array, turns: [times: number, depth: number, phase: number][]): void {
  for (let i = 0; i < out.length; i++) {
    let k = 1;
    for (const [times, depth, phase] of turns) k *= 1 - depth * (0.5 + 0.5 * Math.sin((2 * Math.PI * times * i) / out.length + phase));
    out[i] = out[i]! * k;
  }
}

/** Mix `len` samples of a sound in at `at`, wrapping past the end; `pan` from −1 (left) to 1. */
function place(ch: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>], at: number, len: number, pan: number, sample: (i: number) => number): void {
  const n = ch[0].length;
  const [l, r] = [Math.sqrt((1 - pan) / 2), Math.sqrt((1 + pan) / 2)];
  for (let i = 0; i < len; i++) {
    const j = (at + i) % n;
    const s = sample(i);
    ch[0][j] = ch[0][j]! + s * l;
    ch[1][j] = ch[1][j]! + s * r;
  }
}

/** Rain heard through a window: a low hush, and drops on the sill. */
const rain: Loop = {
  seconds: 9,
  gain: 0.0145,
  make(rate, n, rand) {
    const ch: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] = [hush(rate, n, rand, 110, 1100, 1.7), hush(rate, n, rand, 110, 1100, 1.7)];
    for (let d = 0; d < 9 * 32; d++) {
      const f = (2 * Math.PI * (900 + rand() * 2300)) / rate;
      const len = Math.floor(rate * (0.012 + rand() * 0.03));
      const amp = 0.17 + rand() ** 3 * 1.05;
      place(ch, Math.floor(rand() * n), len, rand() * 2 - 1, (i) => Math.sin(f * i) * amp * Math.exp((-6 * i) / len));
    }
    return ch;
  },
};

/** Three small birds who answer each other, over leaves stirring in a light wind. */
const garden: Loop = {
  seconds: 26,
  gain: 0.02,
  make(rate, n, rand) {
    const ch: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] = [hush(rate, n, rand, 500, 2600, 1.15), hush(rate, n, rand, 500, 2600, 1.15)];
    ch.forEach((c, i) => breathe(c, [[2, 0.7, i], [5, 0.4, 2 + i]]));
    // each bird keeps its own pitch, place and phrase: [hertz, glide, notes, note seconds, gap seconds]
    const birds = [
      { pan: -0.7, loud: 0.8, song: [3300, 700, 3, 0.1, 0.17] },
      { pan: 0.55, loud: 0.55, song: [4300, -900, 5, 0.06, 0.1] },
      { pan: 0.1, loud: 0.35, song: [2500, 350, 2, 0.22, 0.34] },
    ] as const;
    for (let t = 0.6, k = 0; t < 24.5; t += 1.1 + rand() * 2.1, k++) {
      const { pan, loud, song: [hz, glide, notes, note, gap] } = birds[Math.floor(rand() * birds.length)]!;
      const pitch = hz * (0.97 + rand() * 0.06);
      const count = notes + Math.floor(rand() * 2);
      for (let q = 0; q < count; q++) {
        const len = Math.floor(rate * note * (0.85 + rand() * 0.3));
        const amp = loud * (0.6 + rand() * 0.4);
        let phase = 0;
        place(ch, Math.floor((t + q * gap) * rate) % n, len, pan, (i) => {
          const x = i / len;
          phase += (2 * Math.PI * (pitch + glide * Math.sin(Math.PI * x) + q * 60)) / rate;
          return (Math.sin(phase) + 0.12 * Math.sin(2 * phase)) * amp * Math.sin(Math.PI * x) ** 1.5;
        });
      }
    }
    return ch;
  },
};

/** A city a long way down, and crickets in the planters. */
const night: Loop = {
  seconds: 20,
  gain: 0.02,
  make(rate, n, rand) {
    const ch: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] = [hush(rate, n, rand, 70, 320, 4.2), hush(rate, n, rand, 70, 320, 4.2)];
    ch.forEach((c, i) => breathe(c, [[1, 0.5, i * 2], [3, 0.35, 1 + i]]));
    for (const { pan, hz, loud, every } of [{ pan: -0.75, hz: 3900, loud: 0.3, every: 0.8 }, { pan: 0.7, hz: 4350, loud: 0.2, every: 1.25 }]) {
      // a whole number of chirps, so the last is as far from the first as from the one before it
      const chirps = Math.round(20 / every);
      for (let k = 0; k < chirps; k++) {
        if (rand() < 0.25) continue;
        const len = Math.floor(rate * 0.34);
        const f = (2 * Math.PI * hz * (0.995 + rand() * 0.01)) / rate;
        const amp = loud * (0.7 + rand() * 0.3);
        // each chirp is a run of quick pulses that swells
        place(ch, Math.floor((k / chirps) * n), len, pan, (i) => Math.sin(f * i) * amp * Math.sin((Math.PI * i) / len) * Math.max(0, Math.sin((2 * Math.PI * 32 * i) / rate)) ** 2);
      }
    }
    return ch;
  },
};

/** A wood fire: the low flutter of the flames, small crackles and now and then a pop. */
const fire: Loop = {
  seconds: 17,
  gain: 0.02,
  make(rate, n, rand) {
    const ch: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] = [hush(rate, n, rand, 60, 420, 3.2), hush(rate, n, rand, 60, 420, 3.2)];
    ch.forEach((c, i) => breathe(c, [[7, 0.35, i], [19, 0.25, 2 * i], [31, 0.2, 1 + i]]));
    for (let t = 0; t < 17; ) {
      // crackles come in flurries
      const flurry = 1 + Math.floor(rand() ** 2 * 9);
      for (let q = 0; q < flurry; q++) {
        const pop = rand() < 0.06;
        const len = Math.floor(rate * (pop ? 0.03 : 0.003 + rand() * 0.008));
        const amp = pop ? 1.5 : 0.25 + rand() ** 2 * 1.1;
        let last = 0;
        const soft = pop ? 0.25 : 0.55 + rand() * 0.4;
        place(ch, Math.floor((t + rand() * 0.35) * rate) % n, len, 0.15 + rand() * 0.5, (i) => (last += (rand() * 2 - 1 - last) * soft) * amp * Math.exp((-5 * i) / len));
      }
      t += 0.12 + rand() * 0.75;
    }
    return ch;
  },
};

export const LOOPS: Record<Ambience, Loop> = { rain, garden, night, fire };

export function makeLoop(ctx: BaseAudioContext, kind: Ambience): AudioBuffer {
  const { seconds, make } = LOOPS[kind];
  const n = Math.floor(AMBIENCE_RATE * seconds);
  const buffer = ctx.createBuffer(2, n, AMBIENCE_RATE);
  make(AMBIENCE_RATE, n, Math.random).forEach((samples, c) => buffer.copyToChannel(samples, c));
  return buffer;
}
