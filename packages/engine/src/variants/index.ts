/** The registry drives local setup, online validation, lessons and simulation. */
import { defaultsOf, registerVariantResolver } from '../core/game.ts';
import type { RulesetConfig, VariantId } from '../core/types.ts';
import type { Variant } from '../core/variant.ts';
import { hk } from './hk.ts';
import { riichi } from './riichi.ts';
import { shanghai } from './shanghai.ts';
import { sichuan } from './sichuan.ts';
import { taiwan } from './taiwan.ts';
import { guangdong } from './guangdong.ts';
import { zungjung } from './zungjung.ts';
import { american } from './american.ts';
export { AMERICAN_CARD, americanPlan, americanProgress, americanWaits, type AmericanPlan } from './american.ts';
import { mcr } from './mcr.ts';
export { MCR_PATTERNS } from './mcr.ts';
export { EYES, tableDoubles } from './wuhan.ts';
export { dealerFactor } from './hangzhou.ts';
import { sanma } from './sanma.ts';
import { kawuxing } from './kawuxing.ts';
import { classical } from './classical.ts';
import { hangzhou } from './hangzhou.ts';
import { wuhan } from './wuhan.ts';

export const VARIANTS: Record<VariantId, Variant> = { riichi, hk, sichuan, shanghai, taiwan, guangdong, zungjung, classical, sanma, kawuxing, hangzhou, wuhan, mcr, american };
export const VARIANT_LIST = Object.values(VARIANTS);

export function getVariant(id: VariantId): Variant {
  const v = VARIANTS[id];
  if (!Object.hasOwn(VARIANTS, id)) throw new Error(`unknown variant: ${id}`);
  return v;
}

registerVariantResolver(getVariant);

/** Derive room and table capacity from the same rules as the engine. */
export function seatCount(config: RulesetConfig): 3 | 4 {
  const v = getVariant(config.variant);
  return v.coreRules({ ...defaultsOf(v), ...config.opts }).playerCount ?? 4;
}

export { hk, riichi, shanghai, sichuan, taiwan, guangdong, zungjung, classical, sanma, kawuxing, hangzhou, wuhan, mcr, american };
export { ZJ_PATTERNS } from './zungjung.ts';
