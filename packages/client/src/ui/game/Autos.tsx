/** The switches that let the table play the routine moves: auto-win, no calls, auto-discard. */
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { PlayerView } from '@mahjong/engine';
import { label, t, type MessageKey } from '../../i18n/index.ts';
import { screen, settingsOpen } from '../../state/app.ts';
import type { Autos as AutoSwitches } from '../../state/auto.ts';
import type { GameSession } from '../../state/session.ts';
import { useEscape } from '../media.ts';

const SWITCHES: { key: keyof AutoSwitches; label: MessageKey; kbd: string; help: MessageKey }[] = [
  { key: 'win', label: 'Auto-win', kbd: 'A', help: 'Take any win as soon as it is offered' },
  { key: 'pass', label: 'No calls', kbd: 'N', help: 'Pass on every call, but never on a win' },
  { key: 'discard', label: 'Auto-discard', kbd: 'D', help: 'Throw back each draw. Pauses for a win, Kita or a joker exchange' },
];

/** One button that says what is on. What there is to switch is in a card above it. */
export function Autos({ s, view, menuOpen }: { s: GameSession; view: PlayerView; menuOpen: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const on = s.autos.value;
  // a lesson waits for the move it teaches, and a spectator has none to make
  const usable = !s.tutorial && view.seat !== null && view.phase !== 'gameEnd';
  useLayoutEffect(() => {
    if (!usable || menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (screen.value !== 'game' || settingsOpen.value || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement || (e.target instanceof HTMLInputElement && e.target.type !== 'checkbox')) return;
      const x = SWITCHES.find((y) => y.kbd === e.key.toUpperCase());
      if (x) s.setAuto(x.key, !s.autos.value[x.key]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [s, usable, menuOpen]);
  useEscape(open, () => {
    setOpen(false);
    button.current?.focus();
  });
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => e.target instanceof Node && !box.current?.contains(e.target) && setOpen(false);
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [open]);
  useEffect(() => {
    if (menuOpen) setOpen(false);
  }, [menuOpen]);
  if (!usable) return null;
  const active = SWITCHES.filter((x) => on[x.key]);
  return (
    <div class="autos" ref={box}>
      <button ref={button} class={`btn auto-btn${active.length ? ' on' : ''}`} aria-expanded={open} title={t('Automatic play')} onClick={() => setOpen(!open)}>
        {active.length === 0 ? t('Auto') : active.length === 1 ? label(active[0]!.label) : t('Auto: {n} on', { n: active.length })}
      </button>
      {open ? (
        <div class="auto-card plaque" role="group" aria-label={t('Automatic play')}>
          {SWITCHES.map((x) => (
            <label key={x.key}>
              <span><b>{label(x.label)}</b><small>{label(x.help)}</small></span>
              <kbd>{x.kbd}</kbd>
              <input type="checkbox" role="switch" checked={on[x.key]} aria-keyshortcuts={x.kbd} onChange={() => s.setAuto(x.key, !s.autos.value[x.key])} />
            </label>
          ))}
        </div>
      ) : null}
    </div>
  );
}
