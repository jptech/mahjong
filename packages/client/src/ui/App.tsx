import { useEffect } from 'preact/hooks';
import { screen, settingsOpen } from '../state/app.ts';
import { Title } from './Title.tsx';
import { Setup } from './Setup.tsx';
import { Game } from './game/Game.tsx';
import { Rules } from './Rules.tsx';
import { Settings } from './Settings.tsx';
import { Online } from './Online.tsx';
import { TileNameLayer } from './TileNames.tsx';
import { Learn } from './Learn.tsx';

export function App() {
  useEffect(() => {
    document.body.dataset['screen'] = screen.value;
  }, [screen.value]);
  return (
    <>
      {screen.value === 'loading' ? <div class="loading">Setting out the tiles…</div> : null}
      {screen.value === 'title' ? <Title /> : null}
      {screen.value === 'setup' ? <Setup /> : null}
      {screen.value === 'online' ? <Online /> : null}
      {screen.value === 'learn' ? <Learn /> : null}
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
