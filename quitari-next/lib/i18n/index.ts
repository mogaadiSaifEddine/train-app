// Merges the per-namespace dictionaries. Components pass `lang` explicitly through
// translate(); the React context (lib/i18n/context.tsx, owned by the shell track) builds on this.
import * as common from './messages/common';
import * as trip from './messages/trip';
import * as map from './messages/map';
import * as alert from './messages/alert';
import * as board from './messages/board';
import * as more from './messages/more';

export type Lang = 'ar' | 'fr';

export const dict: { ar: Record<string, string>; fr: Record<string, string> } = {
  ar: { ...common.ar, ...trip.ar, ...map.ar, ...alert.ar, ...board.ar, ...more.ar },
  fr: { ...common.fr, ...trip.fr, ...map.fr, ...alert.fr, ...board.fr, ...more.fr },
};

/** Looks up a key. Falls back to Arabic, then to the key itself so gaps are visible. */
export function translate(lang: Lang, key: string): string {
  return dict[lang][key] ?? dict.ar[key] ?? key;
}

export function dirFor(lang: Lang): 'rtl' | 'ltr' {
  return lang === 'ar' ? 'rtl' : 'ltr';
}
