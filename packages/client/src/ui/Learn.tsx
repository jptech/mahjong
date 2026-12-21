/** The lesson list: the basics first, then a short course for each ruleset, and coached practice. */
import { go, returnTo, rulesPage } from '../state/app.ts';
import { updateSettings } from '../state/settings.ts';
import { LESSONS, TRACKS } from '../tutorial/lessons.ts';
import { lessonsDone, startLesson } from '../tutorial/play.ts';
import { BACKDROP } from './art.ts';

export function Learn() {
  const done = lessonsDone.value;
  const firstOpen = LESSONS.find((l) => !done.has(l.id));
  return (
    <div class="sheet-screen">
      <div class="backdrop" style={{ backgroundImage: `url(${BACKDROP})` }} />
      <div class="sheet plaque learn" role="dialog" aria-labelledby="learn-title">
        <div class="sheet-head">
          <h2 id="learn-title">Learn to play</h2>
          <span class="spacer" />
          <button class="btn quiet small" onClick={() => go('title')}>
            Back
          </button>
        </div>
        <div class="sheet-body">
          <p class="learn-intro">
            Each lesson is one short hand at a real table, with a coach beside you. Start with the basics, then learn the rules you want to play.
          </p>
          <div class="tracks">
            {TRACKS.map((t) => {
              const lessons = LESSONS.filter((l) => l.track === t.id);
              const finished = lessons.filter((l) => done.has(l.id)).length;
              return (
                <section key={t.id} class={`track${t.id === 'basics' ? ' first' : ''}`} aria-labelledby={`track-${t.id}`}>
                  <header>
                    <h3 id={`track-${t.id}`}>{t.name}</h3>
                    <span class="track-count num">
                      {finished} of {lessons.length} done
                    </span>
                  </header>
                  <p class="muted">{t.blurb}</p>
                  <ol class="lessons">
                    {lessons.map((l, i) => (
                      <li key={l.id}>
                        <button class={`lesson-row${l === firstOpen ? ' next' : ''}`} onClick={() => startLesson(l)}>
                          <span class="lesson-n num" aria-hidden="true">
                            {done.has(l.id) ? '✓' : i + 1}
                          </span>
                          <span class="lesson-text">
                            <b>{l.title}</b>
                            <small>{l.blurb}</small>
                          </span>
                          <span class="lesson-go">{done.has(l.id) ? 'Again' : l === firstOpen ? 'Start' : 'Play'}</span>
                        </button>
                      </li>
                    ))}
                  </ol>
                </section>
              );
            })}
          </div>
        </div>
        <div class="sheet-foot learn-foot">
          <p>
            <b>Practice with a coach.</b> Play a full game against the house while the coach suggests a move at every decision and explains why.
          </p>
          <button
            class="btn quiet"
            onClick={() => {
              returnTo.value = 'learn';
              rulesPage.value = 'basics';
              go('rules');
            }}
          >
            Rule book
          </button>
          <button
            class="btn primary"
            onClick={() => {
              updateSettings({ coach: true });
              go('setup');
            }}
          >
            Coached game
          </button>
        </div>
      </div>
    </div>
  );
}
