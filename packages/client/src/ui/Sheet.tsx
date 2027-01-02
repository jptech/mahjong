/** A dialog over the table: a card in the middle of a large screen, a sheet from the bottom edge of a phone. */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { t } from '../i18n/index.ts';
import { Icon } from './icons.tsx';

export function Sheet({ title, mark, onClose, children, kind = '' }: { title: string; /** Before the title, such as a wind. */ mark?: ComponentChildren; onClose: () => void; children: ComponentChildren; kind?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const closed = useRef(false);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => {
      closed.current = true;
      dialog?.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      class={`sheet-card ${kind}`}
      aria-labelledby="sheet-title"
      onClose={() => closed.current || onClose()}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div class="sheet-card-in">
        <header>
          {mark}
          <h2 id="sheet-title">{title}</h2>
          <button class="btn bare icon-only" autoFocus aria-label={t('Close')} onClick={onClose}><Icon name="close" /></button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
