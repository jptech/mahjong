import { useLayoutEffect } from 'preact/hooks';
import { atlas, go, returnTo, rulesPage } from '../state/app.ts';
import { updateSettings } from '../state/settings.ts';
import { LESSONS, TRACKS } from '../tutorial/lessons.ts';
import { lessonsDone, startLesson } from '../tutorial/play.ts';
import type { Lesson } from '../tutorial/types.ts';
import { KEYART, portrait } from './art.ts';
import { parseNotation } from './Tile.tsx';

// Use the same faces players will see in each hand, without tile-name popovers on buttons.
const examples: Record<string, string> = {
  'basics-1': '1m1s1p',
  'basics-2': '345p',
  'basics-3': '7777z',
  'sanma-1': '4z',
  'american-1': '1f',
  'american-2': '1j',
  'mcr-1': '1s',
  'mcr-2': '6z',
  'riichi-1': '0m',
  'riichi-2': '1z',
  'hk-1': '1f',
  'hk-2': '3s',
  'sichuan-1': '8s',
  'shanghai-1': '3f',
  'taiwan-1': '1y',
  'guangdong-1': '7p',
  'zungjung-1': '3p',
  'classical-1': '5z',
};

function LessonButton({ lesson, number, next }: { lesson: Lesson; number: number; next: boolean }) {
  const done = lessonsDone.value.has(lesson.id);
  const status = done ? 'Completed' : next ? (lesson === LESSONS[0] ? 'Start here' : 'Up next') : '';
  const basics = lesson.track === 'basics';
  const track = TRACKS.find((t) => t.id === lesson.track)!;
  const tiles = parseNotation(examples[lesson.id] ?? '1s');
  return (
    <li>
      <button class={`lesson-row${next ? ' next' : ''}${done ? ' complete' : ''}`} onClick={() => startLesson(lesson)}>
        <span class="lesson-tiles" aria-hidden="true">
          {tiles.map(({ kind, red }, i) => (
            <img key={i} src={atlas.value?.faceUrl(kind, red)} alt="" draggable={false} />
          ))}
        </span>
        <span class="lesson-text">
          <small>{basics ? `Lesson ${number}` : track.name}{status && ` · ${status}`}</small>
          <b>{lesson.title}</b>
          {basics && <span>{lesson.blurb}</span>}
        </span>
        <span class="lesson-go" aria-hidden="true">
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d={done ? 'M4 10l4 4 8-9' : 'M8 5l5 5-5 5'} />
          </svg>
        </span>
        <span class="sr-only">{done ? 'Replay lesson' : 'Play lesson'}{!basics && `. ${lesson.blurb}`}</span>
      </button>
    </li>
  );
}

export function Learn() {
  const done = lessonsDone.value;
  const completed = LESSONS.filter((l) => done.has(l.id)).length;
  const next = LESSONS.find((l) => !done.has(l.id));
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') go('title');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div class="sheet-screen learn-screen">
      <div class="backdrop" style={{ backgroundImage: `url(${KEYART})` }} />
      <div class="sheet plaque learn" role="dialog" aria-labelledby="learn-title">
        <header class="learn-head">
          <button class="icon-btn" aria-label="Back" title="Back to main menu" onClick={() => go('title')}>
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M9 4l-6 6 6 6M3 10h14" />
            </svg>
          </button>
          <h2 id="learn-title">Learn to play</h2>
          <div class="learn-progress num">
            {completed} of {LESSONS.length} lessons complete
            <span aria-hidden="true">{LESSONS.map((l, i) => <i key={l.id} class={i < completed ? 'filled' : ''} />)}</span>
          </div>
          <button
            class="btn small"
            onClick={() => {
              returnTo.value = 'learn';
              rulesPage.value = 'basics';
              go('rules');
            }}
          >
            Rule book
          </button>
        </header>
        <div class="sheet-body">
          <div class="learn-courses">
            {['The basics', 'Regional rules'].map((title, i) => (
              <section key={title} class={i === 0 ? 'foundations' : 'variants'} aria-label={title}>
                <h3>{title}</h3>
                <p>{i === 0 ? 'Play a short hand with a coach to guide each turn.' : 'Pick a ruleset to learn what makes it different.'}</p>
                <ol class="lessons">
                  {LESSONS.filter((l) => (l.track === 'basics') === (i === 0)).map((lesson, index) => (
                    <LessonButton key={lesson.id} lesson={lesson} number={index + 1} next={lesson === next} />
                  ))}
                </ol>
              </section>
            ))}
          </div>
          <footer class="learn-practice">
            <img src={portrait('owl')} alt="" />
            <div>
              <h3>Practice with a coach</h3>
              <p>Play a full game against the house with advice on each move.</p>
            </div>
            <button
              class="btn primary"
              onClick={() => {
                updateSettings({ coach: true });
                go('setup');
              }}
            >
              Coached game
            </button>
          </footer>
        </div>
      </div>
    </div>
  );
}
