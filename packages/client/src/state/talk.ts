/** What players say to each other. Set phrases travel by id, so everyone reads them in their own language. */
import { linkQuality, QUICK_PHRASES, type QuickPhrase } from '@mahjong/protocol';
import { t, label, type MessageKey } from '../i18n/index.ts';
import type { ChatLine } from '../net/online.ts';

const PHRASES: Record<QuickPhrase, MessageKey> = {
  hello: 'Hello!',
  luck: 'Good luck!',
  nice: 'Nice hand!',
  wow: 'Wow!',
  close: 'So close!',
  thinking: 'Let me think…',
  back: 'Back in a moment',
  again: 'Another game?',
  thanks: 'Thanks!',
  bye: 'Goodbye!',
};
export { QUICK_PHRASES };
export const phraseText = (p: QuickPhrase): string => label(PHRASES[p]);
export const lineText = (l: Pick<ChatLine, 'text' | 'phrase'>): string => (l.phrase ? phraseText(l.phrase) : l.text);

/** Two devices on a table answer within less than one. */
export const wholeMs = (rtt: number): number => Math.max(1, Math.round(rtt));
/** A connection in words: "Good connection (42 ms)". */
export function linkWords(rtt: number): string {
  const ms = wholeMs(rtt);
  switch (linkQuality(rtt)) {
    case 'good': return t('Good connection ({ms} ms)', { ms });
    case 'fair': return t('Fair connection ({ms} ms)', { ms });
    default: return t('Slow connection ({ms} ms)', { ms });
  }
}
