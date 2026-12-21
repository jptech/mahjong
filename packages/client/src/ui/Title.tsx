import { useMemo } from 'preact/hooks';
import { getVariant } from '@mahjong/engine';
import { KEYART } from './art.ts';
import { go, returnTo, rulesPage, session, settingsOpen } from '../state/app.ts';
import { loadSave, LocalMatch } from '../net/local.ts';
import { GameSession } from '../state/session.ts';
import { settings } from '../state/settings.ts';
import { sound } from '../audio/sfx.ts';
import { persona } from '@mahjong/ai';

export function Title() {
  const save = useMemo(() => loadSave(), []);
  const resume = () => {
    sound.unlock();
    const m = LocalMatch.resume(settings.value.speed);
    if (!m) return;
    session.value = new GameSession(
      m,
      m.seats.map((s, i) => ({
        name: i === 0 ? 'You' : persona(s.persona ?? 'owl').name,
        avatar: s.avatar,
        kind: s.kind,
        persona: s.persona,
        connected: true,
        you: i === 0,
      })),
    );
    go('game');
  };
  return (
    <div class="title-screen">
      <div class="backdrop" style={{ backgroundImage: `url(${KEYART})` }} />
      <header class="title-lockup">
        <span class="seal" aria-hidden="true" lang="zh-Hant">
          麻將
        </span>
        <h1>Mahjong</h1>
      </header>
      <nav class="title-menu" aria-label="Main menu">
        {save ? (
          <button class="btn primary" onClick={resume}>
            Continue game <small>{getVariant(save.config.variant).name}</small>
          </button>
        ) : null}
        <button
          class={`btn${save ? '' : ' primary'}`}
          onClick={() => {
            sound.unlock();
            go('setup');
          }}
        >
          Play against the house
        </button>
        <button
          class="btn"
          onClick={() => {
            sound.unlock();
            go('online');
          }}
        >
          Play online with friends
        </button>
        <button
          class="btn"
          onClick={() => {
            sound.unlock();
            go('learn');
          }}
        >
          Learn to play
        </button>
        <button
          class="btn quiet"
          onClick={() => {
            returnTo.value = 'title';
            rulesPage.value = 'basics';
            go('rules');
          }}
        >
          Rule book
        </button>
        <button class="btn quiet" onClick={() => (settingsOpen.value = true)}>
          Settings
        </button>
      </nav>
      <footer class="title-foot">
        <span>Riichi, Hong Kong Old Style, Sichuan and Shanghai rules</span>
        <span>Fonts: Kaisei Decol and Alegreya Sans (SIL OFL)</span>
      </footer>
    </div>
  );
}
