/** Simplified Chinese. */
import type { Pack } from '../types.ts';
import { DATA } from './data.ts';
import { LESSONS } from './lessons.ts';
import { MESSAGES } from './messages.ts';
import { pattern } from './patterns.ts';
import { call, wild } from './words.ts';
import { BASICS } from './rules/basics.ts';
import { CONTROLS } from './rules/controls.ts';
import { american } from './rules/american.ts';
import { classical } from './rules/classical.ts';
import { guangdong } from './rules/guangdong.ts';
import { hangzhou } from './rules/hangzhou.ts';
import { hk } from './rules/hk.ts';
import { kawuxing } from './rules/kawuxing.ts';
import { mcr } from './rules/mcr.ts';
import { riichi } from './rules/riichi.ts';
import { sanma } from './rules/sanma.ts';
import { shanghai } from './rules/shanghai.ts';
import { sichuan } from './rules/sichuan.ts';
import { taiwan } from './rules/taiwan.ts';
import { wuhan } from './rules/wuhan.ts';
import { zungjung } from './rules/zungjung.ts';

/**
 * Names and amounts that fill the blanks may be Chinese, Latin or digits: "鹤大师打出…" but "Parker 打出…".
 * So spaces are settled at the end: one between a character and a letter or digit, none between characters.
 */
const tidy = (text: string): string =>
  text
    .replace(/(\p{Script=Han}) +(?=\p{Script=Han})/gu, '$1')
    .replace(/(\p{Script=Han})(?=[A-Za-z0-9$])/gu, '$1 ')
    .replace(/([A-Za-z0-9])(?=\p{Script=Han})/gu, '$1 ');

export const ZH: Pack = {
  messages: MESSAGES,
  data: DATA,
  pattern,
  call,
  wild,
  tidy,
  gap: '',
  clause: '；',
  comma: '、',
  and: '和',
  locale: 'zh-CN',
  basics: BASICS,
  controls: CONTROLS,
  guides: { riichi, sanma, hk, sichuan, shanghai, taiwan, guangdong, zungjung, classical, kawuxing, hangzhou, wuhan, mcr, american },
  lessons: LESSONS,
};
