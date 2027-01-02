/** Small helpers for the lobby: rate limiting, codes/tokens, input cleaning, safe timers. */
import { PERSONA_BY_ID, PERSONAS } from '@mahjong/ai';
import { defaultsOf, VARIANTS, type OptionValue, type RulesetConfig, type VariantId } from '@mahjong/engine';
import type { Scheduler } from '@mahjong/host';

/** Classic token bucket: `rate` tokens per second, holding at most `burst`. */
export class TokenBucket {
  private tokens: number;
  private last: number;
  constructor(
    private readonly rate: number,
    private readonly burst: number,
    private readonly now: () => number,
  ) {
    this.tokens = burst;
    this.last = now();
  }

  take(n = 1): boolean {
    const t = this.now();
    this.tokens = Math.min(this.burst, this.tokens + (Math.max(0, t - this.last) / 1000) * this.rate);
    this.last = t;
    if (this.tokens < n) return false;
    this.tokens -= n;
    return true;
  }
}

/** Room-code alphabet: uppercase, without look-alikes (no I, L, O, 0, 1). */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;
/** Rooms kept from earlier versions may have five. */
const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{5,${CODE_LENGTH}}$`);

/** Uniformly random code (rejection sampling avoids modulo bias). */
export function randomCode(len = CODE_LENGTH): string {
  const n = CODE_ALPHABET.length;
  const limit = 256 - (256 % n);
  let out = '';
  while (out.length < len) {
    const bytes = crypto.getRandomValues(new Uint8Array(len * 2));
    for (const b of bytes) {
      if (b >= limit) continue;
      out += CODE_ALPHABET[b % n];
      if (out.length === len) break;
    }
  }
  return out;
}

/** Normalise user input for a room code: case-insensitive, ignores spaces and dashes. */
export function normalizeCode(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase();
}

export function isValidCode(code: string): boolean {
  return CODE_RE.test(code);
}

/** Unguessable session token (192 bits, base64url). */
export function newToken(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replaceAll('+', '-').replaceAll('/', '_');
}

// Control characters, zero-width and bidi-override characters (used for spoofing).
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;

/** Clean chat text: strip control/bidi characters, collapse whitespace, cap length (in code points). */
export function cleanChat(text: string, max = 200): string {
  const t = text.replace(UNSAFE_CHARS, ' ').replace(/\s+/g, ' ').trim();
  const cps = Array.from(t);
  return cps.length > max ? cps.slice(0, max).join('') : t;
}

/** Avatars are portrait ids; anything else falls back to a default. */
export function cleanAvatar(avatar: string): string {
  return /^[a-z0-9_-]{1,32}$/i.test(avatar) ? avatar.toLowerCase() : 'cat';
}

/**
 * Validate a ruleset against the variant's option definitions. Unknown keys and out-of-range
 * values are dropped; defaults fill the rest. Returns null for an unknown variant.
 */
export function sanitizeConfig(config: RulesetConfig): RulesetConfig | null {
  const variant = Object.hasOwn(VARIANTS, config.variant) ? VARIANTS[config.variant as VariantId] : undefined;
  if (!variant) return null;
  const opts: Record<string, OptionValue> = defaultsOf(variant);
  for (const def of variant.optionDefs) {
    if (!Object.hasOwn(config.opts, def.key)) continue;
    const v = config.opts[def.key];
    const ok = def.type === 'bool' ? typeof v === 'boolean' : (def.choices ?? []).some((c) => c.value === v);
    if (ok && v !== undefined) opts[def.key] = v;
  }
  return { variant: variant.id, opts };
}

/**
 * People behind one router share an address, so a table can be shown to those around it. Private
 * addresses are one network: the server is then on it. IPv6 gives a home a /64.
 */
export function networkOf(address: string): string {
  const a = address.replace(/^::ffff:/i, '').toLowerCase();
  if (/^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)|^(::1$|f[cd]|fe[89ab])/.test(a)) return 'local';
  if (!a.includes(':')) return a;
  const [head = '', tail] = a.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const full = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':');
}

export function isPersona(id: string): boolean {
  return Object.hasOwn(PERSONA_BY_ID, id);
}

/** Someone who is not at the table yet and, if possible, does not look like one of the people there: `faces` are their portraits. */
export function pickPersona(used: Iterable<string>, faces: Iterable<string> = []): string {
  const taken = new Set(used), alike = new Set(faces);
  const free = PERSONAS.filter((p) => !taken.has(p.id));
  return (free.find((p) => !alike.has(p.id)) ?? free[0] ?? PERSONAS[0]!).id;
}

/** A scheduler whose callbacks can never throw into the event loop. */
export function safeScheduler(base: Scheduler, log: (msg: string) => void): Scheduler {
  return {
    now: () => base.now(),
    setTimeout: (fn, ms) =>
      base.setTimeout(() => {
        try {
          fn();
        } catch (e) {
          log(`timer error: ${errText(e)}`);
        }
      }, ms),
    clearTimeout: (h) => base.clearTimeout(h),
  };
}

export function errText(e: unknown): string {
  return e instanceof Error ? (e.stack ?? e.message) : String(e);
}
