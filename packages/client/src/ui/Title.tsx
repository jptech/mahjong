/** Main menu for the static and server editions. */
import { t, tr } from '../i18n/index.ts';
import { useMemo } from 'preact/hooks';
import { serverEnabled } from '../net/nearby.ts';
import { getVariant, VARIANT_LIST } from '@mahjong/engine';
import { KEYART } from './art.ts';
import { LanguageSwitch } from './LanguageSwitch.tsx';
import { go, returnTo, rulesPage, session, settingsOpen } from '../state/app.ts';
import { loadSave, LocalMatch } from '../net/local.ts';
import { GameSession } from '../state/session.ts';
import { settings } from '../state/settings.ts';
import { sound } from '../audio/sfx.ts';
import { persona } from '@mahjong/ai';
import { standing, winnings } from '../state/winnings.ts';

const icons = {
  resume: 'M7 4l13 8-13 8z',
  house: 'M3 8q5-1 9-6 4 5 9 6M2 11q5-1 10-5 5 4 10 5H2M6 11v9m12-9v9M3 20h18m-11 0v-5h4v5',
  friends: 'M16 20v-1a6 6 0 0 0-12 0v1M14 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4a3.5 3.5 0 0 1 0 7m1 3q4 1 4 6',
  learn: 'M2 9l10-5 10 5-10 5zM6 12v5q6 5 12 0v-5m4-3v7',
  rules: 'M12 7v13Q8 17 2 18V5q6-1 10 2 4-3 10-2v13q-6-1-10 2',
  settings: 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0m6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
};

function MenuIcon({ name }: { name: keyof typeof icons }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round">
      <path d={icons[name]} />
    </svg>
  );
}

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
      <LanguageSwitch />
      <header class="title-lockup">
        <div class="title-ornament" aria-hidden="true">
          <span class="seal" lang="zh-Hant">麻將</span>
        </div>
        <h1>{t('Mahjong')}</h1>
        <div class="title-variants">
          <span>{t('Riichi##style')}</span><span>{t('Hong Kong')}</span><span>{t('Taiwanese')}</span><span>{t('{count} more styles', { count: VARIANT_LIST.length - 3 })}</span>
        </div>
      </header>
      <nav class="title-menu" aria-label={t('Main menu')}>
        {save ? (
          <button class="btn primary" onClick={resume}>
            <MenuIcon name="resume" /> <span>{t('Continue game')} <small>{tr(getVariant(save.config.variant).name)}</small></span>
          </button>
        ) : null}
        <button
          class={`btn${save ? '' : ' primary'}`}
          onClick={() => {
            sound.unlock();
            go('setup');
          }}
        >
          <MenuIcon name="house" /> <span>{t('Play against the house')} {winnings.value ? <small>{standing(winnings.value)}</small> : null}</span>
        </button>
        <button
          class="btn"
          onClick={() => {
            sound.unlock();
            go('online');
          }}
        >
          <MenuIcon name="friends" /> {serverEnabled ? t('Play with friends') : t('Play nearby')}
        </button>
        <button
          class="btn"
          onClick={() => {
            sound.unlock();
            go('learn');
          }}
        >
          <MenuIcon name="learn" /> {t('Learn to play')}
        </button>
        <button
          class="btn utility"
          onClick={() => {
            returnTo.value = 'title';
            rulesPage.value = 'basics';
            go('rules');
          }}
        >
          <MenuIcon name="rules" /> {t('Rule book')}
        </button>
        <button class="btn utility" onClick={() => (settingsOpen.value = true)}>
          <MenuIcon name="settings" /> {t('Settings')}
        </button>
      </nav>
    </div>
  );
}
