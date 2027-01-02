import { useLayoutEffect } from 'preact/hooks';
import { atlas, go, returnTo, rulesPage } from '../state/app.ts';
import { updateSettings } from '../state/settings.ts';
import { LESSONS, TRACKS } from '../tutorial/lessons.ts';
import { lessonsDone, startLesson } from '../tutorial/play.ts';
import type { Lesson } from '../tutorial/types.ts';
import { drills } from '../state/drills.ts';
import { DRILLS, type DrillId } from '../tutorial/drills.ts';
import { KEYART, portrait } from './art.ts';
import { openDrill } from './Drills.tsx';
import { parseNotation } from './Tile.tsx';

// Use the same faces players will see in each hand, without tile-name popovers on buttons.
const examples: Record<string, string> = {
  'basics-1': '1m1s1p',
  'basics-2': '345p',
  'basics-3': '7777z',
  'play-1': '456p',
  'play-2': '34s',
  'play-3': '666z',
  'play-4': '5s',
  'play-5': '2p4s7z',
  'riichi-3': '9s',
  'sanma-1': '4z',
  'kawuxing-1': '7s',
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
  'hangzhou-1': '5z',
  'wuhan-1': '7z',
};

function LessonButton({ lesson, number, next }: { lesson: Lesson; number: number; next: boolean }) {
  const done = lessonsDone.value.has(lesson.id);
  const status = done ? 'Completed' : next ? (lesson === LESSONS[0] ? 'Start here' : 'Up next') : '';
  const course = lesson.track === 'basics' || lesson.track === 'strategy';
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
          <small>{course ? `Lesson ${number}` : track.name}{status && ` · ${status}`}</small>
          <b>{lesson.title}</b>
          {course && <span>{lesson.blurb}</span>}
        </span>
        <span class="lesson-go" aria-hidden="true">
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d={done ? 'M4 10l4 4 8-9' : 'M8 5l5 5-5 5'} />
          </svg>
        </span>
        <span class="sr-only">{done ? 'Replay lesson' : 'Play lesson'}{!course && `. ${lesson.blurb}`}</span>
      </button>
    </li>
  );
}

const COURSES = [
  { title: 'The basics', class: 'foundations', blurb: 'Play a short hand with a coach to guide each turn.', has: (l: Lesson) => l.track === 'basics' },
  { title: 'Play well', class: 'foundations strategy', blurb: 'You make the decisions, and the coach explains what each one leads to.', has: (l: Lesson) => l.track === 'strategy' },
  { title: 'Regional rules', class: 'variants', blurb: 'Pick a ruleset to learn what makes it different.', has: (l: Lesson) => l.track !== 'basics' && l.track !== 'strategy' },
];

const DRILL_TILES: Record<DrillId, string> = { waits: '45p', discard: '3z' };
const DRILL_BLURBS: Record<DrillId, string> = { waits: 'Spot every tile that finishes a hand.', discard: 'Find the tile a hand can best spare.' };

function DrillButton({ id, name }: { id: DrillId; name: string }) {
  const best = Math.max(...drills.value[id].best);
  return (
    <li>
      <button class="lesson-row" onClick={() => openDrill(id)}>
        <span class="lesson-tiles" aria-hidden="true">
          {parseNotation(DRILL_TILES[id]).map(({ kind }, i) => (
            <img key={i} src={atlas.value?.faceUrl(kind, false)} alt="" draggable={false} />
          ))}
        </span>
        <span class="lesson-text">
          <small>Drill{best ? ` · Best streak ${best}` : ''}</small>
          <b>{name}</b>
          <span>{DRILL_BLURBS[id]}</span>
        </span>
        <span class="lesson-go" aria-hidden="true">
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M8 5l5 5-5 5" />
          </svg>
        </span>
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
            {COURSES.flatMap((c, i) => [
              // practice comes between the courses and the regional rules
              i === 2 ? (
                <section key="practice" class="foundations practice-set" aria-label="Practice">
                  <h3>Practice</h3>
                  <p>Short exercises, as many as you like, or a full game with advice on each move.</p>
                  <ol class="lessons">
                    {DRILLS.map((d) => (
                      <DrillButton key={d.id} id={d.id} name={d.name} />
                    ))}
                    <li>
                      <button
                        class="lesson-row"
                        onClick={() => {
                          updateSettings({ coach: true });
                          go('setup');
                        }}
                      >
                        <span class="lesson-tiles" aria-hidden="true">
                          <img class="face" src={portrait('owl')} alt="" draggable={false} />
                        </span>
                        <span class="lesson-text">
                          <small>Full game</small>
                          <b>Coached game</b>
                          <span>Play the house with a coach beside you.</span>
                        </span>
                        <span class="lesson-go" aria-hidden="true">
                          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M8 5l5 5-5 5" />
                          </svg>
                        </span>
                      </button>
                    </li>
                  </ol>
                </section>
              ) : null,
              <section key={c.title} class={c.class} aria-label={c.title}>
                <h3>{c.title}</h3>
                <p>{c.blurb}</p>
                <ol class="lessons">
                  {LESSONS.filter(c.has).map((lesson, index) => (
                    <LessonButton key={lesson.id} lesson={lesson} number={index + 1} next={lesson === next} />
                  ))}
                </ol>
              </section>,
            ])}
          </div>
        </div>
      </div>
    </div>
  );
}
