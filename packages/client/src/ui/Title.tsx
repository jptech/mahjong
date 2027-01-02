/** Main menu for the static and server editions. What gets you to a table with friends opens beside it. */
import type { ComponentChildren } from 'preact';
import { useMemo } from 'preact/hooks';
import { getVariant, VARIANT_LIST } from '@mahjong/engine';
import { listed, t, tr } from '../i18n/index.ts';
import { loadSave } from '../net/local.ts';
import { go, returnTo, rulesPage, settingsOpen } from '../state/app.ts';
import { tableFacts } from '../state/match.ts';
import { resumeSolo, soloConfig } from '../state/solo.ts';
import { aim as aimed, stopLooking, trouble } from '../state/tables.ts';
import { standing, winnings } from '../state/winnings.ts';
import { sound } from '../audio/sfx.ts';
import { KEYART } from './art.ts';
import { LanguageSwitch } from './LanguageSwitch.tsx';

const icons = {
  resume: 'M7 4l13 8-13 8z',
  house: 'M3 8q5-1 9-6 4 5 9 6M2 11q5-1 10-5 5 4 10 5H2M6 11v9m12-9v9M3 20h18m-11 0v-5h4v5',
  friends: 'M16 20v-1a6 6 0 0 0-12 0v1M14 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4a3.5 3.5 0 0 1 0 7m1 3q4 1 4 6',
  join: 'M14 4h5v16h-5M4 12h10M10 8l4 4-4 4',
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

export function Title({ panel, aim }: { panel?: ComponentChildren; /** Which of the two ways to friends the panel is about. */ aim?: 'host' | 'join' | null }) {
  const save = useMemo(() => loadSave(), []);
  const { variant, opts } = soloConfig.value;
  const length = tableFacts(variant, opts).find((f) => f.id === 'length')?.value ?? '';
  const friends = (to: 'host' | 'join') => {
    sound.unlock();
    trouble.value = null;
    aimed.value = to;
    go('online');
  };
  /** Somewhere else than to friends, which ends the search for them. */
  const off = (then: () => void) => () => {
    sound.unlock();
    if (panel) stopLooking();
    then();
  };
  return (
    <div class={`title-screen${panel ? ' with-panel' : ''}`}>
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
      <div class="title-body">
        <nav class="title-menu" aria-label={t('Main menu')}>
          {save ? (
            <button class="btn primary" onClick={off(resumeSolo)}>
              <MenuIcon name="resume" /> <span>{t('Continue game')} <small>{tr(getVariant(save.config.variant).name)}</small></span>
            </button>
          ) : null}
          <button class={`btn${save || panel ? '' : ' primary'}`} onClick={off(() => go('setup'))}>
            <MenuIcon name="house" /> <span>{t('Play against the house')} <small>{winnings.value ? standing(winnings.value) : listed([tr(getVariant(variant).name), length])}</small></span>
          </button>
          <button class="btn" aria-current={aim === 'host' ? 'true' : undefined} onClick={() => friends('host')}>
            <MenuIcon name="friends" /> {t('Host a table for friends')}
          </button>
          <button class="btn" aria-current={aim === 'join' ? 'true' : undefined} onClick={() => friends('join')}>
            <MenuIcon name="join" /> {t('Join a table')}
          </button>
          <button class="btn" onClick={off(() => go('learn'))}>
            <MenuIcon name="learn" /> {t('Learn to play')}
          </button>
          <button class="btn utility" onClick={off(() => {
            returnTo.value = 'title';
            rulesPage.value = 'basics';
            go('rules');
          })}>
            <MenuIcon name="rules" /> {t('Rule book')}
          </button>
          <button class="btn utility" onClick={() => (settingsOpen.value = true)}>
            <MenuIcon name="settings" /> {t('Settings')}
          </button>
        </nav>
        {panel}
      </div>
    </div>
  );
}
