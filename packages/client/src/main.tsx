/** Boot the UI and keep the tile atlas, audio and active match in sync. */
import { KEYS } from './state/storage.ts';
import { render } from 'preact';
import { effect, signal } from '@preact/signals';
import { App } from './ui/App.tsx';
import { loadDisplayFont } from './i18n/fonts.ts';
import { buildAtlas } from './art/atlas.ts';
import { atlas, screen, session } from './state/app.ts';
import { settings } from './state/settings.ts';
import { sound } from './audio/sfx.ts';
import { roomById } from './scene/rooms.ts';
import { stageRef } from './ui/game/Game.tsx';
import { pendingInvite, resumeOnline } from './ui/Online.tsx';
import { INVITE } from './net/pairing.ts';
import { serverEnabled } from './net/nearby.ts';

render(<App />, document.getElementById('app')!);

effect(() => {
  sound.setLevel(settings.value.volume, settings.value.muted);
});
const awake = signal(!document.hidden);
effect(() => {
  // the rule book and settings open over the table, so the room goes on around them
  const { ambience, room } = settings.value;
  sound.setAmbience(ambience && awake.value && session.value !== null ? roomById(room).sound : null);
});

async function boot() {
  try {
    await Promise.race([
      Promise.all([document.fonts.load('700 40px "Kaisei Decol"'), loadDisplayFont(), document.fonts.load('800 20px "Alegreya Sans"'), document.fonts.load('500 20px "Alegreya Sans"')]),
      new Promise((r) => setTimeout(r, 2500)),
    ]);
  } catch {
    /* fonts are optional */
  }
  let labels = settings.value.labels;
  atlas.value = await buildAtlas({ labels });
  // rebuild faces when index marks are toggled
  effect(() => {
    const want = settings.value.labels;
    if (want !== labels) {
      labels = want;
      void buildAtlas({ labels: want }).then((a) => {
        if (labels === want) atlas.value = a;
      });
    }
  });
  const params = new URLSearchParams(location.search);
  if (params.has('debug') || params.has('autoplay')) Object.assign(globalThis, { __mj: { session, atlas, settings, screen, stage: stageRef } });
  if (params.has('autoplay')) (globalThis as { __autoplay?: boolean }).__autoplay = true;
  if (params.get('autoplay') === 'hold') (globalThis as { __autoplayHold?: boolean }).__autoplayHold = true;
  const room = params.get('room');
  if (location.hash.startsWith(INVITE)) {
    pendingInvite.value = location.hash;
    history.replaceState(null, '', location.pathname);
    screen.value = 'online';
  } else if (room && serverEnabled) {
    sessionStorage.setItem(KEYS.join, room.toUpperCase());
    history.replaceState(null, '', location.pathname);
    screen.value = 'online';
  } else {
    screen.value = 'title';
    resumeOnline();
  }
}

void boot();

// keep the table in sync after the tab sleeps
document.addEventListener('visibilitychange', () => {
  awake.value = !document.hidden;
  if (document.visibilityState === 'visible') session.value?.transport.resync();
});
