#!/usr/bin/env python3
"""把 OpenStreetMap 的西門町擷取轉成遊戲地圖。

來源必須是 OSM XML（/api/0.6/map），不是 Google 街景。
輸出 public/map.json：路網、建物、店家，以及已侵蝕人行道的導航格。
"""

from __future__ import annotations

import base64
import json
import math
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = Path("/tmp/ximen-osm.xml")
OUT = ROOT / "public" / "map.json"

SOUTH, WEST, NORTH, EAST = 25.0406, 121.5048, 25.0452, 121.5096
LAT0 = (SOUTH + NORTH) / 2
LON0 = (WEST + EAST) / 2
M_LAT = 110540.0
M_LON = 111320.0 * math.cos(math.radians(LAT0))

CELL = 2.6
SIDEWALK = 1.7

WIDTH = {
    "primary": 16.0,
    "secondary": 11.0,
    "tertiary": 9.0,
    "residential": 7.0,
    "unclassified": 6.5,
    "living_street": 6.0,
    "pedestrian": 8.5,
    "service": 4.2,
}

SKIP_AMENITY = {"waste_basket", "telephone", "post_box", "bench", "atm", "parking", "parking_entrance", "toilets", "drinking_water", "bicycle_rental", "parcel_locker", "gambling", "love_hotel", "brothel"}
SKIP_SHOP = {"erotic", "weapons", "pyrotechnics"}


def project(lat: float, lon: float) -> tuple[float, float]:
    x = (lon - LON0) * M_LON
    z = (lat - LAT0) * M_LAT
    return x, z


def in_bbox(lat: float, lon: float, pad: float = 0.00025) -> bool:
    return SOUTH - pad <= lat <= NORTH + pad and WEST - pad <= lon <= EAST + pad


def rdp(pts: list[tuple[float, float]], eps: float) -> list[tuple[float, float]]:
    if len(pts) < 3:
        return pts
    ax, az = pts[0]
    bx, bz = pts[-1]
    dx, dz = bx - ax, bz - az
    den = math.hypot(dx, dz) or 1.0
    best_i, best_d = 0, 0.0
    for i in range(1, len(pts) - 1):
        px, pz = pts[i]
        d = abs(dx * (az - pz) - (ax - px) * dz) / den
        if d > best_d:
            best_i, best_d = i, d
    if best_d <= eps:
        return [pts[0], pts[-1]]
    left = rdp(pts[: best_i + 1], eps)
    right = rdp(pts[best_i:], eps)
    return left[:-1] + right


def point_in(x: float, z: float, poly: list[tuple[float, float]]) -> bool:
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, zi = poly[i]
        xj, zj = poly[j]
        if ((zi > z) != (zj > z)) and (x < (xj - xi) * (z - zi) / ((zj - zi) or 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def clip_poly(poly: list[tuple[float, float]], minx, maxx, minz, maxz) -> list[tuple[float, float]]:
    def clip_edge(pts, inside, intersect):
        if not pts:
            return []
        out = []
        prev = pts[-1]
        prev_in = inside(prev)
        for cur in pts:
            cur_in = inside(cur)
            if cur_in:
                if not prev_in:
                    out.append(intersect(prev, cur))
                out.append(cur)
            elif prev_in:
                out.append(intersect(prev, cur))
            prev, prev_in = cur, cur_in
        return out

    def lerp(a, b, t):
        return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)

    pts = poly
    pts = clip_edge(pts, lambda p: p[0] >= minx, lambda a, b: lerp(a, b, (minx - a[0]) / ((b[0] - a[0]) or 1e-12)))
    pts = clip_edge(pts, lambda p: p[0] <= maxx, lambda a, b: lerp(a, b, (maxx - a[0]) / ((b[0] - a[0]) or 1e-12)))
    pts = clip_edge(pts, lambda p: p[1] >= minz, lambda a, b: lerp(a, b, (minz - a[1]) / ((b[1] - a[1]) or 1e-12)))
    pts = clip_edge(pts, lambda p: p[1] <= maxz, lambda a, b: lerp(a, b, (maxz - a[1]) / ((b[1] - a[1]) or 1e-12)))
    return pts


def clip_segment(a, b, minx, maxx, minz, maxz):
    # Liang–Barsky
    x0, z0 = a
    x1, z1 = b
    dx, dz = x1 - x0, z1 - z0
    p = [-dx, dx, -dz, dz]
    q = [x0 - minx, maxx - x0, z0 - minz, maxz - z0]
    u0, u1 = 0.0, 1.0
    for pi, qi in zip(p, q):
        if abs(pi) < 1e-12:
            if qi < 0:
                return None
            continue
        t = qi / pi
        if pi < 0:
            if t > u1:
                return None
            if t > u0:
                u0 = t
        else:
            if t < u0:
                return None
            if t < u1:
                u1 = t
    return (x0 + u0 * dx, z0 + u0 * dz), (x0 + u1 * dx, z0 + u1 * dz)


def classify(tags: dict) -> str | None:
    amenity = tags.get("amenity", "")
    shop = tags.get("shop", "")
    tourism = tags.get("tourism", "")
    if amenity in SKIP_AMENITY or shop in SKIP_SHOP:
        return None
    if amenity == "police":
        return "police"
    if amenity in {"restaurant", "fast_food", "cafe", "ice_cream", "food_court"}:
        return "food"
    if shop in {"bakery", "pastry", "confectionery"}:
        return "food"
    if amenity == "bar" or shop in {"beverages", "tea", "coffee"}:
        return "food"
    if amenity == "cinema":
        return "cinema"
    if amenity == "karaoke_box":
        return "karaoke"
    if amenity == "amusement_arcade":
        return "fun"
    if shop == "convenience":
        return "convenience"
    if amenity == "bank":
        return "bank"
    if amenity == "place_of_worship":
        return "worship"
    if tourism in {"hotel", "hostel"}:
        return "hotel"
    if amenity in {"library", "arts_centre", "theatre", "community_centre"} or tourism in {"attraction", "museum", "gallery"}:
        return "landmark"
    if shop:
        return "shop"
    return None


def levels_of(tags: dict, name: str) -> int:
    raw = tags.get("building:levels")
    try:
        n = int(float(raw)) if raw else 0
    except ValueError:
        n = 0
    if "紅樓" in name:
        return max(n, 2)
    if "中山堂" in name:
        return max(n, 4)
    if n > 0:
        return max(1, min(n, 28))
    kind = tags.get("building", "yes")
    if kind in {"temple", "church", "chapel"}:
        return 1
    if kind in {"apartments", "residential"}:
        return 12
    if kind in {"hotel"}:
        return 10
    if kind in {"retail", "commercial", "office"}:
        return 7
    if kind == "house":
        return 3
    return 5


def palette(tags: dict, name: str) -> str:
    if "紅樓" in name:
        return "brick"
    if "中山堂" in name or "天后宮" in name:
        return "colonial"
    kind = tags.get("building", "yes")
    if kind in {"temple", "church"} or tags.get("amenity") == "place_of_worship":
        return "temple"
    if kind in {"apartments", "residential"}:
        return "apt"
    if kind in {"hotel"}:
        return "hotel"
    if kind in {"retail", "commercial"}:
        return "shop"
    if kind in {"public", "civic", "government"}:
        return "public"
    return "concrete"


def main() -> None:
    if not SRC.exists():
        raise SystemExit(f"找不到 {SRC}，請先下載 OSM map XML")
    root = ET.parse(SRC).getroot()
    nodes: dict[str, tuple[float, float, dict]] = {}
    for el in root:
        if el.tag != "node":
            continue
        lat, lon = float(el.get("lat")), float(el.get("lon"))
        tags = {t.get("k"): t.get("v") for t in el.findall("tag")}
        nodes[el.get("id")] = (lat, lon, tags)

    minx, maxx = project(LAT0, WEST)[0], project(LAT0, EAST)[0]
    minz, maxz = project(SOUTH, LON0)[1], project(NORTH, LON0)[1]
    # 留一點邊界，避免建物貼著世界邊緣
    pad = 8.0
    minx -= pad
    maxx += pad
    minz -= pad
    maxz += pad

    roads = []
    buildings = []
    road_samples: list[tuple[float, float, float]] = []

    for el in root:
        if el.tag != "way":
            continue
        tags = {t.get("k"): t.get("v") for t in el.findall("tag")}
        refs = [nd.get("ref") for nd in el.findall("nd")]
        pts_ll = []
        for ref in refs:
            if ref not in nodes:
                continue
            lat, lon, _ = nodes[ref]
            pts_ll.append((lat, lon))
        if len(pts_ll) < 2:
            continue
        world = [project(lat, lon) for lat, lon in pts_ll]

        if "highway" in tags and tags["highway"] in WIDTH:
            clipped: list[tuple[float, float]] = []
            for a, b in zip(world, world[1:]):
                seg = clip_segment(a, b, minx, maxx, minz, maxz)
                if not seg:
                    if len(clipped) >= 2:
                        roads.append((tags, clipped))
                    clipped = []
                    continue
                if not clipped:
                    clipped.append(seg[0])
                elif math.hypot(clipped[-1][0] - seg[0][0], clipped[-1][1] - seg[0][1]) > 0.4:
                    if len(clipped) >= 2:
                        roads.append((tags, clipped))
                    clipped = [seg[0]]
                clipped.append(seg[1])
            if len(clipped) >= 2:
                roads.append((tags, clipped))
            continue

        if "building" in tags and len(world) >= 4:
            if world[0] == world[-1]:
                world = world[:-1]
            # 去掉過近的點
            simple = [world[0]]
            for p in world[1:]:
                if math.hypot(p[0] - simple[-1][0], p[1] - simple[-1][1]) >= 0.8:
                    simple.append(p)
            if len(simple) >= 3 and math.hypot(simple[0][0] - simple[-1][0], simple[0][1] - simple[-1][1]) > 0.8:
                pass
            poly = clip_poly(simple, minx, maxx, minz, maxz)
            if len(poly) < 3:
                continue
            cx = sum(p[0] for p in poly) / len(poly)
            cz = sum(p[1] for p in poly) / len(poly)
            if not (minx <= cx <= maxx and minz <= cz <= maxz):
                continue
            area = 0.0
            for i, p in enumerate(poly):
                q = poly[(i + 1) % len(poly)]
                area += p[0] * q[1] - q[0] * p[1]
            area = abs(area) * 0.5
            if area < 18:
                continue
            name = tags.get("name") or tags.get("name:zh") or ""
            buildings.append(
                {
                    "id": "b" + el.get("id"),
                    "name": name,
                    "kind": tags.get("building", "yes"),
                    "levels": levels_of(tags, name),
                    "palette": palette(tags, name),
                    "pts": [[round(p[0], 1), round(p[1], 1)] for p in poly],
                }
            )

    road_out = []
    for tags, pts in roads:
        kind = tags["highway"]
        simple = rdp(pts, 1.1)
        length = sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(simple, simple[1:]))
        if kind == "service" and length < 16:
            continue
        if len(simple) < 2:
            continue
        width = WIDTH[kind]
        name = tags.get("name") or ""
        road_out.append(
            {
                "name": name,
                "kind": kind,
                "width": width,
                "pts": [[round(p[0], 1), round(p[1], 1)] for p in simple],
            }
        )
        step = 3.0
        for a, b in zip(simple, simple[1:]):
            length = math.hypot(b[0] - a[0], b[1] - a[1])
            n = max(1, int(length / step))
            for i in range(n + 1):
                t = i / n
                road_samples.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, width))

    # 導航格
    ox = math.floor(minx / CELL) * CELL
    oz = math.floor(minz / CELL) * CELL
    w = int(math.ceil((maxx - ox) / CELL))
    h = int(math.ceil((maxz - oz) / CELL))
    blocked = bytearray(w * h)

    # 道路空間索引
    buckets: dict[tuple[int, int], list[tuple[float, float, float]]] = defaultdict(list)
    bucket = 12.0
    for sx, sz, width in road_samples:
        buckets[(int(sx // bucket), int(sz // bucket))].append((sx, sz, width))

    def near_road(x: float, z: float) -> bool:
        ix, iz = int(x // bucket), int(z // bucket)
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for sx, sz, width in buckets.get((ix + dx, iz + dz), ()):
                    if (x - sx) ** 2 + (z - sz) ** 2 <= (width * 0.5 + SIDEWALK) ** 2:
                        return True
        return False

    polys = [b["pts"] for b in buildings]
    for j in range(h):
        z = oz + (j + 0.5) * CELL
        for i in range(w):
            x = ox + (i + 0.5) * CELL
            # 道路與騎樓保持可走；建物內部擋住，避免穿牆
            if near_road(x, z):
                continue
            for poly in polys:
                if point_in(x, z, poly):
                    blocked[j * w + i] = 1
                    break

    def free_at(i: int, j: int) -> bool:
        return 0 <= i < w and 0 <= j < h and blocked[j * w + i] == 0

    # 從最大連通區當作可走範圍，孤島標成阻擋，避免路人走出地圖碎塊
    seen = bytearray(w * h)
    best = []
    for j in range(h):
        for i in range(w):
            idx = j * w + i
            if blocked[idx] or seen[idx]:
                continue
            stack = [(i, j)]
            seen[idx] = 1
            comp = []
            while stack:
                ci, cj = stack.pop()
                comp.append((ci, cj))
                for di, dj in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    ni, nj = ci + di, cj + dj
                    nidx = nj * w + ni
                    if free_at(ni, nj) and not seen[nidx]:
                        seen[nidx] = 1
                        stack.append((ni, nj))
            if len(comp) > len(best):
                best = comp
    keep = bytearray(w * h)
    for i, j in best:
        keep[j * w + i] = 1
    for idx in range(w * h):
        if not keep[idx]:
            blocked[idx] = 1

    def nearest_free(x: float, z: float, limit: float = 22.0) -> tuple[float, float] | None:
        i0 = int((x - ox) / CELL)
        j0 = int((z - oz) / CELL)
        best_d = limit * limit
        best_p = None
        rmax = int(limit / CELL) + 1
        for dj in range(-rmax, rmax + 1):
            for di in range(-rmax, rmax + 1):
                i, j = i0 + di, j0 + dj
                if not free_at(i, j):
                    continue
                px = ox + (i + 0.5) * CELL
                pz = oz + (j + 0.5) * CELL
                d = (px - x) ** 2 + (pz - z) ** 2
                if d < best_d:
                    best_d = d
                    best_p = (round(px, 1), round(pz, 1))
        return best_p

    places = []
    for nid, (lat, lon, tags) in nodes.items():
        if not in_bbox(lat, lon, 0.0):
            continue
        name = tags.get("name") or tags.get("name:zh") or ""
        if not name:
            continue
        cat = classify(tags)
        if "捷運" in name and "出口" in name:
            cat = "landmark"
        if cat is None:
            continue
        x, z = project(lat, lon)
        snapped = nearest_free(x, z)
        if not snapped:
            continue
        places.append(
            {
                "id": "n" + nid,
                "name": name,
                "cat": cat,
                "x": snapped[0],
                "z": snapped[1],
            }
        )

    # 有名字的建物也做成地標（紅樓、中山堂、派出所）
    for b in buildings:
        if not b["name"]:
            continue
        cx = sum(p[0] for p in b["pts"]) / len(b["pts"])
        cz = sum(p[1] for p in b["pts"]) / len(b["pts"])
        cat = "landmark"
        if "派出所" in b["name"] or "警察局" in b["name"]:
            cat = "police"
        if "宮" in b["name"] or "廟" in b["name"]:
            cat = "worship"
        if any(k in b["name"] for k in ("酒店", "飯店", "商旅", "旅店", "旅館")):
            cat = "hotel"
        snapped = nearest_free(cx, cz)
        if not snapped:
            continue
        places.append({"id": b["id"], "name": b["name"], "cat": cat, "x": snapped[0], "z": snapped[1]})

    # 住家門口
    homes = []
    for b in buildings:
        if b["kind"] not in {"apartments", "residential", "house", "hotel", "dormitory"} and b["levels"] < 8:
            continue
        if b["kind"] in {"retail", "temple", "church", "ruins", "garage", "parking", "service"}:
            continue
        cx = sum(p[0] for p in b["pts"]) / len(b["pts"])
        cz = sum(p[1] for p in b["pts"]) / len(b["pts"])
        snapped = nearest_free(cx, cz)
        if not snapped:
            continue
        homes.append({"id": b["id"], "name": b["name"] or "公寓", "x": snapped[0], "z": snapped[1]})

    # 出生點：西門紅樓門口，否則最大連通區中央
    spawn = None
    for p in places:
        if "西門紅樓" in p["name"]:
            spawn = {"x": p["x"], "z": p["z"], "name": p["name"]}
            break
    if spawn is None and best:
        i, j = best[len(best) // 2]
        spawn = {"x": round(ox + (i + 0.5) * CELL, 1), "z": round(oz + (j + 0.5) * CELL, 1), "name": "西門町"}

    bits = base64.b64encode(blocked).decode()
    free = sum(1 for v in blocked if v == 0)
    data = {
        "attribution": "© OpenStreetMap contributors",
        "area": "臺北市萬華區西門町",
        "note": "街道幾何來自 OpenStreetMap，不是 Google 街景貼圖。",
        "origin": {"lat": LAT0, "lon": LON0},
        "spawn": spawn,
        "bounds": {"minX": round(minx, 1), "maxX": round(maxx, 1), "minZ": round(minz, 1), "maxZ": round(maxz, 1)},
        "roads": road_out,
        "buildings": buildings,
        "places": places,
        "homes": homes,
        "nav": {"cell": CELL, "ox": round(ox, 2), "oz": round(oz, 2), "w": w, "h": h, "bits": bits},
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    from collections import Counter

    print(f"roads {len(road_out)} buildings {len(buildings)} places {len(places)} homes {len(homes)}")
    print("place cats", Counter(p["cat"] for p in places))
    print(f"nav {w}x{h} free {free} ({free / (w * h):.0%}) bytes {OUT.stat().st_size}")
    print("spawn", spawn)
    named = [r["name"] for r in road_out if r["name"]]
    print("roads sample", sorted(set(named))[:30])


if __name__ == "__main__":
    main()
