import { dirFor, translate, type Lang } from '@/lib/i18n';

export type AttributionSource = 'osm' | 'esri' | 'openmeteo' | 'mawaqit';

// Brand and licence names are not translated. The label in front of them is.
const SOURCES: Record<AttributionSource, { text: string; href: string }> = {
  osm: { text: '© OpenStreetMap', href: 'https://www.openstreetmap.org/copyright' },
  esri: { text: 'Imagery © Esri', href: 'https://www.esri.com/' },
  openmeteo: { text: 'Open-Meteo (CC BY 4.0)', href: 'https://open-meteo.com/' },
  mawaqit: { text: 'mawaqit.net', href: 'https://mawaqit.net/' },
};

export type AttributionProps = { sources: AttributionSource[]; lang?: Lang };

export function Attribution({ sources, lang = 'ar' }: AttributionProps) {
  if (sources.length === 0) return null;
  return (
    <footer className="attribution" dir={dirFor(lang)}>
      <span>{translate(lang, 'shared.attribution.label')} </span>
      {sources.map((s, i) => (
        <span key={s}>
          {i > 0 && ' · '}
          <a href={SOURCES[s].href} target="_blank" rel="noopener noreferrer">
            {SOURCES[s].text}
          </a>
        </span>
      ))}
    </footer>
  );
}
