/** Starting lessons from the UI, and remembering which ones the player has finished. */
import { effect, signal } from '@preact/signals';
import { persona } from '@mahjong/ai';
import { go, session } from '../state/app.ts';
import { GameSession } from '../state/session.ts';
import { settings } from '../state/settings.ts';
import { KEYS } from '../state/storage.ts';
import { sound } from '../audio/sfx.ts';
import { TutorialMatch } from './runner.ts';
import type { Lesson } from './types.ts';

function load(): Set<string> {
  try {
    const raw = localStorage.getItem(KEYS.lessons);
    if (raw) return new Set(JSON.parse(raw) as string[]);
  } catch {
    /* ignore */
  }
  return new Set();
}

/** Lessons finished at least once. */
export const lessonsDone = signal<ReadonlySet<string>>(load());

function markDone(id: string): void {
  if (lessonsDone.value.has(id)) return;
  const next = new Set(lessonsDone.value);
  next.add(id);
  lessonsDone.value = next;
  try {
    localStorage.setItem(KEYS.lessons, JSON.stringify([...next]));
  } catch {
    /* storage unavailable */
  }
}

export function startLesson(lesson: Lesson): void {
  sound.unlock();
  const st = settings.value;
  session.value?.close();
  const m = new TutorialMatch({ lesson, speed: st.speed, me: { name: st.name || 'You', avatar: st.avatar } }).start();
  const stop = effect(() => {
    if (m.complete.value) {
      markDone(lesson.id);
      queueMicrotask(() => stop());
    }
  });
  session.value = new GameSession(
    m,
    m.seats.map((x, i) => ({
      name: i === 0 ? 'You' : persona(x.persona ?? 'owl').name,
      avatar: x.avatar,
      kind: x.kind,
      persona: x.persona,
      connected: true,
      you: i === 0,
    })),
  );
  go('game');
}

/** Leave the lesson for the lesson list. */
export function leaveLesson(): void {
  session.value?.close();
  session.value = null;
  go('learn');
}
