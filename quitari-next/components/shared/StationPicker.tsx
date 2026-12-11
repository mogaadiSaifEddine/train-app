'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { groupStations, loadStations, searchGroups, type StationGroup } from '@/lib/data';
import { haversineM } from '@/lib/geo';
import { dirFor, translate, type Lang } from '@/lib/i18n';

export type StationPickerProps = {
  label: string;
  value: string | null; // StationGroup.id
  onChange: (groupId: string | null) => void;
  lang: Lang;
  nearbyFirst?: boolean;
};

/**
 * Combobox for choosing a city. Matches as you type in French and Arabic, groups all
 * stations of a city together, and sorts by distance only after the user taps "nearest".
 * Geolocation is requested on that tap and never on page load.
 */
export function StationPicker({ label, value, onChange, lang, nearbyFirst = true }: StationPickerProps) {
  const t = (key: string) => translate(lang, key);
  const inputId = useId();
  const listId = useId();
  const [groups, setGroups] = useState<StationGroup[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [origin, setOrigin] = useState<[number, number] | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationDenied, setLocationDenied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadStations()
      .then((stations) => {
        if (!cancelled) setGroups(groupStations(stations));
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selected = useMemo(() => groups.find((g) => g.id === value) ?? null, [groups, value]);
  const cityName = (g: StationGroup) => (lang === 'ar' && g.cityAr ? g.cityAr : g.city);

  const visible = useMemo(() => {
    const matches = searchGroups(groups, query, lang);
    if (origin) {
      return [...matches].sort((a, b) => haversineM(origin, [a.lat, a.lon]) - haversineM(origin, [b.lat, b.lon]));
    }
    return matches;
  }, [groups, query, lang, origin]);

  function choose(group: StationGroup | null) {
    onChange(group ? group.id : null);
    setQuery('');
    setOpen(false);
  }

  function requestNearest() {
    if (!nearbyFirst || typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationDenied(true);
      return;
    }
    setLocating(true);
    setLocationDenied(false);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setOrigin([pos.coords.latitude, pos.coords.longitude]);
        setLocating(false);
      },
      () => {
        setLocationDenied(true);
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  }

  const inputValue = open || !selected ? query : cityName(selected);

  return (
    <div className="station-picker" dir={dirFor(lang)}>
      <label htmlFor={inputId} className="station-picker__label">
        {label}
      </label>
      <div className="station-picker__row">
        <input
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && visible[active] ? `${listId}-${active}` : undefined}
          placeholder={t('shared.stationPicker.search')}
          value={inputValue}
          autoComplete="off"
          spellCheck={false}
          onFocus={() => {
            setOpen(true);
            setActive(0);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((i) => Math.min(i + 1, Math.max(visible.length - 1, 0)));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((i) => Math.max(i - 1, 0));
            } else if (e.key === 'Enter' && open && visible[active]) {
              e.preventDefault();
              choose(visible[active]);
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          onBlur={() => setOpen(false)}
          className="station-picker__input"
        />
        {value && (
          <button
            type="button"
            className="station-picker__icon"
            aria-label={t('shared.stationPicker.clear')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(null)}
          >
            ×
          </button>
        )}
      </div>

      {nearbyFirst && (
        <button
          type="button"
          className="station-picker__nearest"
          aria-pressed={origin !== null}
          onMouseDown={(e) => e.preventDefault()}
          onClick={requestNearest}
          disabled={locating}
        >
          {locating ? t('shared.stationPicker.locating') : t('shared.stationPicker.nearest')}
        </button>
      )}
      {locationDenied && (
        <p role="status" className="station-picker__note">
          {t('shared.stationPicker.locationDenied')}
        </p>
      )}
      {loadError && (
        <p role="alert" className="station-picker__note">
          {t('shared.stationPicker.loadError')}
        </p>
      )}

      {open && (
        <ul id={listId} role="listbox" aria-label={label} className="station-picker__list" onMouseDown={(e) => e.preventDefault()}>
          {visible.length === 0 && <li className="station-picker__empty">{t('shared.stationPicker.noResults')}</li>}
          {visible.map((g, i) => (
            <li
              key={g.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={g.id === value}
              className={`station-picker__option${i === active ? ' is-active' : ''}`}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(g)}
            >
              <span className="station-picker__city">{cityName(g)}</span>
              {g.variants.length > 1 && (
                <span className="station-picker__variants">
                  {g.variants.map((v) => (v.variant ? v.variant : v.name)).join(' · ')}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
