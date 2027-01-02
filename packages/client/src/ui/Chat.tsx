/** Talk at a table with friends: the log in the lobby and in the game, and words over a player's plate. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { linkQuality } from '@mahjong/protocol';
import { t } from '../i18n/index.ts';
import type { ChatLine, OnlineClient } from '../net/online.ts';
import { lineText, linkWords, phraseText, QUICK_PHRASES, wholeMs } from '../state/talk.ts';

export function Chat({ c, focus, errors }: { c: OnlineClient; focus?: boolean; /** Nothing else on the screen shows them. */ errors?: boolean }) {
  const [text, setText] = useState('');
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
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [last?.id]);
  useEffect(() => {
    // a touch screen would cover the table with its keyboard
    if (focus && matchMedia('(pointer: fine)').matches) field.current?.focus();
  }, []);
  return (
    <div class="chat">
      <div class="chat-log" ref={log} aria-live="polite">
        {c.chat.value.length === 0 ? <p class="faint">{t('Say hello to the table.')}</p> : null}
        {c.chat.value.map((m) => (
          <p key={m.id} class={m.you ? 'own' : undefined}>
            <b>{m.from}</b>
            {lineText(m)}
          </p>
        ))}
      </div>
      {errors && error ? <p class="seat-help" role="alert">{error}</p> : null}
      <div class="phrases" role="group" aria-label={t('Quick phrases')}>
        {QUICK_PHRASES.map((p) => (
          <button key={p} type="button" onClick={() => c.send({ t: 'quick', phrase: p })}>
            {phraseText(p)}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          sent.current = text.trim();
          c.send({ t: 'chat', text: sent.current });
          setText('');
        }}
      >
        <input ref={field} class="input" maxLength={200} value={text} placeholder={t('Message')} aria-label={t('Chat message')} onInput={(e) => setText(e.currentTarget.value)} />
        <button class="btn" type="submit" disabled={!text.trim()}>
          {t('Send')}
        </button>
      </form>
    </div>
  );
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
