/**
 * Names the tiles drawn in the interface (result sheets, the rule book, call buttons): hover a
 * face, or tap it on a touch screen, and a small card says what it is. The 3D table has its own
 * card (TileTip), which also carries discard hints.
 */
import { tr } from '../i18n/index.ts';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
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
  const card = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!tip || !card.current) return;
    const inset = card.current.offsetWidth / 2 + 8;
    card.current.style.left = `${Math.max(inset, Math.min(tip.x, innerWidth - inset))}px`;
  }, [tip]);
  useEffect(() => {
    let anchor: HTMLElement | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // the tile can vanish under a still pointer (the coach moves on, a sheet closes): the card goes with it
    const watch = new MutationObserver(() => {
      if (anchor && !anchor.isConnected) hide();
    });
    const show = (e: PointerEvent) => {
      clearTimeout(timer);
      const el = (e.target as Element | null)?.closest?.('[data-kind]') as HTMLElement | null;
      if (!el || !settings.value.tileNames) {
        hide();
        return;
      }
      if (!anchor) watch.observe(document.body, { childList: true, subtree: true });
      anchor = el;
      const r = el.getBoundingClientRect();
      const below = r.top < 90;
      if (e.pointerType === 'touch') timer = setTimeout(hide, 2600);
      setTip({ kind: Number(el.dataset['kind']), red: el.dataset['red'] === '1', x: r.left + r.width / 2, y: below ? r.bottom + 6 : r.top - 6, below });
    };
    function hide() {
      clearTimeout(timer);
      if (anchor) watch.disconnect();
      anchor = null;
      setTip(null);
    }
    document.addEventListener('pointerover', show);
    document.addEventListener('scroll', hide, true);
    document.addEventListener('keydown', hide);
    window.addEventListener('blur', hide);
    window.addEventListener('resize', hide);
    return () => {
      clearTimeout(timer);
      watch.disconnect();
      document.removeEventListener('pointerover', show);
      document.removeEventListener('scroll', hide, true);
      document.removeEventListener('keydown', hide);
      window.removeEventListener('blur', hide);
      window.removeEventListener('resize', hide);
    };
  }, []);
  if (!tip) return null;
  const info = tileInfo(tip.kind, tip.red);
  return (
    <div ref={card} class={`plaque tile-tip floating${tip.below ? ' below' : ''}`} style={{ top: `${tip.y}px` }} role="tooltip">
      <div class="tip-name">
        {info.native ? <span class="tip-native" lang="zh-Hant">{info.native}</span> : null}
        <span class="tip-words">
          <strong>{info.name}</strong>
          <small>{tr(info.category)}</small>
        </span>
      </div>
    </div>
  );
}
