/** Switches that let the table play the routine moves: auto-win, no calls, auto-discard. */
import { label, t, type MessageKey } from '../../i18n/index.ts';
import { useLayoutEffect } from 'preact/hooks';
import type { PlayerView } from '@mahjong/engine';
import { screen, settingsOpen } from '../../state/app.ts';
import type { Autos as AutoSwitches } from '../../state/auto.ts';
import type { GameSession } from '../../state/session.ts';

const SWITCHES: { key: keyof AutoSwitches; label: MessageKey; short: MessageKey; kbd: string; help: MessageKey }[] = [
  { key: 'win', label: 'Auto-win', short: 'Win##switch', kbd: 'A', help: 'Take any win as soon as it is offered' },
  { key: 'pass', label: 'No calls', short: 'No calls##switch', kbd: 'N', help: 'Pass on every call, but never on a win' },
  { key: 'discard', label: 'Auto-discard', short: 'Discard##switch', kbd: 'D', help: 'Throw back each draw. Pauses for a win, Kita or a joker exchange' },
];

export function Autos({ s, view, menuOpen }: { s: GameSession; view: PlayerView; menuOpen: boolean }) {
  const on = s.autos.value;
  // a lesson waits for the move it teaches, and a spectator has none to make
  const usable = !s.tutorial && view.seat !== null && view.phase !== 'gameEnd';
  useLayoutEffect(() => {
    if (!usable || menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (screen.value !== 'game' || settingsOpen.value || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      const x = SWITCHES.find((y) => y.kbd === e.key.toUpperCase());
      if (x) s.setAuto(x.key, !s.autos.value[x.key]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [s, usable, menuOpen]);
  if (!usable) return null;
  return (
    <div class="autos" role="group" aria-label={t('Automatic play')}>
      {SWITCHES.map((x) => (
        <button key={x.key} class="auto" aria-pressed={on[x.key]} aria-label={label(x.label)} aria-keyshortcuts={x.kbd} title={`${label(x.help)} (${x.kbd})`} onClick={() => s.setAuto(x.key, !on[x.key])}>
          <i aria-hidden="true" />
          <span class="long">{label(x.label)}</span>
          <span class="short">{label(x.short)}</span>
        </button>
      ))}
    </div>
  );
}
