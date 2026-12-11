'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { normalizeText } from '@/lib/data';
import { translate, type Lang } from '@/lib/i18n';
import { useToast } from '@/components/shared/Toast';
import type { RadioStation } from '@/app/api/radio/radio';
import styles from './more.module.css';

/**
 * Tunisian radio list from /api/radio. Nothing plays until a station is tapped, and one
 * shared <audio> element means only one station plays at a time.
 */
export function RadioSection({ lang }: { lang: Lang }) {
  const t = (key: string) => translate(lang, key);
  const toast = useToast();
  const audioRef = useRef<HTMLAudioElement>(null);

  const [stations, setStations] = useState<RadioStation[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [query, setQuery] = useState('');
  const [playingUrl, setPlayingUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/radio')
      .then((res) => {
        if (!res.ok) throw new Error(`radio ${res.status}`);
        return res.json();
      })
      .then((data: unknown) => {
        if (!cancelled) setStations(Array.isArray(data) ? (data as RadioStation[]) : []);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const visible = useMemo(() => {
    const list = stations ?? [];
    const q = normalizeText(query);
    return q ? list.filter((s) => normalizeText(s.name).includes(q)) : list;
  }, [stations, query]);

  const playingStation = stations?.find((s) => s.url_resolved === playingUrl) ?? null;

  function play(station: RadioStation) {
    const el = audioRef.current;
    if (!el) return;
    el.src = station.url_resolved;
    setPlayingUrl(station.url_resolved);
    el.play().catch((err: unknown) => {
      // Switching stations interrupts the previous play() call. That is not an error.
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setPlayingUrl(null);
      toast.show(t('more.radio.playError'), 'error');
    });
  }

  function stop() {
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
    setPlayingUrl(null);
  }

  return (
    <section className={styles.section} aria-labelledby="more-radio-title">
      <h2 id="more-radio-title" className={styles.heading}>
        {t('more.radio.title')}
      </h2>
      <p className={styles.hint}>{t('more.radio.hint')}</p>

      <label className={styles.label} htmlFor="more-radio-search">
        {t('more.radio.search')}
      </label>
      <input
        id="more-radio-search"
        type="search"
        className={styles.input}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        autoComplete="off"
        spellCheck={false}
      />

      {playingStation && (
        <div role="status" className={styles.nowPlaying}>
          <span>{t('more.radio.nowPlaying').replace('{name}', playingStation.name)}</span>
          <button type="button" className={styles.button} onClick={stop}>
            {t('more.radio.stop')}
          </button>
        </div>
      )}

      <audio
        ref={audioRef}
        preload="none"
        controls
        hidden={!playingStation}
        aria-label={playingStation ? playingStation.name : t('more.radio.title')}
        className={styles.audio}
        onEnded={() => setPlayingUrl(null)}
        onError={() => {
          if (audioRef.current?.getAttribute('src')) {
            setPlayingUrl(null);
            toast.show(t('more.radio.playError'), 'error');
          }
        }}
      />

      {stations === null && !loadError && <p className={styles.note}>{t('more.radio.loading')}</p>}
      {loadError && (
        <p role="alert" className={styles.note}>
          {t('more.radio.error')}
        </p>
      )}
      {stations !== null && visible.length === 0 && <p className={styles.note}>{t('more.radio.empty')}</p>}

      {visible.length > 0 && (
        <ul className={styles.list}>
          {visible.map((s) => {
            const isPlaying = s.url_resolved === playingUrl;
            return (
              <li key={s.url_resolved} className={styles.item}>
                <div className={styles.itemText}>
                  <span className={styles.itemName}>{s.name}</span>
                  {s.country && <span className={styles.small}>{s.country}</span>}
                </div>
                {isPlaying ? (
                  <button type="button" className={styles.button} onClick={stop}>
                    {t('more.radio.stop')}
                  </button>
                ) : (
                  <button
                    type="button"
                    className={styles.button}
                    aria-label={t('more.radio.playNamed').replace('{name}', s.name)}
                    onClick={() => play(s)}
                  >
                    {t('more.radio.play')}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
