'use client';

import { useRef, useState } from 'react';
import { dirFor, translate } from '@/lib/i18n';
import { useLang } from '@/lib/i18n/context';
import { Attribution } from '@/components/shared/Attribution';
import { DebugMenu } from './DebugMenu';
import { PrayerSection } from './PrayerSection';
import { RadioSection } from './RadioSection';
import { APP_VERSION, registerSecretTap } from './version';
import styles from './more.module.css';

/** The More page: radio, prayer times, attribution and the hidden debug menu. */
export function MoreView() {
  const { lang } = useLang();
  const t = (key: string) => translate(lang, key);
  const [debugOpen, setDebugOpen] = useState(false);
  const tapsRef = useRef<number[]>([]);

  function onVersionTap() {
    const result = registerSecretTap(tapsRef.current, Date.now());
    tapsRef.current = result.taps;
    if (result.open) setDebugOpen(true);
  }

  return (
    <main className={styles.page} dir={dirFor(lang)}>
      <h1 className={styles.title}>{t('more.title')}</h1>
      <RadioSection lang={lang} />
      <PrayerSection lang={lang} />
      {debugOpen && <DebugMenu lang={lang} onClose={() => setDebugOpen(false)} />}
      <footer className={styles.footer}>
        <Attribution sources={['mawaqit']} lang={lang} />
        <button type="button" className={styles.version} onClick={onVersionTap}>
          {t('more.version').replace('{v}', APP_VERSION)}
        </button>
      </footer>
    </main>
  );
}
