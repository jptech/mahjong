/** Mount the active screens and apply the same motion preference to the HUD and table. */
import { lang, LANGUAGES, t } from '../i18n/index.ts';
import { useEffect, useLayoutEffect } from 'preact/hooks';
import { settings } from '../state/settings.ts';
import { returnTo, screen, settingsOpen } from '../state/app.ts';
import { Title } from './Title.tsx';
import { Game } from './game/Game.tsx';
import { Rules } from './Rules.tsx';
import { Settings } from './Settings.tsx';
import { Online } from './Online.tsx';
import { Solo } from './table/Solo.tsx';
import { openSolo } from '../state/solo.ts';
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
    document.querySelector('meta[name="description"]')?.setAttribute('content', t('Learn and play fourteen styles of three- and four-player mahjong including Hong Kong, American, Riichi and Competition Rules. Try a guided lesson, play against the house or with friends anywhere.'));
  }, [lang.value]);
  return (
    <>
      {screen.value === 'loading' ? <div class="loading">{t('Setting out the tiles…')}</div> : null}
      {screen.value === 'title' ? <Title /> : null}
      {/* reading a chapter keeps the table, and the choice of a game that is open on it */}
      {screen.value === 'setup' || (screen.value === 'rules' && returnTo.value === 'setup') ?
        <div style={{ display: screen.value === 'setup' ? 'contents' : 'none' }}><Solo open={openSolo} /></div> : null}
      {screen.value === 'online' || (screen.value === 'rules' && returnTo.value === 'online') ?
        <div style={{ display: screen.value === 'online' ? 'contents' : 'none' }}><Online /></div> : null}
      {screen.value === 'learn' ? <Learn /> : null}
      {screen.value === 'drills' ? <Drills /> : null}
      {screen.value === 'rules' ? <Rules /> : null}
      {/* the same for a game */}
      {screen.value === 'game' || (screen.value === 'rules' && returnTo.value === 'game') ? (
        <div style={{ display: screen.value === 'game' ? 'contents' : 'none' }}>
          <Game />
        </div>
      ) : null}
      {settingsOpen.value ? <Settings /> : null}
      <TileNameLayer />
    </>
  );
}
