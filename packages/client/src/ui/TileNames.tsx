/**
 * Names the tiles drawn in the interface (result sheets, the rule book, call buttons): hover a
 * face, or tap it on a touch screen, and a small card says what it is. The 3D table has its own
 * card (TileTip), which also carries discard hints.
 */
import { useEffect, useState } from 'preact/hooks';
import { settings } from '../state/settings.ts';
import { tileInfo } from '../tiles/names.ts';

interface Tip {
  kind: number;
  red: boolean;
  x: number;
  y: number;
  below: boolean;
}

export function TileNameLayer() {
  const [tip, setTip] = useState<Tip | null>(null);
  useEffect(() => {
    let anchor: HTMLElement | null = null;
    // the tile can vanish under a still pointer (the coach moves on, a sheet closes): the card goes with it
    const watch = new MutationObserver(() => {
      if (anchor && !anchor.isConnected) hide();
    });
    const show = (e: Event) => {
      const el = (e.target as Element | null)?.closest?.('[data-kind]') as HTMLElement | null;
      if (!el || !settings.value.tileNames) {
        hide();
        return;
      }
      if (!anchor) watch.observe(document.body, { childList: true, subtree: true });
      anchor = el;
      const r = el.getBoundingClientRect();
      const below = r.top < 90;
      setTip({ kind: Number(el.dataset['kind']), red: el.dataset['red'] === '1', x: r.left + r.width / 2, y: below ? r.bottom + 6 : r.top - 6, below });
    };
    function hide() {
      if (anchor) watch.disconnect();
      anchor = null;
      setTip(null);
    }
    document.addEventListener('pointerover', show);
    document.addEventListener('scroll', hide, true);
    document.addEventListener('keydown', hide);
    window.addEventListener('blur', hide);
    return () => {
      watch.disconnect();
      document.removeEventListener('pointerover', show);
      document.removeEventListener('scroll', hide, true);
      document.removeEventListener('keydown', hide);
      window.removeEventListener('blur', hide);
    };
  }, []);
  if (!tip) return null;
  const info = tileInfo(tip.kind, tip.red);
  return (
    <div class={`plaque tile-tip floating${tip.below ? ' below' : ''}`} style={{ left: `${tip.x}px`, top: `${tip.y}px` }} role="tooltip">
      <div class="tip-name">
        <span class="tip-native" lang="zh-Hant">
          {info.native}
        </span>
        <span class="tip-words">
          <strong>{info.name}</strong>
          <small>{info.category}</small>
        </span>
      </div>
    </div>
  );
}
