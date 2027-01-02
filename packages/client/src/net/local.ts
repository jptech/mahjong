/**
 * Single-player: the authoritative MatchHost runs in the page with bot opponents. The match is
 * saved to localStorage after every change so a reload can resume it exactly (deterministic replay).
 */
import type { Level } from '@mahjong/ai';
import { MatchHost, DEFAULT_PACING, type Pacing, type SavedMatch, type SeatSetup } from '@mahjong/host';
import { UNTIMED, type GameUpdate } from '@mahjong/protocol';
import { seatCount, type Action, type RulesetConfig } from '@mahjong/engine';
import type { MatchTransport } from './transport.ts';
import { KEYS } from '../state/storage.ts';
import { countWinnings } from '../state/winnings.ts';

const SAVE_KEY = KEYS.save;

export interface LocalMatchOptions {
  config: RulesetConfig;
  me: { name: string; avatar: string };
  opponents: string[]; // persona ids for seats 1..3
  level: Level;
  seed?: string;
  speed: number;
}

export function pacingFor(speed: number): Pacing {
  const k = 1 / Math.max(0.25, speed);
  const s = (r: [number, number]): [number, number] => [r[0] * k, r[1] * k];
  return { ...DEFAULT_PACING, botTurn: s(DEFAULT_PACING.botTurn), botClaim: s(DEFAULT_PACING.botClaim), botSetup: s(DEFAULT_PACING.botSetup) };
}

export class LocalMatch implements MatchTransport {
  readonly kind = 'local' as const;
  private host: MatchHost;
  private listeners = new Set<(u: GameUpdate) => void>();
  private queue: GameUpdate[] = [];
  private flushing = false;

  private constructor(make: (send: (to: unknown, u: GameUpdate) => void, pacing: Pacing) => MatchHost, speed: number) {
    this.host = make((to, u) => {
      if (to === 0) this.deliver(u);
    }, pacingFor(speed));
  }

  static start(o: LocalMatchOptions): LocalMatch {
    const seats: SeatSetup[] = [
      { kind: 'human', name: o.me.name, avatar: o.me.avatar },
      ...o.opponents.slice(0, seatCount(o.config) - 1).map((p): SeatSetup => ({ kind: 'bot', name: p, avatar: p, persona: p, level: o.level })),
    ];
    const m = new LocalMatch(
      (send, pacing) =>
        new MatchHost({
          config: o.config,
          seats,
          seed: o.seed,
          timing: UNTIMED,
          pacing,
          send,
          onChange: moved,
          onGameOver: () => clearSave(),
        }),
      o.speed,
    );
    m.host.setConnected(0, true);
    m.host.start();
    return m;
  }

  static resume(speed: number): LocalMatch | null {
    const saved = loadSave();
    if (!saved) return null;
    try {
      const m = new LocalMatch(
        (send, pacing) => MatchHost.restore(saved, { send, pacing, onChange: moved, onGameOver: () => clearSave() }),
        speed,
      );
      m.host.setConnected(0, true);
      m.host.start();
      return m;
    } catch (e) {
      console.warn('could not resume saved match', e);
      clearSave();
      return null;
    }
  }

  get seats(): SeatSetup[] {
    return Array.from({ length: seatCount(this.host.game.state.config) }, (_, s) => this.host.seatSetup(s));
  }

  /** How hard the house is playing this match (one from before there were levels plays its best). */
  get level(): Level {
    return this.host.seatSetup(1).level ?? 'hard';
  }

  private deliver(u: GameUpdate): void {
    // deliver asynchronously so host callbacks never re-enter UI code synchronously
    this.queue.push(u);
    if (this.flushing) return;
    this.flushing = true;
    queueMicrotask(() => {
      this.flushing = false;
      const q = this.queue;
      this.queue = [];
      for (const x of q) for (const l of this.listeners) l(x);
    });
  }

  subscribe(fn: (u: GameUpdate) => void): () => void {
    this.listeners.add(fn);
    fn(this.host.snapshot(0));
    return () => this.listeners.delete(fn);
  }

  submit(decisionId: string, action: Action): void {
    const r = this.host.submit(0, decisionId, action);
    if (!r.ok) {
      console.warn('action rejected:', r.error);
      this.resync();
    }
  }

  resync(): void {
    this.deliver(this.host.snapshot(0));
  }

  close(): void {
    this.host.dispose();
    this.listeners.clear();
  }
}

function moved(h: MatchHost): void {
  save(h);
  countWinnings(h.game);
}

function save(h: MatchHost): void {
  try {
    if (!h.over) localStorage.setItem(SAVE_KEY, JSON.stringify(h.serialize()));
  } catch {
    /* storage full or unavailable */
  }
}

export function loadSave(): SavedMatch | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as SavedMatch;
    return s.version === 1 ? s : null;
  } catch {
    return null;
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    /* ignore */
  }
}
