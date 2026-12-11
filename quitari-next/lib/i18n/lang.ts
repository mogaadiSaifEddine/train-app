// Language cookie helpers. No 'use client' here, so server components and the root layout can import it.
import type { Lang } from './index';

export const LANG_COOKIE = 'qlang';

/** Anything other than 'fr' is Arabic, the default. */
export function parseLang(value: string | null | undefined): Lang {
  return value === 'fr' ? 'fr' : 'ar';
}
