import { translate, type Lang } from '@/lib/i18n';

export type LiveBadgeProps = {
  state: 'live' | 'timetable';
  /** Optional. Defaults to Arabic, the app's default language. */
  lang?: Lang;
};

/** Badge showing whether a train's position comes from live SNCFT data or the timetable. */
export function LiveBadge({ state, lang = 'ar' }: LiveBadgeProps) {
  const key = state === 'live' ? 'shared.live' : 'shared.timetable';
  return <span className={`live-badge live-badge--${state}`}>{translate(lang, key)}</span>;
}
