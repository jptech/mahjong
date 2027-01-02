/**
 * Lessons in the language in use: the one scripted hand, with the words of the translation laid
 * over it. Moves, walls and which answers are right always come from the original.
 */
import { pack, perLanguage } from '../i18n/index.ts';
import type { BeatText } from '../i18n/types.ts';
import type { Beat, Expect, Lesson } from './types.ts';

function expectIn(e: Expect, text: BeatText): Expect {
  if (e.do === 'decide') {
    return { ...e, choices: e.choices.map((c, i) => ({ ...c, say: text.choices?.[i] ?? c.say })), other: text.other ?? e.other };
  }
  if (e.do === 'ask') {
    return { ...e, answers: e.answers.map((a, i) => ({ ...a, label: text.answers?.[i]?.label ?? a.label, say: text.answers?.[i]?.say ?? a.say })) };
  }
  return e;
}

const beatIn = (b: Beat, text: BeatText | undefined): Beat =>
  text ? { ...b, say: text.say, ...(b.wait ? { wait: text.wait ?? b.wait } : {}), expect: expectIn(b.expect, text) } : b;

export const localLesson = perLanguage((lesson: Lesson): Lesson => {
  const text = pack()?.lessons[lesson.id];
  if (!text) return lesson;
  const { title, blurb, done } = text;
  return { ...lesson, title, blurb, done, beats: lesson.beats.map((b, i) => beatIn(b, text.beats[i])) };
});
