/**
 * The coach's card: in a lesson, the current step (with Next, nudges and the finish); in an
 * ordinary game with the coach on, a suggestion for each decision.
 */
import { useEffect, useState } from 'preact/hooks';
import type { GameSession } from '../../state/session.ts';
import { updateSettings } from '../../state/settings.ts';
import { leaveLesson, startLesson } from '../../tutorial/play.ts';
import { nextLesson, TRACKS } from '../../tutorial/lessons.ts';
import type { TutorialMatch } from '../../tutorial/runner.ts';
import { RichText } from '../Tile.tsx';

export function Coach({ s }: { s: GameSession }) {
  const t = s.tutorial;
  if (t) return <LessonCoach s={s} t={t} />;
  return <PracticeCoach s={s} />;
}

/** Point at a part of the screen (styled through body[data-coach-point]). */
function usePoint(point: string | null) {
  useEffect(() => {
    if (point) document.body.dataset['coachPoint'] = point;
    else delete document.body.dataset['coachPoint'];
    return () => {
      delete document.body.dataset['coachPoint'];
    };
  }, [point]);
}

function LessonCoach({ s, t }: { s: GameSession; t: TutorialMatch }) {
  const [min, setMin] = useState(false);
  const L = t.lesson;
  const beat = t.beat;
  const active = t.active.value;
  const complete = t.complete.value;
  const step = t.step.value;
  const isNext = !!beat && active && beat.expect.do === 'next';
  usePoint(complete ? null : t.guide.value.point);

  useEffect(() => {
    if (!isNext) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Enter' || e.key === 'ArrowRight') {
        e.preventDefault();
        t.next();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isNext, t]);

  // the result sheet carries the finish when there is one
  if (complete && s.showResult.value) return null;
  const track = TRACKS.find((x) => x.id === L.track);
  const progress = complete ? 1 : Math.min(1, step / L.beats.length);

  if (min && !complete) {
    return (
      <button class="coach-pill plaque" onClick={() => setMin(false)} aria-label="Show the lesson">
        <span class="seal small" aria-hidden="true">
          學
        </span>
        Lesson
      </button>
    );
  }
  return (
    <section class={`coach plaque${complete ? ' done' : ''}`} aria-label="Lesson" aria-live="polite">
      <div class="coach-rail" aria-hidden="true">
        <span style={{ width: `${progress * 100}%` }} />
      </div>
      <header class="coach-head">
        <span class="coach-kicker">{track?.name}</span>
        <button class="coach-min" onClick={() => setMin(true)} aria-label="Hide the lesson" title="Hide">
          –
        </button>
      </header>
      <h2 class="coach-title">{L.title}</h2>
      {complete ? (
        <LessonDone t={t} />
      ) : beat && active ? (
        <>
          <p key={step} class="coach-say">
            <RichText text={beat.say} size={22} />
          </p>
          {t.nudge.value ? <p class="coach-nudge">{t.nudge.value}</p> : null}
          {isNext ? (
            <div class="coach-foot">
              <span class="coach-count num">
                {step + 1} of {L.beats.length}
              </span>
              <button class="btn small primary" onClick={() => t.next()} autoFocus>
                Next <kbd>Enter</kbd>
              </button>
            </div>
          ) : (
            <div class="coach-foot">
              <span class="coach-count num">
                {step + 1} of {L.beats.length}
              </span>
            </div>
          )}
        </>
      ) : (
        <p class="coach-wait">{t.waiting.value || '…'}</p>
      )}
    </section>
  );
}

/** Finish buttons, shared by the coach card and the result sheet. */
export function LessonDone({ t }: { t: TutorialMatch }) {
  const next = nextLesson(t.lesson.id);
  return (
    <div class="lesson-done">
      <p class="coach-say">
        <RichText text={t.lesson.done} size={24} />
      </p>
      <div class="coach-foot">
        <button class="btn small quiet" onClick={() => leaveLesson()}>
          All lessons
        </button>
        <button class="btn small quiet" onClick={() => startLesson(t.lesson)}>
          Again
        </button>
        {next ? (
          <button class="btn small primary" onClick={() => startLesson(next)} autoFocus>
            Next: {next.title}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function PracticeCoach({ s }: { s: GameSession }) {
  const [min, setMin] = useState(false);
  const a = s.advice.value;
  if (!a) return null;
  if (min) {
    return (
      <button class="coach-pill plaque" onClick={() => setMin(false)} aria-label="Show the coach">
        <span class="seal small" aria-hidden="true">
          學
        </span>
        Coach
      </button>
    );
  }
  return (
    <section class="coach plaque practice" aria-label="Coach" aria-live="polite">
      <header class="coach-head">
        <span class="coach-kicker">Coach</span>
        <button class="coach-min" onClick={() => setMin(true)} aria-label="Hide the coach" title="Hide">
          –
        </button>
      </header>
      <p class="coach-say">
        <RichText text={a.say} size={24} />
      </p>
      <div class="coach-foot">
        <button class="btn small quiet" onClick={() => updateSettings({ coach: false })}>
          Turn the coach off
        </button>
      </div>
    </section>
  );
}
