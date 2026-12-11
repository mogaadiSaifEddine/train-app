'use client';

import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import './map.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L, { type Map as LeafletMap } from 'leaflet';
import { CircleMarker, MapContainer, Marker, Polyline, TileLayer, ZoomControl, useMap } from 'react-leaflet';
import MarkerClusterGroup from 'react-leaflet-cluster';
import {
  displayName,
  groupStations,
  loadRailNetwork,
  loadStations,
  loadTimetable,
  type Station,
  type StationGroup,
  type Train,
} from '@/lib/data';
import { fillTemplate } from '@/lib/alert';
import { isTrainLiveConfirmed, useLiveTrains } from '@/lib/live';
import { dirFor, translate } from '@/lib/i18n';
import { Attribution, type AttributionSource } from '@/components/shared/Attribution';
import { LiveBadge } from '@/components/shared/LiveBadge';
import { useToast } from '@/components/shared/Toast';
import { useLang } from '@/lib/i18n/context';
import { RailRouter, type LatLon, type RailNetwork } from '@/lib/rail';
import { activeTrains, type ActiveTrain } from './activeTrains';

// Tile servers. Only browsers call them. Tests stub them with page.route.
export const OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
export const ESRI_TILE_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';

export const TUNISIA_CENTER: [number, number] = [34.0, 9.6];
export const TUNISIA_ZOOM = 7;
const SEARCH_DEBOUNCE_MS = 500;
/** How often the map recomputes train positions. */
const CLOCK_TICK_MS = 5000;
const TRAIN_Z_OFFSET = 10000;

type Layers = { satellite: boolean; stations: boolean; trains: boolean; rails: boolean };
type GeoResult = { display_name: string; lat: number; lon: number };
type SearchState = 'idle' | 'loading' | 'done' | 'error';

const DEFAULT_LAYERS: Layers = { satellite: false, stations: true, trains: true, rails: true };

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

// Icons are cached by their HTML so a 5-second refresh does not recreate 400 DOM icons.
const iconCache = new Map<string, L.DivIcon>();
function cachedIcon(className: string, html: string, size: number): L.DivIcon {
  const key = `${className}|${html}`;
  let icon = iconCache.get(key);
  if (!icon) {
    icon = L.divIcon({ className, html, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
    iconCache.set(key, icon);
  }
  return icon;
}

function MapBridge({ onReady }: { onReady: (map: LeafletMap) => void }) {
  const map = useMap();
  useEffect(() => {
    onReady(map);
  }, [map, onReady]);
  return null;
}

/** Map screen. Language and the toast region come from the root layout providers. */
export default function MapView() {
  return <MapScreen />;
}

function MapScreen() {
  const { lang } = useLang();
  const t = useCallback((key: string, vars?: Record<string, string | number>) => fillTemplate(translate(lang, key), vars ?? {}), [lang]);
  const toast = useToast();
  const mapRef = useRef<LeafletMap | null>(null);
  const onMapReady = useCallback((map: LeafletMap) => {
    mapRef.current = map;
  }, []);

  const [stations, setStations] = useState<Station[]>([]);
  const [trains, setTrains] = useState<Train[]>([]);
  const [rail, setRail] = useState<RailNetwork | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [now, setNow] = useState<Date>(() => new Date());
  const live = useLiveTrains();

  const [layers, setLayers] = useState<Layers>(DEFAULT_LAYERS);
  const [layersOpen, setLayersOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [userPos, setUserPos] = useState<[number, number] | null>(null);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeoResult[]>([]);
  const [searchState, setSearchState] = useState<SearchState>('idle');

  // Schedule data and the rail network load when /map opens, never on other pages.
  useEffect(() => {
    let cancelled = false;
    Promise.all([loadStations(), loadTimetable()])
      .then(([st, tt]) => {
        if (cancelled) return;
        setStations(st);
        setTrains(tt);
        setLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    loadRailNetwork()
      .then((net) => {
        if (!cancelled) setRail(net);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), CLOCK_TICK_MS);
    return () => clearInterval(id);
  }, []);

  // Debounced place search. Each keystroke aborts the previous request.
  useEffect(() => {
    const q = query.trim();
    if (!q) return; // Clearing the query resets results in the change handler.
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`, { signal: controller.signal });
        if (!res.ok) throw new Error(`geocode ${res.status}`);
        const data = (await res.json()) as GeoResult[];
        setResults(data);
        setSearchState('done');
      } catch {
        if (controller.signal.aborted) return;
        setResults([]);
        setSearchState('error');
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const groups: StationGroup[] = useMemo(() => groupStations(stations), [stations]);
  const stationCoords = useMemo(() => {
    const m = new Map<string, [number, number]>();
    for (const s of stations) m.set(s.name, [s.lat, s.lon]);
    return m;
  }, [stations]);

  // Router for moving trains along the track; built once when the network arrives.
  const router = useMemo(() => (rail ? new RailRouter(rail) : null), [rail]);
  // Main-line tracks only, as one multi-polyline.
  const railPaths = useMemo<LatLon[][]>(() => (rail ? rail.ways.map((w) => w.map((i) => rail.nodes[i])) : []), [rail]);

  const active: ActiveTrain[] = useMemo(
    () => activeTrains(trains, live.trains, live.fresh, now, stationCoords, router),
    [trains, live.trains, live.fresh, now, stationCoords, router],
  );
  const selected = active.find((a) => a.train.id === selectedId) ?? null;

  const flyTo = useCallback((lat: number, lon: number) => {
    mapRef.current?.setView([lat, lon], 14);
  }, []);

  function locateMe() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      toast.show(t('map.locate.denied'), 'error');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const here: [number, number] = [pos.coords.latitude, pos.coords.longitude];
        setUserPos(here);
        flyTo(here[0], here[1]);
      },
      () => toast.show(t('map.locate.denied'), 'error'),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  }

  function toggleLayer(key: keyof Layers) {
    setLayers((l) => ({ ...l, [key]: !l[key] }));
  }

  const cityName = (g: StationGroup) => displayName(g.city, lang);
  // The track lines are OpenStreetMap data, so OSM is credited on the satellite layer too.
  const sourceList: AttributionSource[] = layers.satellite ? ['esri', 'osm'] : ['osm'];
  const liveBadgeState = selected && isTrainLiveConfirmed(selected.train, live.trains, live.fresh) ? 'live' : 'timetable';

  return (
    <div className="map-page" dir={dirFor(lang)}>
      <MapContainer
        center={TUNISIA_CENTER}
        zoom={TUNISIA_ZOOM}
        className="map-canvas"
        attributionControl={false}
        zoomControl={false}
      >
        <ZoomControl position="topright" zoomInTitle={t('map.zoomInTitle')} zoomOutTitle={t('map.zoomOutTitle')} />
        <MapBridge onReady={onMapReady} />
        <TileLayer key={layers.satellite ? 'esri' : 'osm'} url={layers.satellite ? ESRI_TILE_URL : OSM_TILE_URL} maxZoom={19} />

        {layers.rails && railPaths.length > 0 && (
          <Polyline positions={railPaths} pathOptions={{ color: '#f2c14e', weight: 3, opacity: 0.8 }} interactive={false} />
        )}

        {layers.stations && (
          <MarkerClusterGroup chunkedLoading>
            {groups.map((g) => (
              <Marker
                key={g.id}
                position={[g.lat, g.lon]}
                icon={cachedIcon('station-dot', '', 14)}
                title={cityName(g)}
                alt={cityName(g)}
              />
            ))}
          </MarkerClusterGroup>
        )}

        {layers.trains && (
          <MarkerClusterGroup chunkedLoading>
            {active.map((a) => {
              const label = a.train.number;
              const html = `<span class="train-marker" role="button" tabindex="0" aria-label="${escapeHtml(
                t('map.train.aria', { number: label }),
              )}"><span aria-hidden="true">🚆</span><span class="train-marker__num">${escapeHtml(label)}</span></span>`;
              return (
                <Marker
                  key={a.train.id}
                  position={a.position}
                  icon={cachedIcon('train-marker-wrap', html, 44)}
                  eventHandlers={{ click: () => setSelectedId(a.train.id) }}
                  // Train markers draw above station clusters so a tap on a train reaches the train.
                  zIndexOffset={TRAIN_Z_OFFSET}
                  title={t('map.train.aria', { number: label })}
                />
              );
            })}
          </MarkerClusterGroup>
        )}

        {userPos && <CircleMarker center={userPos} radius={8} pathOptions={{ color: '#ffffff', fillColor: '#2f7de1', fillOpacity: 1, weight: 2 }} />}
      </MapContainer>

      <div className="map-search">
        <label htmlFor="map-search-input" className="visually-hidden">
          {t('map.search.label')}
        </label>
        <div className="map-search__row">
          <input
            id="map-search-input"
            type="search"
            value={query}
            placeholder={t('map.search.placeholder')}
            onChange={(e) => {
              setQuery(e.target.value);
              if (e.target.value.trim()) {
                setSearchState('loading');
              } else {
                setResults([]);
                setSearchState('idle');
              }
            }}
            autoComplete="off"
            className="map-search__input"
          />
          {query && (
            <button
              type="button"
              className="map-search__clear"
              aria-label={t('map.search.clear')}
              onClick={() => {
                setQuery('');
                setResults([]);
                setSearchState('idle');
              }}
            >
              ×
            </button>
          )}
        </div>
        {query.trim() && (
          <div className="map-search__results" aria-live="polite">
            {searchState === 'loading' && <p className="map-note">{t('map.search.searching')}</p>}
            {searchState === 'error' && <p className="map-note map-note--error">{t('map.search.error')}</p>}
            {searchState === 'done' && results.length === 0 && <p className="map-note">{t('map.search.noResults')}</p>}
            {searchState === 'done' && results.length > 0 && (
              <ul aria-label={t('map.search.results')} className="map-search__list">
                {results.map((r) => (
                  <li key={`${r.lat},${r.lon},${r.display_name}`}>
                    <button
                      type="button"
                      className="map-search__result"
                      onClick={() => {
                        flyTo(r.lat, r.lon);
                        setQuery('');
                        setResults([]);
                        setSearchState('idle');
                      }}
                    >
                      {r.display_name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="map-buttons">
        <button
          type="button"
          className="map-fab"
          aria-expanded={layersOpen}
          aria-controls="map-layers-panel"
          onClick={() => setLayersOpen((o) => !o)}
        >
          {t('map.layers.open')}
        </button>
        <button type="button" className="map-fab" onClick={locateMe}>
          {t('map.locate')}
        </button>
      </div>

      {layersOpen && (
        <div id="map-layers-panel" className="map-layers" role="group" aria-label={t('map.layers.title')}>
          <div className="map-layers__head">
            <span>{t('map.layers.title')}</span>
            <button type="button" className="map-layers__close" aria-label={t('map.layers.close')} onClick={() => setLayersOpen(false)}>
              ×
            </button>
          </div>
          {(
            [
              ['satellite', 'map.layers.satellite'],
              ['stations', 'map.layers.stations'],
              ['trains', 'map.layers.trains'],
              ['rails', 'map.layers.rails'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="map-layers__item">
              <input type="checkbox" checked={layers[key]} onChange={() => toggleLayer(key)} />
              <span>{t(label)}</span>
            </label>
          ))}
        </div>
      )}

      <div className="map-status" role="status">
        {!loaded && !loadError && <span>{t('map.loading')}</span>}
        {loadError && <span className="map-note--error">{t('map.loadError')}</span>}
        {loaded && (
          <>
            <LiveBadge state={live.fresh ? 'live' : 'timetable'} lang={lang} />
            {!live.fresh && <span>{t('map.status.stale')}</span>}
            <span>{t('map.status.count', { count: active.length })}</span>
          </>
        )}
      </div>

      {selected && (
        <section className="train-card" aria-labelledby="train-card-title">
          <div className="train-card__head">
            <h2 id="train-card-title" className="train-card__title">
              {t('map.trainCard.title', { number: selected.train.number })}
            </h2>
            <button type="button" className="map-layers__close" aria-label={t('map.trainCard.close')} onClick={() => setSelectedId(null)}>
              ×
            </button>
          </div>
          <p className="train-card__line">
            {t('map.trainCard.route', {
              from: displayName(selected.train.stops[0]?.station ?? '', lang),
              to: displayName(selected.train.stops[selected.train.stops.length - 1]?.station ?? '', lang),
            })}
          </p>
          <p className="train-card__line">
            {t('map.trainCard.between', { from: displayName(selected.from.station, lang), to: displayName(selected.to.station, lang) })}
          </p>
          <p className="train-card__line">
            {live.fresh && selected.delayMin !== null
              ? t('map.trainCard.delay', { minutes: selected.delayMin })
              : t('map.trainCard.noDelay')}
          </p>
          <LiveBadge state={liveBadgeState} lang={lang} />
        </section>
      )}

      <Attribution sources={sourceList} lang={lang} />
    </div>
  );
}
