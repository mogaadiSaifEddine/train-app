'use client';

import { useState } from 'react';
import { translate, type Lang } from '@/lib/i18n';
import { PRAYER_KEYS, type PrayerResponse } from '@/app/api/prayer/prayer';
import styles from './more.module.css';

type PrayerState =
  | { status: 'idle' }
  | { status: 'locating' }
  | { status: 'loading' }
  | { status: 'denied' }
  | { status: 'notFound' }
  | { status: 'unavailable' }
  | { status: 'ok'; data: PrayerResponse };

/** Mosque prayer times. Location is requested only when the user taps the button. */
export function PrayerSection({ lang }: { lang: Lang }) {
  const t = (key: string) => translate(lang, key);
  const [state, setState] = useState<PrayerState>({ status: 'idle' });

  function locate() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setState({ status: 'denied' });
      return;
    }
    setState({ status: 'locating' });
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        setState({ status: 'loading' });
        try {
          const qs = new URLSearchParams({
            lat: String(pos.coords.latitude),
            lon: String(pos.coords.longitude),
          });
          const res = await fetch(`/api/prayer?${qs.toString()}`);
          const body: unknown = await res.json().catch(() => null);
          const error = typeof body === 'object' && body !== null ? (body as { error?: unknown }).error : undefined;
          if (res.status === 404 || error === 'not_found') {
            setState({ status: 'notFound' });
          } else if (!res.ok || typeof body !== 'object' || body === null || !('times' in body)) {
            setState({ status: 'unavailable' });
          } else {
            setState({ status: 'ok', data: body as PrayerResponse });
          }
        } catch {
          setState({ status: 'unavailable' });
        }
      },
      () => setState({ status: 'denied' }),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  }

  const busy = state.status === 'locating' || state.status === 'loading';

  return (
    <section className={styles.section} aria-labelledby="more-prayer-title">
      <h2 id="more-prayer-title" className={styles.heading}>
        {t('more.prayer.title')}
      </h2>
      <p className={styles.hint}>{t('more.prayer.privacy')}</p>

      <button type="button" className={styles.buttonWide} onClick={locate} disabled={busy}>
        {state.status === 'locating' ? t('more.prayer.locating') : t('more.prayer.locate')}
      </button>

      {state.status === 'loading' && <p className={styles.note}>{t('more.prayer.locating')}</p>}
      {state.status === 'denied' && (
        <p role="alert" className={styles.note}>
          {t('more.prayer.locationDenied')}
        </p>
      )}
      {state.status === 'notFound' && (
        <p role="status" className={styles.note}>
          {t('more.prayer.notFound')}
        </p>
      )}
      {state.status === 'unavailable' && (
        <p role="alert" className={styles.note}>
          {t('more.prayer.unavailable')}
        </p>
      )}

      {state.status === 'ok' && (
        <div className={styles.prayer}>
          <p className={styles.mosque}>
            <span className={styles.small}>{t('more.prayer.mosque')}</span>
            <span className={styles.itemName}>{state.data.mosque.name}</span>
            <span className={styles.small}>
              {t('more.prayer.distance').replace('{m}', String(state.data.mosque.distanceM))}
            </span>
          </p>
          <dl className={styles.times}>
            {PRAYER_KEYS.map((key) => (
              <div key={key} className={styles.timeRow}>
                <dt>{t(`more.prayer.${key}`)}</dt>
                <dd>
                  <time dateTime={state.data.times[key]}>{state.data.times[key]}</time>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </section>
  );
}
