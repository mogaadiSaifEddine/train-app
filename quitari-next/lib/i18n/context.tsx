'use client';

// React context for the UI language. The root layout reads the qlang cookie on the server
// and passes the value in, so the first HTML already has the right lang and dir.
import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { dirFor, translate, type Lang } from './index';

type LangApi = { lang: Lang; dir: 'rtl' | 'ltr'; t: (key: string) => string };

const LangContext = createContext<LangApi | null>(null);

export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const t = useCallback((key: string) => translate(lang, key), [lang]);
  const value = useMemo<LangApi>(() => ({ lang, dir: dirFor(lang), t }), [lang, t]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang(): LangApi {
  const value = useContext(LangContext);
  if (!value) throw new Error('useLang must be used inside LangProvider');
  return value;
}
