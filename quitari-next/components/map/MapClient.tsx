'use client';

import dynamic from 'next/dynamic';
import { useLang } from '@/lib/i18n/context';
import { dirFor, translate } from '@/lib/i18n';

// Leaflet touches `window` at import time, so the map is loaded only in the browser.
const MapView = dynamic(() => import('./MapView'), {
  ssr: false,
  loading: () => <MapLoading />,
});

function MapLoading() {
  const { lang } = useLang();
  return (
    <div className="map-loading" dir={dirFor(lang)} role="status">
      {translate(lang, 'map.loading')}
    </div>
  );
}

/** Client entry for /map. The page itself is a server component, so the dynamic import lives here. */
export function MapClient() {
  return <MapView />;
}
