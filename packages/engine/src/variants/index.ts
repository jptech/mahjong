import { registerVariantResolver } from '../core/game.ts';
import type { VariantId } from '../core/types.ts';
import type { Variant } from '../core/variant.ts';
import { hk } from './hk.ts';
import { riichi } from './riichi.ts';
import { shanghai } from './shanghai.ts';
import { sichuan } from './sichuan.ts';

export const VARIANTS: Record<VariantId, Variant> = { riichi, hk, sichuan, shanghai };
export const VARIANT_LIST: Variant[] = [riichi, hk, sichuan, shanghai];

export function getVariant(id: VariantId): Variant {
  const v = VARIANTS[id];
  if (!v) throw new Error(`unknown variant: ${id}`);
  return v;
}

registerVariantResolver(getVariant);

export { hk, riichi, shanghai, sichuan };
