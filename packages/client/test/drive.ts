/**
 * Plays a lesson headlessly: a virtual clock, instant pacing, and the solver doing what each beat
 * asks. Returns a readable log. Run directly to watch one lesson:
 *   bun packages/client/test/drive.ts basics-1
 */
import { INSTANT_PACING, type Scheduler } from '@mahjong/host';
import type { GameUpdate } from '@mahjong/protocol';
import { getVariant, tileToString, type GameEvent, type TileId, type WinRecord } from '@mahjong/engine';
import { TutorialMatch } from '../src/tutorial/runner.ts';
import { solve } from '../src/tutorial/solve.ts';
import type { Lesson } from '../src/tutorial/types.ts';

export class FakeClock implements Scheduler {
  t = 0;
  private q: { at: number; fn: () => void; id: number }[] = [];
  private id = 0;
  now() {
    return this.t;
  }
  setTimeout(fn: () => void, ms: number) {
    const id = ++this.id;
    this.q.push({ at: this.t + ms, fn, id });
    return id;
  }
  clearTimeout(h: unknown) {
    this.q = this.q.filter((x) => x.id !== h);
  }
  /** Run the next timer; false if none are waiting. */
  step(): boolean {
    if (!this.q.length) return false;
    this.q.sort((a, b) => a.at - b.at || a.id - b.id);
    const next = this.q.shift()!;
    this.t = Math.max(this.t, next.at);
    next.fn();
    return true;
  }
}

const NAMES = ['You', 'Right', 'Across', 'Left'];

function describe(e: GameEvent, redFives: boolean): string | null {
  const note = (t: TileId) => t < 0 ? '??' : tileToString(t, redFives);
  switch (e.type) {
    case 'draw':
      return `${NAMES[e.seat]} draws ${note(e.tile)}${e.tail ? ' (tail)' : ''}`;
    case 'discard':
      return `${NAMES[e.seat]} discards ${note(e.tile)}${e.riichi ? ' RIICHI' : ''}`;
    case 'call':
      return `${NAMES[e.seat]} calls ${e.meld.type} ${e.meld.tiles.map(note).join('')}`;
    case 'kan':
      return `${NAMES[e.seat]} kong ${e.meld.type} ${e.meld.tiles.map(note).join('')}`;
    case 'kita':
    case 'flower':
      return `${NAMES[e.seat]} ${e.seat === 0 ? 'set' : 'sets'} aside ${note(e.tile)}`;
    case 'redeem':
      return `${NAMES[e.seat]} trade ${note(e.tile)} for a joker`;
    case 'exchangeDone':
      return `exchange direction ${e.direction}; you get ${e.received[0]!.map(note).join('')}`;
    case 'dingque':
      return `missing suits ${e.suits.join(',')}`;
    case 'win':
      return `WIN by ${NAMES[e.win.seat]} ${e.win.tsumo ? 'tsumo' : 'ron'}: ${e.win.evaluation.title ?? ''} ${e.win.evaluation.items.map((i) => `${i.name}:${i.value}`).join(', ')}`;
    case 'handEnd':
      return `hand ends: ${e.result.kind}`;
    default:
      return null;
  }
}

export interface Run {
  complete: boolean;
  win: WinRecord | null;
  strays: number;
  /** Times the player could have won and the lesson did not offer it. */
  hiddenWins: number;
  log: string[];
  beatsSeen: number;
  error?: string;
}

const flush = () => new Promise<void>((r) => setImmediate(r));

export async function playLesson(lesson: Lesson, maxSteps = 4000): Promise<Run> {
  const clock = new FakeClock();
  const m = new TutorialMatch({ lesson, scheduler: clock, pacing: INSTANT_PACING });
  let last: GameUpdate | null = null;
  const log: string[] = [];
  let beatsSeen = 0;
  let shown = -1;
  m.subscribe((u) => {
    const redFives = getVariant(u.view.variant).coreRules(u.view.config.opts).redFives;
    for (const e of u.events) {
      const d = describe(e, redFives);
      if (d) log.push(`  ${d}`);
    }
    last = u;
  });
  m.start();
  let error: string | undefined;
  for (let i = 0; i < maxSteps && !m.complete.value; i++) {
    await flush();
    const b = m.beat;
    if (b && m.active.value && shown !== m.step.value) {
      shown = m.step.value;
      beatsSeen++;
      log.push(`#${m.step.value} [${b.expect.do}${'tile' in b.expect && b.expect.tile ? ' ' + b.expect.tile : ''}] ${b.say.slice(0, 90)}`);
    }
    if (b && m.active.value && b.expect.do === 'next') {
      m.next();
      continue;
    }
    const u = last as GameUpdate | null;
    if (u?.decisionId && u.view.options) {
      const a = b && m.active.value ? solve(b.expect, u.view, m.guide.value.exchange) : null;
      const buttons = m.guide.value.actions;
      if (a && buttons && !buttons.includes(a.type)) {
        error = `the guide hides the ${a.type} button at beat ${m.step.value}`;
        break;
      }
      if (!a) {
        if (!b) {
          // all beats done: finish the hand like a sensible player
          const free = solve({ do: 'free' }, u.view, null);
          if (free) {
            last = null;
            m.submit(u.decisionId, free);
            continue;
          }
        }
        error = `stuck at beat ${m.step.value} (${b?.expect.do ?? 'none'}, active ${m.active.value}) with ${u.view.options.kind} options`;
        break;
      }
      last = null;
      m.submit(u.decisionId, a);
      continue;
    }
    if (!clock.step()) {
      await flush();
      if (!clock.step() && !(last as GameUpdate | null)?.decisionId && !(m.beat && m.active.value && m.beat.expect.do === 'next')) {
        error = `nothing left to run at beat ${m.step.value}`;
        break;
      }
    }
  }
  await flush();
  m.close();
  return { complete: m.complete.value, win: m.win, strays: m.strays, hiddenWins: m.hiddenWins, log, beatsSeen, ...(error ? { error } : {}) };
}

if (import.meta.main) {
  const { LESSONS } = await import('../src/tutorial/lessons.ts');
  const id = process.argv[2];
  for (const lesson of LESSONS.filter((l) => !id || l.id === id)) {
    const r = await playLesson(lesson);
    console.log(`\n=== ${lesson.id}: ${r.complete ? 'complete' : 'INCOMPLETE'}  strays ${r.strays}  hidden wins ${r.hiddenWins}  beats ${r.beatsSeen}/${lesson.beats.length}${r.error ? '  ' + r.error : ''}`);
    if (id || !r.complete || r.strays || r.hiddenWins) console.log(r.log.join('\n'));
  }
}
