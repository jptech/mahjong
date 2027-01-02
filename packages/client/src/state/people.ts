/** Who sits where, by name. House players are known by their id and named in the language in use. */
import { persona } from '@mahjong/ai';
import { t, tr } from '../i18n/index.ts';

/** "Madame Fox" */
export const personaName = (id: string): string => tr(persona(id).name);
/** "Fox", for a small label under a portrait. */
export const personaKind = (id: string): string => tr(persona(id).name.split(' ').at(-1)!);

/** A seat as others call it. What people chose as their own name is never translated. */
export function nameOfSeat(d: { name: string; you?: boolean; persona?: string } | undefined, seat: number): string {
  if (!d) return t('Seat {number}', { number: seat + 1 });
  return d.you ? t('You') : d.persona ? personaName(d.persona) : d.name;
}
