import crane from '../../../../assets/img/portrait-crane.webp';
import fox from '../../../../assets/img/portrait-fox.webp';
import tiger from '../../../../assets/img/portrait-tiger.webp';
import tortoise from '../../../../assets/img/portrait-tortoise.webp';
import owl from '../../../../assets/img/portrait-owl.webp';
import redpanda from '../../../../assets/img/portrait-redpanda.webp';
import cat from '../../../../assets/img/portrait-cat.webp';
import rabbit from '../../../../assets/img/portrait-rabbit.webp';
import figCrane from '../../../../assets/img/figure-crane.webp';
import figFox from '../../../../assets/img/figure-fox.webp';
import figTiger from '../../../../assets/img/figure-tiger.webp';
import figTortoise from '../../../../assets/img/figure-tortoise.webp';
import figOwl from '../../../../assets/img/figure-owl.webp';
import figRedpanda from '../../../../assets/img/figure-redpanda.webp';
import figCat from '../../../../assets/img/figure-cat.webp';
import figRabbit from '../../../../assets/img/figure-rabbit.webp';
import chair from '../../../../assets/img/figure-chair.webp';
import keyart from '../../../../assets/img/title-keyart.webp';
import backdrop from '../../../../assets/img/backdrop.webp';
import teahouse from '../../../../assets/img/room-teahouse.webp';
import morning from '../../../../assets/img/room-morning.webp';
import night from '../../../../assets/img/room-night.webp';
import winter from '../../../../assets/img/room-winter.webp';

export const PORTRAITS: Record<string, string> = { crane, fox, tiger, tortoise, owl, redpanda, cat, rabbit };
/** The same people from the head to the waist, without a background: they sit around the table. */
const FIGURES: Record<string, string> = { crane: figCrane, fox: figFox, tiger: figTiger, tortoise: figTortoise, owl: figOwl, redpanda: figRedpanda, cat: figCat, rabbit: figRabbit };
/** A seat nobody has taken. */
export const CHAIR = chair;
export const figure = (id: string | undefined): string => FIGURES[id ?? ''] ?? figCat;
export const AVATAR_IDS = Object.keys(PORTRAITS);
export const KEYART = keyart;
export const BACKDROP = backdrop;
/** What you see past the table, by room id (`scene/rooms.ts`). */
export const ROOM_ART: Record<string, string> = { teahouse, morning, night, winter };

export function portrait(id: string | undefined): string {
  return PORTRAITS[id ?? ''] ?? cat;
}
