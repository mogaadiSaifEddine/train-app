'use client';

import { useLang } from '@/lib/i18n/context';
import { LANG_COOKIE } from '@/lib/i18n/lang';
import type { Lang } from '@/lib/i18n';

function saveLangAndReload(next: Lang) {
  document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=31536000; SameSite=Lax`;
  window.location.reload();
}

/**
 * AR / FR switch. It writes the qlang cookie and reloads, so the server renders the
 * right lang and dir on the next request.
 */
export function LangSwitch() {
  const { lang, t } = useLang();
  const choose = (next: Lang) => {
    if (next !== lang) saveLangAndReload(next);
  };
  const options: { value: Lang; label: string; aria: string }[] = [
    { value: 'ar', label: t('shell.lang.ar'), aria: t('shell.lang.ariaAr') },
    { value: 'fr', label: t('shell.lang.fr'), aria: t('shell.lang.ariaFr') },
  ];
  return (
    <div className="lang-switch" role="group" aria-label={t('shell.lang.group')}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className="lang-switch__btn"
          aria-label={o.aria}
          aria-pressed={lang === o.value}
          lang={o.value}
          onClick={() => choose(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
