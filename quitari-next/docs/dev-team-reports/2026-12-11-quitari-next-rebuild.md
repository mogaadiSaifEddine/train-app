# Quitari (قِطَاري) rebuild — dev-team report, 2026-12-11

App: `C:\Users\abour\train-apps\quitari-next`. Nothing is committed or pushed; quitari-next has no git repo (create-next-app ran with `--disable-git`).

## Summary

Quitari is rebuilt as a Next.js 16 App Router app. It opens on the Trip planner and has four tabs (Trip, Live map, Crossing alert, Station board) plus a More page (radio, prayer, hidden debug menu). Arabic RTL is the default, with French as an option. The timetable (387 trains), 170 stations and 26 rail lines are extracted once from the original HTML into JSON and loaded on demand.

Rules kept: no writes to the original Supabase project; no goatcounter, APK or base64 media; no `alert()`; no autoplay; no Overpass at runtime. The browser calls only the app's own `/api/*` routes, which proxy SNCFT, Open-Meteo, Nominatim, radio-browser and mawaqit. Farhoum is out of scope.

## Tracks and rounds

- **T1 Foundation (3 rounds):** scaffold, extraction (`scripts/extract-data.py`, `scripts/js_literal.py`, no eval), `lib/data`, `lib/live`, `lib/server`, route handlers for SNCFT live, SNCFT details and weather, shared components (StationPicker, LiveBadge, Toast, Attribution), manifest, fonts, Arabic city names, README. Round 2 added the seven-digit train-number decode.
- **T2 Shell and Trip (2 rounds):** root layout with the `qlang` cookie, four-tab bottom nav with More link, disclaimer strip, `/about` with the verbatim legal text, trip planner (direct and one-change routes, day filter, next 5 rows, live or timetable badge, weather), `lib/trip`, i18n provider.
- **T3 Live map and Crossing alert (2 rounds):** `/map` with OSM and Esri layers, Layers panel, clustering, rail lines on demand, train cards, locate-me, place search via `/api/geocode`. `/alert` with a large status, Start and Silence, a 5-minute lead window, tone only after a tap, `lib/alert`.
- **T4 Station board and More (3 rounds):** `/board` (departures and arrivals, next 5), `/more` (radio with tap-to-play, prayer with a 503 "unavailable" path, debug menu opened by five taps). Round 3 fixed the /more footer covering the nav.
- **Integration (3 runs):** static checks, production build and start, first-load budget, nav flow, language, network, dialogs, audio, alert layout, map, search, font sizes, aria labels, screenshots, cleanup.

## Commands

- Unit tests: `npm run test:unit` (103 pass).
- Type check: `npx tsc --noEmit -p .` (exit 0).
- Lint: `npm run lint` (exit 0).
- Dev: `npx next dev -p 3000`.
- Production: `npx next build`, then `npx next start -p 3005`.
- Browser scripts: `BASE_URL=http://localhost:<port> node tests/trip/e2e/trip.e2e.cjs`, and likewise `tests/map/e2e/map.e2e.cjs`, `tests/alert/e2e/alert.e2e.cjs`, `tests/board/e2e/board.e2e.js`. Set `PLAYWRIGHT_MODULE` to a Playwright install (used: `C:/Users/abour/AppData/Local/npm-cache/_npx/420ff84f11983ee5/node_modules/playwright`).
- Data extraction: `python -I scripts/extract-data.py <original html> public/data`. The app needs only the outputs in `public/data` and `scripts/legal.json`.

## Bundle numbers (gzip, production build)

| Page | First load | HTML | CSS | JS | Fonts |
|---|---|---|---|---|---|
| `/` (trip) | 277.6 KB | 3.8 | 4.2 | 154.7 | 114.9 |
| `/map` | 324 KB | | 7.6 | 207.5 | 105.8 |
| `/alert` | 267.2 KB | | | | |
| `/board` | 266.6 KB | | | | |
| `/more` | 267.2 KB | 3.6 | 4.9 | 152.9 | 105.8 |

Data on demand: `/trip` 29.2 KB; `/map` 53 KB (adds rail lines, 23.8 KB). Total data about 62 KB gzipped. Original page: 24 MB.

## FEEDBACK.md (Quitari) items

1. Weight: pass (first load 277.6 KB).
2. Opens on the planner; short disclaimer: pass.
3. Four-tab bottom nav: pass.
4. Developer tools hidden behind five taps: pass.
5. Crossing alert on its own screen with large status: pass.
6. Clustering and 44 px markers with a one-element label: pass.
7. Full-height map with Layers button: pass.
8. Station search with grouped cities: pass, with the variant-label caveat.
9. Next 3 to 5 departures with live or timetable badge: pass.
10. No `alert()`, no autoplay: pass.
11. Text 14 px or more; labels on icon buttons: pass. French trip panel not fully audited.
12. Language choice with translated labels: mostly pass, with the variant-label caveat.
13. Own proxy for live data; in-app manifest: pass.

## Plan acceptance status

- T1.1–T1.18: pass, except variant labels remain French in the Arabic picker (partial).
- T2.1–T2.12: pass. T2.8: toast shows, but three toasts appear where two are expected (partial).
- T3.1–T3.13: pass. Wake lock untested; live-mode alerts unit-tested only.
- T4.1–T4.9: pass. Next's dev indicator overlaps the Board link in dev only.
- Integration 1–15: pass. Trip attribution leak check is weak because weather was mocked to fail on /trip.

## Unresolved items

1. Mawaqit returns 401 even on direct curl; prayer shows "unavailable". External blocker.
2. Variant labels ("Arrivée · Départ", "Bab Jedid", "Médina", "Med.V", "Sud", "Z.Ind", "1er arrêt", "2ème arrêt") stay French in the Arabic picker. Fix: `components/shared/StationPicker.tsx` (~line 183) plus a variant map.
3. Weather failure shows three toasts where two are expected (`components/trip/WeatherPanel.tsx`).
4. Layers buttons overlap the zoom control by 2 px on /map. Fix: move `.map-buttons` to about 180 px.
5. Mawaqit junk array `[1,"x"]` returns 404 `not_found` (cached 24 h) instead of 503.
6. Board shows raw "(AUT)" in an Arabic note (`trainNotes` in `components/board/BoardView.tsx`).
7. `components/map/map.css` has an unscoped `.attribution { position: absolute }`. /more overrides it now; proper fix is to scope it to `.map-page .attribution`.
8. Arabic city names are unreviewed transliterations (Depienne, Sidi M'Himech, Moknine Gribâa, Gobaa, Ben Bechir).
9. Ligne D/E has no polyline in the rail-line data.
10. Live matching: plain numbers and the seven-digit decode work (59 of 82 sampled records). L5, L6 and LTA trains match only when the stop check passes. TA/TM codes cannot be matched. The 5/76 case is rejected by the stop check.
11. Untested: wake lock; live-mode alerts beyond unit tests; map recentre after search; trip weather attribution on success.
12. Dev only: Next's dev indicator covers the Board link after client-side navigation. Optional fix: `devIndicators` position in `next.config.ts`.
13. Map attribution is a custom footer, not Leaflet's control. Tile hosts were stubbed in tests; live OSM and Esri tile loading has not been run.
14. Data licensing: reuse of the timetable and station data confirmed by the user. Attribution is in the README.
15. Nominatim needs a real contact in `QITARI_CONTACT`; default is "contact: not set".
16. Running `next dev` or `next build` with a custom `NEXT_DIST_DIR` re-adds include lines to `tsconfig.json`; remove them afterwards.

## Recommended next steps

- Fix items 2–7 in one short pass; they are small and visible.
- Decide the prayer data source (item 1).
- Have a native Arabic speaker review the city names (item 8).
- Run one live check of the crossing alert and the map against real SNCFT data during service hours.
