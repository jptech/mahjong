/**
 * The coach's card: in a lesson, the current step (with Next, nudges and the finish); in an
 * ordinary game with the coach on, a suggestion for each decision.
 */
import { t, tr } from '../../i18n/index.ts';
import { useEffect, useRef, useState } from 'preact/hooks';
import { screen, settingsOpen } from '../../state/app.ts';
import type { GameSession } from '../../state/session.ts';
import { updateSettings } from '../../state/settings.ts';
import { leaveLesson, startLesson } from '../../tutorial/play.ts';
import { localLesson } from '../../tutorial/local.ts';
import { nextLesson, TRACKS } from '../../tutorial/lessons.ts';
import { STRATEGY } from '../../tutorial/strategy.ts';
import type { TutorialMatch } from '../../tutorial/runner.ts';
import { openDrill } from '../Drills.tsx';
import { RichText } from '../Tile.tsx';

export function Coach({ s }: { s: GameSession }) {
  if (s.tutorial) return <LessonCoach m={s.tutorial} dealing={s.dealing.value} />;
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

function LessonCoach({ m, dealing }: { m: TutorialMatch; /** The tiles are still coming round. */ dealing: boolean }) {
  const [min, setMin] = useState(false);
  const L = localLesson(m.lesson);
  const active = m.active.value;
  const complete = m.complete.value;
  const step = m.step.value;
  const beat = m.beat && L.beats[step];
  const verdict = m.verdict.value;
  const isNext = m.reading;
  const asking = active && !isNext && beat?.expect.do === 'ask' ? beat.expect.answers : null;
  const deciding = active && !isNext && (beat?.expect.do === 'ask' || beat?.expect.do === 'decide');
  const reply = useRef<HTMLDivElement>(null);
  usePoint(complete || dealing ? null : m.guide.value.point);

  useEffect(() => {
    if (dealing || !isNext && !asking) return;
    const onKey = (e: KeyboardEvent) => {
      if (screen.value !== 'game' || settingsOpen.value || e.target instanceof HTMLButtonElement && e.key === 'Enter') return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
      if (isNext && (e.key === 'Enter' || e.key === 'ArrowRight')) {
        e.preventDefault();
        m.next();
      } else if (asking && /^[1-9]$/.test(e.key) && asking[Number(e.key) - 1]) {
        e.preventDefault();
        m.answer(Number(e.key) - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dealing, isNext, asking, m]);
  // on a short screen the reply can land below the fold of the card
  useEffect(() => {
    if (verdict) reply.current?.scrollIntoView({ block: 'nearest' });
  }, [verdict]);

  // the result sheet carries the finish when there is one
  if (complete || dealing) return null;
  const track = TRACKS.find((x) => x.id === L.track);
  const progress = Math.min(1, step / L.beats.length);

  if (min) {
    return (
      <button class="coach-pill plaque" onClick={() => setMin(false)} aria-label={t('Show the lesson')}>
        <span class="seal small" aria-hidden="true">
          學
        </span>
        {t('Lesson')}
      </button>
    );
  }
  return (
    <section class={`coach plaque${verdict ? ' replying' : ''}`} aria-label={t('Lesson')} aria-live="polite">
      <div class="coach-rail" aria-hidden="true">
        <span style={{ width: `${progress * 100}%` }} />
      </div>
      <header class="coach-head">
        <span class="coach-kicker">{track && tr(track.name)}</span>
        <button class="coach-min" onClick={() => setMin(true)} aria-label={t('Hide the lesson')} title={t('Hide')}>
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
            <div class="coach-answers" role="group" aria-label={t('Answers')}>
              {asking.map((a, i) => (
                <button key={`${step}-${i}`} class={m.tried.value.has(i) ? 'tried' : ''} aria-keyshortcuts={String(i + 1)} onClick={() => m.answer(i)}>
                  <RichText text={a.label} size={24} />
                </button>
              ))}
            </div>
          ) : null}
          {verdict ? (
            <div key={verdict.say} ref={reply} class={`coach-verdict ${verdict.ok ? 'right' : 'wrong'}`}>
              <b>{verdict.ok ? (beat.expect.do === 'ask' ? t('That’s right') : t('Good choice')) : beat.expect.do === 'ask' ? t('Not quite') : t('There’s a better move')}</b>
              <p>
                <RichText text={verdict.say} size={22} />
              </p>
            </div>
          ) : null}
          {m.nudge.value ? <p class="coach-nudge">{m.nudge.value}</p> : null}
          <div class="coach-foot">
            <span class="coach-count num">
              {t('{step} of {all}', { step: step + 1, all: L.beats.length })}
              {deciding && !verdict ? <em>{t('You decide')}</em> : null}
            </span>
            {deciding && verdict ? (
              <button class="btn small quiet coach-again" onClick={() => m.askAgain()}>
                {t('Try again')}
              </button>
            ) : null}
            {isNext ? (
              <button class="btn small primary" onClick={() => m.next()} autoFocus>
                {t('Next')} <kbd>Enter</kbd>
              </button>
            ) : null}
          </div>
        </>
      ) : (
        <p class="coach-wait">{m.waiting.value || '…'}</p>
      )}
    </section>
  );
}

/** Finish buttons on the result sheet. */
export function LessonDone({ m }: { m: TutorialMatch }) {
  const next = nextLesson(m.lesson.id);
  return (
    <div class="lesson-done">
      <p class="coach-say">
        <RichText text={localLesson(m.lesson).done} size={24} />
      </p>
      <div class="coach-foot">
        <button class="btn small quiet" onClick={() => leaveLesson()}>
          {t('All lessons')}
        </button>
        <button class="btn small quiet" onClick={() => startLesson(m.lesson)}>
          {t('Again')}
        </button>
        {m.lesson.id === STRATEGY.at(-1)!.id ? (
          <button
            class="btn small quiet"
            onClick={() => {
              leaveLesson();
              openDrill('waits');
            }}
          >
            {t('Drills')}
          </button>
        ) : null}
        {next ? (
          <button class="btn small primary" onClick={() => startLesson(next)}>
            {t('Next: {title}', { title: localLesson(next).title })}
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
      <button class="coach-pill plaque" onClick={() => setMin(false)} aria-label={t('Show the coach')}>
        <span class="seal small" aria-hidden="true">
          學
        </span>
        {t('Coach')}
      </button>
    );
  }
  return (
    <section class="coach plaque practice" aria-label={t('Coach')} aria-live="polite">
      <header class="coach-head">
        <span class="coach-kicker">{t('Coach')}</span>
        <button class="coach-off" aria-label={t('Turn the coach off')} onClick={() => updateSettings({ coach: false })}>{t('Turn off')}</button>
        <button class="coach-min" onClick={() => setMin(true)} aria-label={t('Hide the coach')} title={t('Hide')}>
          –
        </button>
      </header>
      <p class="coach-say">
        <RichText text={a.say} size={24} />
      </p>
    </section>
  );
}
