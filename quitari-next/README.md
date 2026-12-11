# Quitari (قِطَاري) — Next.js app

Trains in Tunisia: timetables, live SNCFT positions, a map of lines and stations, trip search, and crossing alerts. This README covers the foundation track: scaffolding, extracted data, server proxies, and shared components.

## Run it

```bash
npm install
npm run dev                                   # http://localhost:3000
NEXT_DIST_DIR=.next-t1 npx next dev -p 3001   # per-track dev server
npm run build                                 # production build
npm run test:unit                             # unit tests (node:test via tsx)
npm run lint
```

Each track uses its own build directory through `NEXT_DIST_DIR=.next-tN`. `.next-*` is in `.gitignore`.

The dev harness at `/dev-harness` shows the shared components. It returns 404 in production builds.

## Extract the data

`public/data/` is generated from the original single-file HTML. The HTML is read as data and is never executed.

```bash
python -I scripts/extract-data.py <path-to-quitari.html> public/data
# or: npm run extract:data -- <path-to-quitari.html> public/data
```

`scripts/extract-data.py` slices four JavaScript literals by byte offset (checked at run time) and parses them with the hand-written tokenizer in `scripts/js_literal.py`. The train generator (`genLine`, the Gobaa table, and literal `list.push` rows) is reproduced by reading its arguments and applying the same rules in Python. Nothing is evaluated.

| File | Content | Raw | Gzip |
| --- | --- | --- | --- |
| `public/data/stations.json` | 170 station keys, city and variant split | 22.5 KB | 3.5 KB |
| `public/data/timetable.json` | 387 trains with stops | 400.5 KB | 28.8 KB |
| `public/data/rail-lines.json` | 26 polylines from the original, no longer used by the map | 160.6 KB | 26.3 KB |
| `public/data/rail-network.json` | OSM track: 11,946 points, 1,108 main-line and 2,026 service ways (built by `npm run build:rail`) | 318 KB | 113 KB |
| `public/data/meta.json` | counts, decisions, flags, byte offsets | 16 KB | 3.3 KB |

Total gzipped data is about 150 KB (the rail network loads on /map only), far under the 1 MB target. Sizes were measured with `gzip -c file | wc -c`.

### Track and station positions

The original rail lines were too coarse to put trains on (half the segments are over 300 m long, some are 16 km straight chords) and many station coordinates were kilometres off. `npm run build:rail` (`scripts/build-rail.ts`) replaces both with OpenStreetMap data, see `scripts/osm/README.md`:

- The map draws the OSM main-line track. Trains move along the shortest track route between their two stops (`lib/rail`), so they are always on the railway.
- Every station is on the track. 138 take the position of the OSM station with the same name; 27 keep their old position moved onto the track, checked against the route between their timetable neighbours; 5 are placed on that route by scheduled time. `pos` in stations.json says which. Run it again after `extract-data.py`.

Excluded on purpose: the Supabase and goatcounter snippets, the APK and video blobs, the unified HTML copy, the iOS install helper, and the audio patch.

### Live train-number mapping

SNCFT live codes of seven digits are decoded as AABBCCC: line AA (omitted when AA is "00"), then BB and CCC, so `0005076` gives `5/76` and `0512079` gives `5-12/79`. This rule is inferred from 13 live samples, not from any SNCFT documentation. The "AA is 00 means no prefix" part rests on 6 of those samples. In the samples, 12 of 13 agree on both number and stop. The `0005076` sample (5/76) has a number match but a station mismatch, so live data stays off for it. TA and TM codes (for example `00TA014`) are not decoded and cannot be matched, because the timetable has no TA entries. Coverage of TA and TM trains is therefore not claimed. The stop-station check in `matchingRecords` is the safety second key: a number match alone never produces a live delay or confirmation.

### Counts and discrepancies

- **Stations:** 170 keys, not 149. The extra keys are spelling aliases (SNCFT Live names). Ten keys share coordinates with another key, so there are 160 distinct coordinate pairs.
- **Trains:** 387, which matches FEEDBACK. 41 come from the `TRAINS_DATA` literal and 346 from the inline generator.
- **Rail codes 22, 3 and 8** each appear twice. The pairs are separate branches, not copies (L 22 and L 3 join end to start; the two L 8 entries start at different points). Each keeps its own id (`22-1`, `22-2`, and so on).
- **Approximate coordinates:** 131 stations are flagged `approx: true`, from source comments about interpolated, approximate, or to-be-corrected coordinates. The Google Places group (for example Erriadh, Bir El Bey, Sousse Bab Jedid) is listed in `meta.json` with reason `google-places`. `La Faculté` is kept exact, as its source comment says.
- **Unknown stops:** none. Every stop name in the timetable is a `STATIONS` key.

## Live and timetable logic

`lib/live/index.ts` holds the pure core: freshness (90 s), matching a live record to a train by number and stop, delay expiry (last stop + delay + 10 min, Tunis time), position by interpolation with the clock shifted by the delay, and snapping to track within 3,000 m. `useLiveTrains()` polls `/api/sncft/live` every 30 s, pauses while the page is hidden, and keeps the last good data when offline.

Schedules use Tunis local time (`Africa/Tunis`, UTC+1, no DST).

## Server routes

All routes are dynamic and never run at build time.

| Route | Upstream | Notes |
| --- | --- | --- |
| `GET /api/sncft/live` | SNCFT `proxy.php` | 8 s timeout, `Cache-Control: s-maxage=20`, 502 `{error}` on failure |
| `GET /api/sncft/details?id=<digits>` | SNCFT `details.php` | 400 on a non-digit id, 502 on failure |
| `GET /api/weather?lat=&lon=` | Open-Meteo | coordinates rounded to 2 decimals, 10 min cache, 400 on bad input |

Helpers are in `lib/server/`: `throttle.ts` (single queue, 1100 ms default gap), `cache.ts` (TTL map with a size limit), `upstream.ts`, `sncft.ts`, and `weather.ts`. Nominatim, radio and prayer routes belong to other tracks and reuse the same throttle and cache.

### Route check results (2026-12-11)

- **SNCFT live:** one real call returned HTTP 200 with a JSON array of 82 records. Fields include `num`, `curFr`, `nextFr`, `delay`, `status`, and `id`. Station names are uppercase French. `num` is zero-padded (for example `0005076`), and some values are plain (`185`) or suffixed (`00TA014`). See the open issue below.
- **SNCFT details:** one real call, using a live `id`, returned HTTP 200 with a per-stop array (`LOC_NAME`, `ANAME`, `PLAN_*`, `ACTUAL_*`, `FORECAST_ARRIVAL`). `ANAME` holds Arabic station names, which the timetable does not have.
- **Open-Meteo:** one real call through `/api/weather` returned HTTP 200 with `temperature_c`, `humidity`, `time`, and the attribution.
- **Validation:** `details?id=abc` and `weather?lat=zz` both return 400. These were checked locally, with no upstream call.

Real upstream calls were capped at 2 SNCFT and 1 Open-Meteo.

## Attribution and policies

- Map data: © OpenStreetMap contributors. Follow the OSM tile usage policy (identify the app, cache sensibly, no bulk downloads).
- Satellite imagery: © Esri.
- Weather: Open-Meteo, CC BY 4.0. Show the attribution wherever weather appears.
- Prayer times: mawaqit.net, called server-side only.
- Radio: radio-browser.info.
- Live train data: SNCFT (sncft.com.tn). Information only, not a safety-grade source.
- Nominatim (geocoding): at most one request per second, a descriptive User-Agent (`Quitari/1.0 (<contact>)`, set from `QITARI_CONTACT`), and no bulk use.

The `Attribution` component takes the list of sources that a screen actually uses.

## Provenance caveats

- The timetable and station data come from the source HTML as written by its author. Verify it against the current SNCFT timetable before relying on it.
- Coordinates flagged `approx` are interpolated or from Google Places. Correct them at the source.
- `lib/data/cityNames.ar.ts` holds Arabic city names drafted for about 40 cities. They are marked "to review" until a native speaker checks them.
- Seven trains have a day note the parser does not recognise (for example `(nuit)`, `(AUT)`, `(express)`, `(lun/mer/ven)`). Their `days` is `unknown`, and `dayNote` keeps the code.

## Open issues

- **Live train numbers do not match timetable numbers.** Live `num` values are 7-digit codes such as `0005076` (for `5/76`) and `0512079` (for `5-12/79`). `trainNumberMatches` matches only plain numbers such as `185`, so L5, L6 and LTA trains are not matched. A mapping from live codes to timetable numbers is needed before live alerts work for those lines. The original page used the same comparison rule and had the same limitation.
- **Ligne D/E** has no polyline in `RAIL_LINES`, so those trains have no drawn route.
- **Duplicate-code rail lines** were classed as branches from their endpoints and the SNCFT ids. The map has not been checked visually.
- **Arabic station names** are missing from the timetable. The SNCFT details feed (`ANAME`) could fill them in.

## Structure

- `app/`: layout stub, home stub, `manifest.ts`, dev harness, and API routes. The shell track replaces the layout and home page.
- `lib/data/`: loaders, grouping, search, train-number and day rules, Arabic city names.
- `lib/live/`: live core and `useLiveTrains()`.
- `lib/server/`: throttle, cache, upstream helpers, SNCFT and weather helpers.
- `lib/i18n/`: message dictionaries (`common` holds the shared keys) and `translate(lang, key)`.
- `components/shared/`: `StationPicker`, `LiveBadge`, `Toast`, `Attribution`.
- `scripts/`: extraction script and tokenizer.
- `tests/data/unit/`, `tests/live/unit/`: unit tests.
