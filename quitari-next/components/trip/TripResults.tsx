'use client';

import { LiveBadge } from '@/components/shared/LiveBadge';
import { useLang } from '@/lib/i18n/context';
import type { Trip } from '@/lib/trip';
import { splitDuration } from '@/lib/trip/time';
import type { Train } from '@/lib/data';

export type TripResultsProps = {
  trips: Trip[];
  /** Delay from fresh live data for a train, or null when there is none. */
  liveDelayFor: (train: Train) => { delayMin: number } | null;
  onMore?: () => void;
};

/** Rows for the planner. Each row shows the departure, arrival, duration and one line per train. */
export function TripResults({ trips, liveDelayFor, onMore }: TripResultsProps) {
  const { t, lang } = useLang();
  return (
    <>
      <ol className="trip-list">
        {trips.map((trip) => {
          const first = trip.legs[0];
          const last = trip.legs[trip.legs.length - 1];
          const { h, m } = splitDuration(trip.durationMin);
          const duration = h > 0 ? `${h} ${t('trip.hours')} ${m} ${t('trip.minutes')}` : `${m} ${t('trip.minutes')}`;
          return (
            <li key={trip.legs.map((l) => `${l.train.id}@${l.depMin}`).join('|')} className="trip-row">
              <div className="trip-row__times">
                <span className="trip-row__time">
                  <span className="trip-row__label">{t('trip.depart')}</span> {first.depTime}
                </span>
                <span className="trip-row__time">
                  <span className="trip-row__label">{t('trip.arrive')}</span> {last.arrTime}
                </span>
                <span className="trip-row__duration">
                  {t('trip.duration')}: {duration}
                </span>
              </div>
              {trip.legs.map((leg, i) => {
                const delay = liveDelayFor(leg.train);
                return (
                  <div key={`${leg.train.id}-${i}`} className="trip-row__leg">
                    {i > 0 && <p className="trip-row__change">{`${t('trip.change')} ${leg.fromName}`}</p>}
                    <p className="trip-row__train">
                      <span>
                        {t('trip.train')} {leg.train.number}
                      </span>
                      <span className="trip-row__stations">
                        {leg.fromName} – {leg.toName}
                      </span>
                    </p>
                    <div className="trip-row__status">
                      <LiveBadge state={delay ? 'live' : 'timetable'} lang={lang} />
                      {delay && <span className="trip-row__delay">{t('trip.delay').replace('{min}', String(delay.delayMin))}</span>}
                    </div>
                    {leg.train.days === 'unknown' && <p className="trip-row__note">{t('trip.note.unknownDay')}</p>}
                  </div>
                );
              })}
            </li>
          );
        })}
      </ol>
      {onMore && (
        <button type="button" className="trip-more" onClick={onMore}>
          {t('trip.results.more')}
        </button>
      )}
    </>
  );
}
