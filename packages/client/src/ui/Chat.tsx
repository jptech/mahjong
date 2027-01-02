/** Talk at a table with friends: the log beside the table and in the game, and words over a player's plate. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { linkQuality } from '@mahjong/protocol';
import { t } from '../i18n/index.ts';
import type { ChatLine, OnlineClient } from '../net/online.ts';
import { lineText, linkWords, phraseText, QUICK_PHRASES, wholeMs } from '../state/talk.ts';
import { portrait } from './art.ts';
import { Icon } from './icons.tsx';
import { useEscape } from './media.ts';

export function Chat({ c, focus, errors }: { c: OnlineClient; focus?: boolean; /** Nothing else on the screen shows them. */ errors?: boolean }) {
  const [text, setText] = useState('');
  const [phrases, setPhrases] = useState(false);
  /** Sent, and not yet seen in the log. */
  const sent = useRef('');
  const last = c.chat.value.at(-1), error = c.error.value;
  useEffect(() => {
    if (last?.you) sent.current = '';
  }, [last?.id]);
  useEffect(() => {
    // refused: nobody should have to type it again
    if (error && sent.current && !text) setText(sent.current);
    if (error) sent.current = '';
  }, [error]);
  const log = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [last?.id]);
  useEffect(() => {
    // a touch screen would cover the table with its keyboard
    if (focus && matchMedia('(pointer: fine)').matches) field.current?.focus();
  }, []);
  useEscape(phrases, () => setPhrases(false));
  useEffect(() => {
    if (!phrases) return;
    const away = (e: Event) => e.target instanceof Node && !box.current?.contains(e.target) && setPhrases(false);
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [phrases]);
  return (
    <div class="talk">
      <div class="talk-log" ref={log} aria-live="polite">
        {c.chat.value.length === 0 ? <p class="soft">{t('Say hello to the table.')}</p> : null}
        {c.chat.value.map((m) => (
          <p key={m.id} class={m.you ? 'own' : undefined}>
            {m.avatar ? <img src={portrait(m.avatar)} alt="" /> : <i />}
            <span><b>{m.from}</b> {lineText(m)}</span>
          </p>
        ))}
      </div>
      {errors && error ? <p class="warning" role="alert">{error}</p> : null}
      <div class="talk-entry" ref={box}>
        {phrases ? (
          <div class="phrases" role="group" aria-label={t('Quick phrases')}>
            {QUICK_PHRASES.map((p) => (
              <button key={p} type="button" onClick={() => {
                c.send({ t: 'quick', phrase: p });
                setPhrases(false);
              }}>{phraseText(p)}</button>
            ))}
          </div>
        ) : null}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            sent.current = text.trim();
            c.send({ t: 'chat', text: sent.current });
            setText('');
          }}
        >
          <input ref={field} maxLength={200} value={text} placeholder={t('Say something')} aria-label={t('Chat message')} enterkeyhint="send" onInput={(e) => setText(e.currentTarget.value)} />
          <button type="button" class="phrases-btn" aria-expanded={phrases} onClick={() => setPhrases(!phrases)}>{t('Phrases')}</button>
          <button type="submit" class="send" aria-label={t('Send')} disabled={!text.trim()}><Icon name="send" /></button>
        </form>
      </div>
    </div>
  );
}

/** How many lines have come in since the talk was last open. */
export function useUnread(c: OnlineClient | null, open: boolean): number {
  const lines = c?.chat.value ?? [], last = lines.at(-1)?.id ?? 0;
  const [read, setRead] = useState(last);
  useEffect(() => {
    if (open) setRead(last);
  }, [open, last]);
  return open ? 0 : lines.filter((l) => l.id > read && !l.you).length;
}

const SPEAKS_FOR = 6000;

/** What each seat said in the last few seconds. */
export function useSpeech(c: OnlineClient | null): Map<number, ChatLine> {
  const [, tick] = useState(0);
  const now = performance.now();
  const recent = (c?.chat.value ?? []).filter((l) => l.seat !== null && !l.you && now - l.at < SPEAKS_FOR);
  const oldest = recent[0]?.at;
  useEffect(() => {
    if (oldest === undefined) return;
    const timer = setTimeout(() => tick((n) => n + 1), oldest + SPEAKS_FOR - performance.now() + 20);
    return () => clearTimeout(timer);
  }, [oldest]);
  return new Map(recent.map((l) => [l.seat!, l]));
}

/** Three bars, like a phone's. */
export function Signal({ rtt, number }: { rtt: number; number?: boolean }) {
  const quality = linkQuality(rtt);
  const words = linkWords(rtt);
  return (
    <span class={`signal ${quality}`} role="img" aria-label={words} title={words}>
      <i /><i /><i />
      {number ? <small class="num">{t('{ms} ms', { ms: wholeMs(rtt) })}</small> : null}
    </span>
  );
}
