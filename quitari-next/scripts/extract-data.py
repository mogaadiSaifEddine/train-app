#!/usr/bin/env python3
"""Extract timetable, station, and rail data from the original Quitari HTML.

Usage:  python -I scripts/extract-data.py <path-to-quitari.html> public/data

The HTML is untrusted data. It is read as bytes, sliced at known literal
positions, and parsed with a hand-written tokenizer (js_literal.py). Nothing in
the page is executed. The generated train block (`.concat((function(){...})())`)
is reproduced by reading its literal arguments and applying the same rules in
Python: `genLine`, the Gobaa `forEach` table, and literal `list.push({...})` rows.

Left out on purpose: the Supabase and goatcounter snippets, the APK and video
blobs, the unified HTML copy, the iOS helper, and the audio patch.
"""
from __future__ import annotations

import gzip
import json
import os
import re
import sys
import unicodedata
from collections import Counter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from js_literal import LiteralError, match_end, parse_literal  # noqa: E402

EXPECTED_HTML_BYTES = 24078360

# Byte offsets of each literal in the source HTML (checked at run time).
OFFSETS = {
    "SNCFT_OFFICIAL_TRACKS": 15462569,
    "STATIONS": 15562929,
    "TRAINS_DATA": 15571530,
    "RAIL_LINES": 19849344,
}

# Section comments inside TRAINS_DATA ("// ---------- ... ----------") to family.
FAMILY_BY_COMMENT = [
    (r"^L5\b", "L5"),
    (r"^L6\b", "L6"),
    (r"^LTA\b", "LTA"),
    (r"^Bizerte\b", "Bizerte"),
    (r"^Banlieue Tunis", "Banlieue Nabeul"),
    (r"^Ligne Erriadh", "Erriadh"),
    (r"^Métro du Sahel", "Metro du Sahel"),
]
# Generated trains: the id prefix decides the family.
FAMILY_BY_PREFIX = {
    "w-tD": "Ligne D/E",
    "w-tE": "Ligne D/E",
    "w-tR": "Erriadh",
    "w-tS": "Metro du Sahel",
}

# A station name ending with one of these words is split into city + variant.
VARIANT_SUFFIXES = ["Arrivée", "Départ", "Bab Jedid", "Médina", "Med.V", "Sud", "Z.Ind", "1er arrêt", "2ème arrêt"]

APPROX_WORDS = ("approximativ", "interpol", "à corriger")
EXACT_WORDS = ("exacte", "fournies par l'utilisateur")
GOOGLE_WORD = "google places"
# The source comment before "La Faculté" says its coordinates were given exactly by the
# user, while the following section comment says "other stops" are interpolated.
EXACT_OVERRIDES = {"La Faculté": "source comment: triangle station, exact coordinates supplied by the user"}


def load_literal(text: str, name: str) -> tuple[int, int, str]:
    """Locate `const NAME = ` and return (start, end_inclusive, literal_text)."""
    anchor = f"const {name} = "
    idx = text.index(anchor)
    byte_offset = len(text[:idx].encode("utf-8"))
    if byte_offset != OFFSETS[name]:
        raise SystemExit(f"{name}: expected byte offset {OFFSETS[name]}, found {byte_offset}")
    start = idx + len(anchor)
    end = match_end(text, start)
    return start, end, text[start : end + 1]


def strip_accents(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def split_station(name: str) -> tuple[str, str]:
    for suffix in VARIANT_SUFFIXES:
        if name.endswith(" " + suffix):
            return name[: -len(suffix) - 1].strip(), suffix
    return name.strip(), ""


def parse_time(raw: str) -> str:
    m = re.fullmatch(r"\s*(\d{1,2}):(\d{2})\s*", raw)
    if not m:
        raise ValueError(f"bad time {raw!r}")
    return f"{int(m.group(1)):02d}:{m.group(2)}"


def parse_days(name: str) -> str:
    """Calendar from the parentheses in a train name (mirrors lib/data parseDays)."""
    groups = [strip_accents(g).lower() for g in re.findall(r"\(([^)]*)\)", name)]
    if not groups:
        return "daily"
    if any("sauf dim" in g for g in groups):
        return "except_sun_holidays"
    if any(g.strip() in ("dim. et fetes", "dim et fetes") for g in groups):
        return "sun"
    if any("lun. au ven" in g or "lun au ven" in g for g in groups):
        return "weekdays"
    return "unknown"


def gen_add_min(hhmm: str, minutes: int) -> str:
    h, m = (int(x) for x in hhmm.split(":"))
    total = (h * 60 + m + minutes) % 1440
    return f"{total // 60:02d}:{total % 60:02d}"


def generated_trains(text: str, end: int) -> tuple[list[dict], dict]:
    """Reproduce the `.concat((function(){...})())` generator without running it."""
    concat_at = text.index(".concat((function(){", end)
    open_paren = text.index("(", concat_at + len(".concat"))
    close_paren = match_end(text, open_paren)
    region = text[open_paren : close_paren + 1]
    stats: Counter = Counter()
    produced: list[tuple[int, dict]] = []

    # Named arrays used by the calls below.
    arrays: dict[str, list] = {}
    for m in re.finditer(r"const (\w+) = \[", region):
        bracket = m.end() - 1
        arrays[m.group(1)] = parse_literal(region[bracket : match_end(region, bracket) + 1])[0]

    # Plain list.push({...}) rows whose fields are literals. Rows built from
    # variables (inside genLine and the Gobaa loop) fail to parse and are skipped.
    for m in re.finditer(r"list\.push\(\{", region):
        brace = m.end() - 1
        try:
            obj, _, _ = parse_literal(region[brace : match_end(region, brace) + 1])
        except LiteralError:
            stats["push_not_literal_skipped"] += 1
            continue
        produced.append((m.start(), obj))
        stats["push_literal"] += 1

    # Gobaa table: each row is [num, t0, t1, ...] zipped with the station list.
    for m in re.finditer(r"gobaaToTunisRows\.forEach\(", region):
        stations = arrays["gobaaToTunisStations"]
        for row in arrays["gobaaToTunisRows"]:
            num, times = row[0], row[1:]
            stops = ", ".join(f"{s}@{parse_time(times[j])}" for j, s in enumerate(stations))
            produced.append((m.start(), {"id": f"w-tD{num}", "name": f"{num} — Gobaa Ville → Tunis", "stopsText": stops}))
            stats["gobaa_rows"] += 1

    # genLine(prefix, dirLabel, first, step, departures, stations, offsets)
    for m in re.finditer(r"(?<!function )\bgenLine\(", region):
        paren = m.end() - 1
        args = parse_literal("[" + region[paren + 1 : match_end(region, paren)] + "]")[0]
        prefix, dir_label, first, step, departures, stations, offsets = args
        for i, dep in enumerate(departures):
            num = first + i * step
            stops = ", ".join(f"{s}@{gen_add_min(dep, offsets[j])}" for j, s in enumerate(stations))
            produced.append((m.start(), {"id": f"{prefix}{num}", "name": f"{num} — {dir_label}", "stopsText": stops}))
            stats["genLine_trains"] += 1
        stats["genLine_calls"] += 1

    if re.search(r"(?<!function )\bgenLineExplicit\(", region):
        raise SystemExit("genLineExplicit is called by the generator; add a handler before extracting")

    produced.sort(key=lambda item: item[0])
    return [obj for _, obj in produced], dict(stats)


def to_train(obj: dict, family: str) -> dict:
    name = obj["name"]
    number = name.split(" — ", 1)[0].strip()
    stops = []
    for chunk in obj["stopsText"].split(","):
        chunk = chunk.strip()
        if not chunk:
            continue
        station, _, time = chunk.rpartition("@")
        stops.append({"station": station.strip(), "time": parse_time(time)})
    day_note = " ".join(f"({g})" for g in re.findall(r"\(([^)]*)\)", name))
    return {
        "id": obj["id"],
        "number": number,
        "name": name,
        "family": family,
        "days": parse_days(name),
        "dayNote": day_note,
        "stops": stops,
    }


def build_trains(text: str) -> tuple[list[dict], dict]:
    start, end, body = load_literal(text, "TRAINS_DATA")
    literal, comments, positions = parse_literal(body)
    if len(literal) != 41:
        print(f"warning: TRAINS_DATA literal has {len(literal)} entries (expected 41)", file=sys.stderr)

    section_marks: list[tuple[int, str]] = []
    for idx, c in comments:
        if c.startswith("----------"):
            label = c.strip("- ").strip()
            for pattern, family in FAMILY_BY_COMMENT:
                if re.search(pattern, label):
                    section_marks.append((idx, family))
                    break

    trains = []
    for obj, pos in zip(literal, positions):
        family = "unknown"
        for idx, fam in section_marks:
            if idx < pos:
                family = fam
        trains.append(to_train(obj, family))

    generated, gen_stats = generated_trains(text, end)
    for obj in generated:
        prefix = next((p for p in FAMILY_BY_PREFIX if obj["id"].startswith(p)), None)
        trains.append(to_train(obj, FAMILY_BY_PREFIX.get(prefix, "unknown")))

    stats = dict(gen_stats)
    stats.update({"literal_entries": len(literal), "generated_entries": len(generated)})
    return trains, stats


def build_stations(text: str) -> tuple[list[dict], dict]:
    _, _, body = load_literal(text, "STATIONS")
    raw, comments, positions = parse_literal(body)
    if len(raw) != 170:
        print(f"warning: STATIONS has {len(raw)} keys (expected 170)", file=sys.stderr)

    # Walk the comments in source order; each key takes the state in force at its position.
    keys_sorted = sorted(positions.items(), key=lambda kv: kv[1])
    comments_sorted = sorted(comments)
    approx, google = False, False
    key_state: dict[str, tuple[bool, bool]] = {}
    ci = 0
    for key, pos in keys_sorted:
        while ci < len(comments_sorted) and comments_sorted[ci][0] < pos:
            lc = comments_sorted[ci][1].lower()
            if GOOGLE_WORD in lc:
                google, approx = True, True
            elif any(w in lc for w in EXACT_WORDS):
                google, approx = False, False
            elif any(w in lc for w in APPROX_WORDS):
                approx = True
            ci += 1
        key_state[key] = (approx, google)

    stations: list[dict] = []
    first_key_by_coord: dict[tuple, str] = {}
    flagged = []
    for key, _ in keys_sorted:
        lat, lon = raw[key]
        is_approx, is_google = key_state[key]
        if key in EXACT_OVERRIDES:
            is_approx, is_google = False, False
        if (lat, lon) in first_key_by_coord:
            # Spelling alias or shared coordinates: inherit the flag of the first key.
            first = first_key_by_coord[(lat, lon)]
            is_approx = next(s["approx"] for s in stations if s["name"] == first)
            is_google = False
        else:
            first_key_by_coord[(lat, lon)] = key
        city, variant = split_station(key)
        stations.append({"name": key, "city": city, "variant": variant, "lat": lat, "lon": lon, "approx": is_approx})
        if is_google:
            flagged.append({"name": key, "reason": "google-places"})
        elif is_approx:
            flagged.append({"name": key, "reason": "approximate-section"})
    return stations, {"keys": len(raw), "approx": sum(1 for s in stations if s["approx"]), "flagged": flagged}


def build_rail_lines(text: str) -> tuple[list[dict], dict]:
    _, _, body = load_literal(text, "RAIL_LINES")
    raw, _, _ = parse_literal(body)
    codes = Counter(str(x["code"]) for x in raw)
    seen: Counter = Counter()
    lines, decisions = [], []
    for item in raw:
        code = str(item["code"])
        pts = [[p[0], p[1]] for p in item["pts"]]
        line_id = code
        if codes[code] > 1:
            seen[code] += 1
            line_id = f"{code}-{seen[code]}"
            decisions.append(
                {
                    "code": code,
                    "id": line_id,
                    "decision": "separate-branch",
                    "startPoint": pts[0],
                    "endPoint": pts[-1],
                    "points": len(pts),
                    "sncftOfficialId": f"sncft_{code}_{seen[code] - 1}",
                }
            )
        lines.append({"id": line_id, "name": item["name"], "pts": pts})
    return lines, {"lines": len(lines), "points": sum(len(l["pts"]) for l in lines), "duplicateCodes": decisions}


def build_sncft(text: str) -> list[dict]:
    _, _, body = load_literal(text, "SNCFT_OFFICIAL_TRACKS")
    raw, _, _ = parse_literal(body)
    if len(raw) != 26:
        print(f"warning: SNCFT_OFFICIAL_TRACKS has {len(raw)} entries (expected 26)", file=sys.stderr)
    return raw


def write_json(path: str, data) -> None:
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)
        fh.write("\n")


def gzip_size(path: str) -> int:
    with open(path, "rb") as fh:
        return len(gzip.compress(fh.read(), compresslevel=9))


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit("usage: python -I scripts/extract-data.py <quitari.html> <out-dir>")
    html_path, out_dir = sys.argv[1], sys.argv[2]
    raw_bytes = open(html_path, "rb").read()
    if len(raw_bytes) != EXPECTED_HTML_BYTES:
        print(f"warning: HTML is {len(raw_bytes)} bytes, expected {EXPECTED_HTML_BYTES}", file=sys.stderr)
    text = raw_bytes.decode("utf-8")
    os.makedirs(out_dir, exist_ok=True)

    sncft = build_sncft(text)
    stations, station_stats = build_stations(text)
    trains, train_stats = build_trains(text)
    rail_lines, rail_stats = build_rail_lines(text)

    station_names = {s["name"] for s in stations}
    unknown: Counter = Counter()
    for t in trains:
        for stop in t["stops"]:
            if stop["station"] not in station_names:
                unknown[stop["station"]] += 1
    duplicate_ids = [k for k, v in Counter(t["id"] for t in trains).items() if v > 1]
    if duplicate_ids:
        raise SystemExit(f"duplicate train ids: {duplicate_ids[:5]}")

    # Alias check: stations that share coordinates with an earlier station.
    alias_count = len(stations) - len({(s["lat"], s["lon"]) for s in stations})

    files = {
        "stations.json": {"stations": stations, "meta": {"count": len(stations)}},
        "timetable.json": {"trains": trains, "meta": {"count": len(trains)}},
        "rail-lines.json": {"lines": rail_lines, "meta": {"count": len(rail_lines)}},
    }
    for filename, payload in files.items():
        write_json(os.path.join(out_dir, filename), payload)

    sizes = {}
    for filename in files:
        p = os.path.join(out_dir, filename)
        sizes[filename] = {"raw": os.path.getsize(p), "gzip": gzip_size(p)}

    meta = {
        "source": {
            "html": os.path.basename(html_path),
            "bytes": len(raw_bytes),
            "byteOffsets": OFFSETS,
            "literalEntries": {
                "SNCFT_OFFICIAL_TRACKS": len(sncft),
                "STATIONS": station_stats["keys"],
                "TRAINS_DATA_literal": train_stats["literal_entries"],
                "TRAINS_DATA_generated": train_stats["generated_entries"],
                "RAIL_LINES": rail_stats["lines"],
            },
            "generatorStats": {k: v for k, v in train_stats.items() if k not in ("literal_entries", "generated_entries")},
        },
        "counts": {
            "stations": len(stations),
            "stationsSharingCoordinates": alias_count,
            "stationsApprox": station_stats["approx"],
            "trains": len(trains),
            "trainsByFamily": dict(Counter(t["family"] for t in trains)),
            "trainsByDays": dict(Counter(t["days"] for t in trains)),
            "railLines": len(rail_lines),
            "railPoints": rail_stats["points"],
        },
        "discrepancy": (
            f"FEEDBACK says 149 stations and about 387 trains. The source has {len(stations)} STATIONS keys, "
            f"including spelling aliases (SNCFT Live names) that reuse coordinates of an existing station "
            f"({alias_count} keys share coordinates with another key), so the distinct coordinate count is "
            f"{len(stations) - alias_count}. The source yields {len(trains)} trains: "
            f"{train_stats['literal_entries']} in the TRAINS_DATA literal plus {train_stats['generated_entries']} "
            "produced by the inline generator (w-tD, w-tE, w-tR, w-tS)."
        ),
        "duplicateRailCodes": {
            "decision": (
                "Codes 22, 3 and 8 each appear twice. Compared with SNCFT_OFFICIAL_TRACKS, the pairs are separate "
                "branches, not copies: L 22 and L 3 join end to start, and the two L 8 entries start at different "
                "points. Each entry keeps its own id (code-1, code-2)."
            ),
            "lines": rail_stats["duplicateCodes"],
        },
        "approximate": {
            "stations": [s["name"] for s in stations if s["approx"]],
            "flagged": station_stats["flagged"],
            "rule": (
                "Station approx is set by comments in the STATIONS literal: sections described as interpolated, "
                "approximate, or 'à corriger' set it; 'exactes' or 'fournies par l'utilisateur' clears it; "
                "'Google Places' sets approx and marks reason google-places. Keys that share coordinates with an "
                "earlier key inherit that key's flag."
            ),
            "railLines": [],
            "railLinesNote": (
                "RAIL_LINES has no approximation comments. The approximate sections (L D/E, L6, Métlaoui, Bizerte) "
                "are about station coordinates. L D/E has no polyline in RAIL_LINES."
            ),
        },
        "unknownStops": {
            "count": sum(unknown.values()),
            "stations": dict(unknown.most_common()),
            "note": "Stop names that are not STATIONS keys. They are kept in timetable.json as written.",
        },
        "days": {
            "rule": (
                "daily when the name has no parentheses; except_sun_holidays for 'sauf dim.'; sun for "
                "'dim. et fêtes'; weekdays for 'lun. au ven.'; otherwise unknown. dayNote keeps the parenthesised code."
            )
        },
        "sizes": sizes,
    }
    write_json(os.path.join(out_dir, "meta.json"), meta)
    total_gzip = sum(v["gzip"] for v in sizes.values()) + gzip_size(os.path.join(out_dir, "meta.json"))
    print(json.dumps({"stations": len(stations), "trains": len(trains), "railLines": len(rail_lines), "sizes": sizes, "gzipTotal": total_gzip}, ensure_ascii=False))


if __name__ == "__main__":
    main()
