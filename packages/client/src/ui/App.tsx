/** Mount the active screens and apply the same motion preference to the HUD and table. */
import { lang, LANGUAGES, t } from '../i18n/index.ts';
import { useEffect, useLayoutEffect } from 'preact/hooks';
import { settings } from '../state/settings.ts';
import { returnTo, screen, settingsOpen } from '../state/app.ts';
import { Title } from './Title.tsx';
import { Setup } from './Setup.tsx';
import { Game } from './game/Game.tsx';
import { Rules } from './Rules.tsx';
import { Settings } from './Settings.tsx';
import { Online } from './Online.tsx';
import { TileNameLayer } from './TileNames.tsx';
import { Learn } from './Learn.tsx';
import { Drills } from './Drills.tsx';

export function App() {
  const still = settings.value.reducedMotion;
  useLayoutEffect(() => {
    document.body.toggleAttribute('data-still', still);
  }, [still]);
  useEffect(() => {
    document.body.dataset['screen'] = screen.value;
  }, [screen.value]);
  useLayoutEffect(() => {
    document.documentElement.lang = LANGUAGES.find((l) => l.id === lang.value)!.tag;
    document.title = t('Mahjong');
    document.querySelector('meta[name="description"]')?.setAttribute('content', t('Learn and play fourteen styles of three- and four-player mahjong including Hong Kong, American, Riichi and Competition Rules. Try a guided lesson, play against the house or invite nearby friends.'));
  }, [lang.value]);
  return (
    <>
      {screen.value === 'loading' ? <div class="loading">{t('Setting out the tiles…')}</div> : null}
      {screen.value === 'title' ? <Title /> : null}
      {/* Reading a chapter must preserve the pending setup or open room editor. */}
      {screen.value === 'setup' || (screen.value === 'rules' && returnTo.value === 'setup') ?
        <div style={{ display: screen.value === 'setup' ? 'contents' : 'none' }}><Setup /></div> : null}
      {screen.value === 'online' || (screen.value === 'rules' && returnTo.value === 'online') ?
        <div style={{ display: screen.value === 'online' ? 'contents' : 'none' }}><Online /></div> : null}
      {screen.value === 'learn' ? <Learn /> : null}
      {screen.value === 'drills' ? <Drills /> : null}
      {screen.value === 'rules' ? <Rules /> : null}
      {/* the game stays mounted under the rules page so the table keeps its state */}
      {screen.value === 'game' || (screen.value === 'rules' && hasSession()) ? (
        <div style={{ display: screen.value === 'game' ? 'contents' : 'none' }}>
          <Game />
        </div>
      ) : null}
      {settingsOpen.value ? <Settings /> : null}
      <TileNameLayer />
    </>
  );
}

import { session } from '../state/app.ts';
function hasSession() {
  return session.value !== null;
}
