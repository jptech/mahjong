/**
 * What a translation consists of. Short text goes by its English words. Long text (the rule book,
 * the lessons) follows the structure of the English and holds only words: notation for example
 * hands, scripted moves and scores stay in the one original, so a translation cannot drift from
 * the game. `localization.test.ts` checks that both have the same parts, tiles and numbers.
 */
import type { VariantId } from '@mahjong/engine';
import type { CallKind } from '../state/words.ts';
import type { MESSAGES } from './zh/messages.ts';

/** Every sentence the client writes. The Chinese file is the list: a key it lacks does not compile. */
export type MessageKey = keyof typeof MESSAGES;

export interface SectionText {
  title: string;
  /** One paragraph for each of the original. */
  body: string[];
  table?: { caption?: string; head: string[]; rows: string[][] };
}

export interface GuideText {
  summary: string;
  facts: string[];
  /** By section id. */
  sections: Record<string, SectionText>;
  /** One for each scoring group, in order. */
  scoring: {
    title: string;
    intro?: string;
    /** Descriptions, by the English name of the pattern. Pattern names come from `Pack.pattern`. */
    items: Record<string, string>;
  }[];
  houseRules: string[];
}

export interface LessonText {
  title: string;
  blurb: string;
  done: string;
  /** One for each beat, in order, with the words that beat has. */
  beats: BeatText[];
}

export interface BeatText {
  say: string;
  wait?: string;
  choices?: string[];
  /** Feedback for each listed answer, in order. */
  answers?: { label?: string; say: string }[];
  other?: string;
}

export interface Pack {
  messages: Record<MessageKey, string>;
  /** Last touch to a sentence once its blanks are filled in. */
  tidy(text: string): string;
  /** Strings that come from the engine, the house players and lists in the client. */
  data: Record<string, string>;
  pattern(item: { name: string; native?: string }): string;
  /** The word for a call or a win in this ruleset. */
  call(variant: VariantId, kind: CallKind): string;
  /** What the wild tile goes by in this ruleset. */
  wild(variant: VariantId): string;
  /** Between sentences, between clauses, between the items of a list, and before the last of them. */
  gap: string;
  clause: string;
  comma: string;
  and: string;
  /** For sums of play money cut short: "$1235万". */
  locale: string;
  basics: Record<string, SectionText>;
  controls: Record<string, SectionText>;
  guides: Record<VariantId, GuideText>;
  lessons: Record<string, LessonText>;
}
