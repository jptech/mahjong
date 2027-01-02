/**
 * The coach's card: in a lesson, the current step (with Next, nudges and the finish); in an
 * ordinary game with the coach on, a suggestion for each decision.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { screen, settingsOpen } from '../../state/app.ts';
import type { GameSession } from '../../state/session.ts';
import { updateSettings } from '../../state/settings.ts';
import { leaveLesson, startLesson } from '../../tutorial/play.ts';
import { nextLesson, TRACKS } from '../../tutorial/lessons.ts';
import { STRATEGY } from '../../tutorial/strategy.ts';
import type { TutorialMatch } from '../../tutorial/runner.ts';
import { openDrill } from '../Drills.tsx';
import { RichText } from '../Tile.tsx';

export function Coach({ s }: { s: GameSession }) {
  const t = s.tutorial;
  if (t) return <LessonCoach t={t} />;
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

function LessonCoach({ t }: { t: TutorialMatch }) {
  const [min, setMin] = useState(false);
  const L = t.lesson;
  const beat = t.beat;
  const active = t.active.value;
  const complete = t.complete.value;
  const step = t.step.value;
  const verdict = t.verdict.value;
  const isNext = t.reading;
  const asking = active && !isNext && beat?.expect.do === 'ask' ? beat.expect.answers : null;
  const deciding = active && !isNext && (beat?.expect.do === 'ask' || beat?.expect.do === 'decide');
  const reply = useRef<HTMLDivElement>(null);
  usePoint(complete ? null : t.guide.value.point);

  useEffect(() => {
    if (!isNext && !asking) return;
    const onKey = (e: KeyboardEvent) => {
      if (screen.value !== 'game' || settingsOpen.value || e.target instanceof HTMLButtonElement && e.key === 'Enter') return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
      if (isNext && (e.key === 'Enter' || e.key === 'ArrowRight')) {
        e.preventDefault();
        t.next();
      } else if (asking && /^[1-9]$/.test(e.key) && asking[Number(e.key) - 1]) {
        e.preventDefault();
        t.answer(Number(e.key) - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isNext, asking, t]);
  // on a short screen the reply can land below the fold of the card
  useEffect(() => {
    if (verdict) reply.current?.scrollIntoView({ block: 'nearest' });
  }, [verdict]);

  // the result sheet carries the finish when there is one
  if (complete) return null;
  const track = TRACKS.find((x) => x.id === L.track);
  const progress = Math.min(1, step / L.beats.length);

  if (min) {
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
    <section class={`coach plaque${verdict ? ' replying' : ''}`} aria-label="Lesson" aria-live="polite">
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
      {beat && active ? (
        <>
          {/* once the answer is in, the reason for it is what there is to read */}
          {isNext && verdict ? null : (
            <p key={step} class="coach-say">
              <RichText text={beat.say} size={22} />
            </p>
          )}
          {asking ? (
            <div class="coach-answers" role="group" aria-label="Answers">
              {asking.map((a, i) => (
                <button key={`${step}-${i}`} class={t.tried.value.has(i) ? 'tried' : ''} aria-keyshortcuts={String(i + 1)} onClick={() => t.answer(i)}>
                  <RichText text={a.label} size={24} />
                </button>
              ))}
            </div>
          ) : null}
          {verdict ? (
            <div key={verdict.say} ref={reply} class={`coach-verdict ${verdict.ok ? 'right' : 'wrong'}`}>
              <b>{verdict.ok ? (beat.expect.do === 'ask' ? 'That’s right' : 'Good choice') : beat.expect.do === 'ask' ? 'Not quite' : 'There’s a better move'}</b>
              <p>
                <RichText text={verdict.say} size={22} />
              </p>
            </div>
          ) : null}
          {t.nudge.value ? <p class="coach-nudge">{t.nudge.value}</p> : null}
          <div class="coach-foot">
            <span class="coach-count num">
              {step + 1} of {L.beats.length}
              {deciding && !verdict ? <em>You decide</em> : null}
            </span>
            {deciding && verdict ? (
              <button class="btn small quiet coach-again" onClick={() => t.askAgain()}>
                Try again
              </button>
            ) : null}
            {isNext ? (
              <button class="btn small primary" onClick={() => t.next()} autoFocus>
                Next <kbd>Enter</kbd>
              </button>
            ) : null}
          </div>
        </>
      ) : (
        <p class="coach-wait">{t.waiting.value || '…'}</p>
      )}
    </section>
  );
}

/** Finish buttons on the result sheet. */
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
        {t.lesson.id === STRATEGY.at(-1)!.id ? (
          <button
            class="btn small quiet"
            onClick={() => {
              leaveLesson();
              openDrill('waits');
            }}
          >
            Drills
          </button>
        ) : null}
        {next ? (
          <button class="btn small primary" onClick={() => startLesson(next)}>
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
