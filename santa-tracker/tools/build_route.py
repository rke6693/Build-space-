#!/usr/bin/env python3
"""Build Santa's Christmas Eve route from Natural Earth populated places.

Input : Natural Earth 1:10m populated places shapefile (public domain)
Output: public/data/route.json  (one JSON array, one record per line)

How the schedule works
  * Every place is visited close to its own local midnight on Dec 24/25.
  * Places are grouped by UTC offset on Christmas Eve (IANA tz database, so
    southern-hemisphere daylight saving is respected). Groups are flown in
    order of when midnight arrives, from UTC+14 to UTC-11.
  * Each group gets a window centred on its midnight (at most +/-30 min, and
    never overlapping a neighbouring group). Inside a group the visiting
    order is a nearest-neighbour tour improved with 2-opt, starting from the
    last place of the previous group, so the sleigh flies a short path at a
    constant speed through the window.
  * Times are stored as seconds after Dec 24 00:00 UTC, so the same route
    works for any year.

Usage: python3 tools/build_route.py path/to/ne_10m_populated_places.shp
"""
import datetime as dt
import json
import math
import sys
import zoneinfo
from pathlib import Path

import numpy as np
import shapefile  # pyshp

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data" / "route.json"
REF_YEAR = 2026
DAY0 = dt.datetime(REF_YEAR, 12, 24, tzinfo=dt.timezone.utc)
TAKEOFF = 9.5 * 3600           # 09:30 UTC Dec 24, from the North Pole
HALF_WINDOW = 30 * 60          # each offset group: midnight +/- 30 minutes max
CHILDREN_WORLD = 2.0e9         # ~2.0 billion children under 15 (UN WPP)
NORTH_POLE = (90.0, 0.0)


def unit(lat, lon):
    la, lo = np.radians(lat), np.radians(lon)
    return np.stack([np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)], -1)


def angle(a, b):
    return float(np.arccos(np.clip(np.dot(a, b), -1, 1)))


def load(shp):
    r = shapefile.Reader(shp, encoding="utf-8")
    rows = []
    for rec in r.records():
        d = rec.as_dict()
        name = (d.get("NAME_EN") or d.get("NAME") or "").strip()
        if not name:
            continue
        rows.append({
            "name": name,
            "region": (d.get("ADM1NAME") or "").strip(),
            "country": (d.get("ADM0NAME") or "").strip(),
            "a3": d.get("ADM0_A3") or "",
            "iso2": (d.get("ISO_A2") or "").strip(),
            "lat": float(d["LATITUDE"]),
            "lon": float(d["LONGITUDE"]),
            "pop": max(int(d.get("POP_MAX") or 0), 0),
            "tz": (d.get("TIMEZONE") or "").strip(),
            "cap": 1 if d.get("ADM0CAP") else 0,
        })
    return rows


def fill_timezones(rows):
    """Borrow the timezone of the nearest place (same country first)."""
    known = [r for r in rows if r["tz"]]
    ku = unit(np.array([r["lat"] for r in known]), np.array([r["lon"] for r in known]))
    for r in rows:
        if r["tz"]:
            continue
        u = unit(np.array(r["lat"]), np.array(r["lon"]))
        dots = ku @ u
        same = np.array([k["a3"] == r["a3"] for k in known])
        pick = np.where(same, dots, dots - 3.0)  # prefer same country
        r["tz"] = known[int(np.argmax(pick))]["tz"]


# Single-timezone countries whose Natural Earth tz tag is wrong for some places
TZ_OVERRIDE = {"WS": "Pacific/Apia", "SV": "America/El_Salvador", "PY": "America/Asuncion",
               "KY": "America/Cayman", "BB": "America/Barbados", "MV": "Indian/Maldives",
               "LC": "America/St_Lucia", "LK": "Asia/Colombo", "MO": "Asia/Macau",
               "CZ": "Europe/Prague", "GB": "Europe/London"}


def fix_outliers(rows):
    """A tz whose offset is >3.5 h from solar time is almost always a bad tag.
    Replace it with the country's most common sound tz (or a known override)."""
    def outlier(r):
        diff = abs(r["off"] / 60 - r["lon"] / 15) % 24
        return min(diff, 24 - diff) > 3.5 and r["country"] != "Antarctica"
    sound = {}
    for r in rows:
        if not outlier(r):
            sound.setdefault(r["a3"], {}).setdefault(r["tz"], 0)
            sound[r["a3"]][r["tz"]] += 1
    fixed = 0
    for r in rows:
        if outlier(r):
            tz = TZ_OVERRIDE.get(r["iso2"])
            if not tz and sound.get(r["a3"]):
                tz = max(sound[r["a3"]].items(), key=lambda kv: kv[1])[0]
            if tz:
                r["tz"], r["off"] = tz, offset_minutes(tz)
                fixed += 1
    print("timezone outliers fixed:", fixed)


def offset_minutes(tz):
    z = zoneinfo.ZoneInfo(tz)
    return int((DAY0 + dt.timedelta(hours=12)).astimezone(z).utcoffset().total_seconds() // 60)


def tour(start_vec, pts):
    """Open tour from a fixed start: nearest neighbour, then 2-opt."""
    n = len(pts)
    allp = np.vstack([start_vec[None, :], pts])
    D = np.arccos(np.clip(allp @ allp.T, -1, 1))
    left = set(range(1, n + 1))
    path = [0]
    while left:
        cur = path[-1]
        idx = np.fromiter(left, int)
        nxt = int(idx[np.argmin(D[cur, idx])])
        path.append(nxt)
        left.remove(nxt)
    p = np.array(path)
    improved, passes = True, 0
    while improved and passes < 60:
        improved, passes = False, passes + 1
        for i in range(1, n):
            a, b = p[i - 1], p[i]
            js = np.arange(i + 1, n + 1)
            c = p[js]
            nextc = np.where(js < n, p[np.minimum(js + 1, n)], -1)
            gain = D[a, b] - D[a, c]
            has_next = nextc >= 0
            gain[has_next] += D[c[has_next], nextc[has_next]] - D[b, nextc[has_next]]
            k = int(np.argmax(gain))
            if gain[k] > 1e-9:
                j = js[k]
                p[i:j + 1] = p[i:j + 1][::-1].copy()
                improved = True
    return [int(x) - 1 for x in p[1:]]


def main(shp):
    rows = load(shp)
    fill_timezones(rows)
    for r in rows:
        r["off"] = offset_minutes(r["tz"])
    fix_outliers(rows)

    groups = {}
    for r in rows:
        groups.setdefault(r["off"], []).append(r)
    offs = sorted(groups, reverse=True)  # +14 first
    mids = [24 * 3600 - o * 60 for o in offs]

    total_pop = sum(r["pop"] for r in rows) or 1
    gift_scale = CHILDREN_WORLD / total_pop

    out = []
    prev_vec = unit(np.array(NORTH_POLE[0]), np.array(NORTH_POLE[1]))
    prev_t = TAKEOFF
    gifts = 0.0
    for gi, off in enumerate(offs):
        m = mids[gi]
        lo = m - HALF_WINDOW
        hi = m + HALF_WINDOW
        if gi > 0:
            lo = max(lo, (mids[gi - 1] + m) / 2)
        if gi < len(offs) - 1:
            hi = min(hi, (m + mids[gi + 1]) / 2)
        lo = max(lo, prev_t)
        g = groups[off]
        pts = unit(np.array([r["lat"] for r in g]), np.array([r["lon"] for r in g]))
        order = tour(prev_vec, pts)
        # leg lengths, including the transit leg from the previous group
        legs, last = [], prev_vec
        for k in order:
            legs.append(angle(last, pts[k]))
            last = pts[k]
        legs = np.array(legs)
        span = max(hi - prev_t, 60.0)
        weights = legs + 1e-4  # tiny floor so co-located places still get time
        cum = np.cumsum(weights) / weights.sum()
        for k, c in zip(order, cum):
            r = g[k]
            t = prev_t + c * span
            gifts += r["pop"] * gift_scale
            out.append([r["name"], r["region"], r["country"], r["iso2"],
                        round(r["lat"], 4), round(r["lon"], 4), int(round(t)),
                        int(round(gifts)), r["pop"], r["off"], r["cap"]])
        prev_vec = pts[order[-1]]
        prev_t = prev_t + span

    landing = prev_t + 50 * 60
    header = {
        "about": "Santa's route, built from Natural Earth populated places (public domain). "
                 "t = seconds after Dec 24 00:00 UTC.",
        "fields": ["name", "region", "country", "iso2", "lat", "lon", "t", "giftsCum", "pop", "utcOffsetMin", "capital"],
        "takeoff": TAKEOFF,
        "landing": int(landing),
        "home": {"name": "North Pole", "lat": 90, "lon": 0},
        "stops": len(out),
        "gifts": int(round(gifts)),
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", encoding="utf-8") as f:
        f.write("[\n" + json.dumps(header, ensure_ascii=False))
        for rec in out:
            f.write(",\n" + json.dumps(rec, ensure_ascii=False, separators=(",", ":")))
        f.write("\n]\n")

    # quick report
    secs = np.array([o[6] for o in out])
    vec = unit(np.array([o[4] for o in out]), np.array([o[5] for o in out]))
    seg = np.arccos(np.clip(np.sum(vec[1:] * vec[:-1], 1), -1, 1)) * 6371.0
    dts = np.diff(secs).clip(1)
    v = seg / dts * 3600
    print(f"stops {len(out)}  groups {len(offs)}  km {seg.sum():,.0f}")
    print(f"first {out[0][0]} @ {out[0][6]/3600:.2f}h  last {out[-1][0]} @ {out[-1][6]/3600:.2f}h  landing {landing/3600:.2f}h")
    print(f"speed km/h median {np.median(v):,.0f}  p95 {np.percentile(v,95):,.0f}  max {v.max():,.0f}")
    print(f"gifts {gifts:,.0f}  bytes {OUT.stat().st_size:,}")


if __name__ == "__main__":
    main(sys.argv[1])
