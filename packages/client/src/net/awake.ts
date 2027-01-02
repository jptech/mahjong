/**
 * Keeping a table going when nobody looks at it. Browsers slow the timers of a page in the
 * background to one a second, later one a minute, and the house players of a hosted table think by
 * timer, as do frames that go by a broker (relay.ts). A worker's timers keep their pace, so a host may
 * switch tabs.
 */
import { realScheduler, type Scheduler } from '@mahjong/host';

const SOURCE = `const t = new Map();
onmessage = ({ data: [id, ms] }) => {
  clearTimeout(t.get(id));
  if (ms === null) return void t.delete(id);
  t.set(id, setTimeout(() => { t.delete(id); postMessage(id); }, ms));
};`;

let clock: Scheduler | null = null;

/** Timers that keep time in the background, or ordinary ones where there are no workers. */
export function awakeClock(): Scheduler {
  return (clock ??= make());
}

function make(): Scheduler {
  if (typeof document === 'undefined' || typeof Worker === 'undefined') return realScheduler;
  let worker: Worker;
  const waiting = new Map<number, { fn: () => void; due: number }>();
  const run = (id: number) => {
    const w = waiting.get(id);
    waiting.delete(id);
    w?.fn();
  };
  try {
    const url = URL.createObjectURL(new Blob([SOURCE], { type: 'text/javascript' }));
    worker = new Worker(url);
    URL.revokeObjectURL(url);
  } catch {
    return realScheduler;
  }
  let broken = false, next = 1;
  worker.onmessage = (e: MessageEvent<number>) => run(e.data);
  // a strict content policy refuses workers only after the fact: finish by ordinary timers
  worker.onerror = () => {
    broken = true;
    for (const [id, w] of waiting) setTimeout(() => run(id), Math.max(0, w.due - Date.now()));
  };
  return {
    now: () => Date.now(),
    setTimeout(fn, ms) {
      const id = next++;
      waiting.set(id, { fn, due: Date.now() + ms });
      if (broken) setTimeout(() => run(id), ms);
      else worker.postMessage([id, ms]);
      return id;
    },
    clearTimeout(h) {
      if (typeof h !== 'number' || !waiting.delete(h) || broken) return;
      worker.postMessage([h, null]);
    },
  };
}

/** Keep the screen on until released: a phone that sleeps drops its connection, or its whole table. */
export function keepScreenOn(): () => void {
  let held: WakeLockSentinel | null = null, over = false;
  const ask = async () => {
    if (over || document.visibilityState !== 'visible' || (held && !held.released)) return;
    try {
      held = await navigator.wakeLock.request('screen');
      if (over) void held.release();
    } catch {
      /* not supported, or the battery is low: the player keeps an eye on it */
    }
  };
  if (typeof navigator !== 'undefined' && 'wakeLock' in navigator) {
    void ask();
    // the lock goes when the page is hidden
    document.addEventListener('visibilitychange', ask);
  }
  return () => {
    over = true;
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', ask);
    void held?.release().catch(() => {});
  };
}

const lockName = (name: string) => `mahjong:${name}`;

/** Whether a tab, this one or another, has it at the moment. */
export async function isClaimed(name: string): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.locks) return false;
  const { held = [] } = await navigator.locks.query().catch((): LockManagerSnapshot => ({}));
  return held.some((l) => l.name === lockName(name));
}

/**
 * Something only one tab may have, such as a seat or a hosted table. Gives a way to let go of it,
 * or null while another tab holds it. A page that is reloading may take a moment to let go.
 */
export async function claim(name: string, tries = 4): Promise<(() => void) | null> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!locks) return () => {};
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((r) => setTimeout(r, 250));
    const got = await new Promise<(() => void) | null>((resolve) => {
      void locks
        .request(lockName(name), { ifAvailable: true }, (lock) => (lock ? new Promise<void>((done) => resolve(done)) : resolve(null)))
        .catch(() => resolve(() => {}));
    });
    if (got) return got;
  }
  return null;
}
