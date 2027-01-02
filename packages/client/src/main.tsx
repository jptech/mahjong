/** Boot the UI and keep the tile atlas, audio and active match in sync. */
import { render } from 'preact';
import { effect, signal } from '@preact/signals';
import { App } from './ui/App.tsx';
import { loadDisplayFont } from './i18n/fonts.ts';
import { buildAtlas } from './art/atlas.ts';
import { atlas, online, screen, session } from './state/app.ts';
import { settings } from './state/settings.ts';
import { sound } from './audio/sfx.ts';
import { roomById } from './scene/rooms.ts';
import { stageRef } from './ui/game/Game.tsx';
import { pendingInvite } from './ui/Online.tsx';
import { INVITE } from './net/pairing.ts';
import { t } from './i18n/index.ts';
import { invitation, invitedBack, pendingTable, resumeTable, usedInvitation } from './state/tables.ts';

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
  if (params.has('debug') || params.has('autoplay')) Object.assign(globalThis, { __mj: { session, online, atlas, settings, screen, stage: stageRef } });
  if (params.has('autoplay')) (globalThis as { __autoplay?: boolean }).__autoplay = true;
  if (params.get('autoplay') === 'hold') (globalThis as { __autoplayHold?: boolean }).__autoplayHold = true;
  if (!openInvitation()) {
    screen.value = 'title';
    resumeTable();
  }
  // a link opened in a tab that already has the game changes only what follows the #
  window.addEventListener('hashchange', () => {
    if (!invitation() && !location.hash.startsWith(INVITE)) return;
    if (session.value === null) {
      // to the table this tab is at, or on its way to
      if (!openInvitation()) resumeTable();
    } else {
      session.value.news(t('You are in a game. Leave it first, then open the invitation again.'));
      usedInvitation();
    }
  });
}

/** The page was opened from an invitation: go to that table. */
function openInvitation(): boolean {
  const table = invitation();
  if (location.hash.startsWith(INVITE)) pendingInvite.value = location.hash;
  else if (!table) return false;
  else if (invitedBack(table)) {
    // its own seat is waiting, or the table itself
    usedInvitation();
    return false;
  } else pendingTable.value = table;
  screen.value = 'online';
  return true;
}

void boot();

// keep the table in sync after the tab sleeps
document.addEventListener('visibilitychange', () => {
  awake.value = !document.hidden;
  if (document.visibilityState === 'visible') session.value?.transport.resync();
});
