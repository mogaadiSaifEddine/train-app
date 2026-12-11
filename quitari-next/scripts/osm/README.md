# OpenStreetMap rail data

`tn-rail.json` is one Overpass export of Tunisia's railway tracks and station nodes, taken on
2026-12-11. Data © OpenStreetMap contributors, ODbL (https://www.openstreetmap.org/copyright).
The app never calls Overpass; `scripts/build-rail.ts` turns this file into
`public/data/rail-network.json` and moves every station in `public/data/stations.json` onto the track.

`stations.extracted.json` holds the station coordinates as `scripts/extract-data.py` produced them,
before they were moved. `build-rail.ts` reads them from here on every run.

## Refresh

```sh
Q='[out:json][timeout:180];area["ISO3166-1"="TN"][admin_level=2]->.tn;(way["railway"~"^(rail|narrow_gauge|light_rail)$"](area.tn);node["railway"~"^(station|halt|stop)$"](area.tn);node["public_transport"="station"]["train"="yes"](area.tn););out body geom;'
curl -s -A 'quitari-next-build/1.0' --data-urlencode "data=$Q" https://overpass-api.de/api/interpreter -o scripts/osm/tn-rail.json
npm run build:rail
```

`build:rail` prints the station positions by source, stations moved more than 1 km, any station
more than 5 m from the track, and any pair of consecutive timetable stops whose track route is far
longer than the straight line. The same lists go into `public/data/meta.json` under `railNetwork`.
