/** What a component has to know about the screen, where a style sheet cannot decide. */
import { useEffect, useState } from 'preact/hooks';

export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const look = () => setOn(media.matches);
    look();
    media.addEventListener('change', look);
    return () => media.removeEventListener('change', look);
  }, [query]);
  return on;
}

/** Room for the table in 3D with a panel beside it. `styles.css` asks the same question. */
export const ROOMY = '(min-width: 900px) and (min-height: 600px)';
/** ... and high enough for talk below the rest of the panel. Otherwise it waits behind a button. */
export const TALL = '(min-width: 900px) and (min-height: 800px)';

/** Escape closes the topmost thing that is open, and nothing below it. */
export function useEscape(open: boolean, close: () => void): void {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // a dialog above this one deals with its own
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, close]);
}
