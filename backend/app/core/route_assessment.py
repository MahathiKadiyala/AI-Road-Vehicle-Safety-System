"""Relative trip indicators only. No estimates of crash probability."""
import asyncio
import math
import time

import httpx
from shapely.geometry import LineString

from app.schemas.routes import AnalyzedRoute, RoadFeatures, RouteAssessment, RouteCandidate


def _local_line(points):
    lon, lat = points[0]
    scale = 111_320 * math.cos(math.radians(lat))
    return LineString([((x - lon) * scale, (y - lat) * 110_700) for x, y in points])


def road_features(item: dict) -> RoadFeatures | None:
    """Use the full OSRM overview and unique junctions with at least three arms."""
    try:
        points = item["geometry"]["coordinates"]
        if len(points) < 2 or any(not (-180 <= x <= 180 and -85 < y < 85)
                                 or abs(x - points[0][0]) > 180 for x, y in points):
            return None
        line = _local_line(points)
        if line.length < 30 or not item["legs"]:
            return None
        junctions = set()
        classes = set()
        for leg in item["legs"]:
            if not leg["steps"]:
                return None
            for step in leg["steps"]:
                if not step["intersections"]:
                    return None
                for node in step["intersections"]:
                    x, y = node["location"]
                    bearings = node["bearings"]
                    if not (-180 <= x <= 180 and -90 <= y <= 90 and
                            isinstance(bearings, list) and bearings and
                            all(type(b) is int and 0 <= b <= 360 for b in bearings)):
                        return None
                    if len(set(bearings)) >= 3:
                        junctions.add((x, y))
                    classes.update(set(node.get("classes", [])) & {"motorway", "toll", "tunnel", "ferry"})

        # Suppress small GPS wiggles. Count direction changes, including turns at junctions.
        vertices = iter(line.simplify(5, preserve_topology=False).coords)
        x, y = next(vertices)
        previous = None
        bends = 0
        for nx, ny in vertices:
            if math.hypot(nx - x, ny - y) < 12:
                continue
            angle = math.atan2(ny - y, nx - x)
            if previous is not None and math.cos(angle - previous) <= math.cos(math.pi / 4):
                bends += 1
            previous, x, y = angle, nx, ny
        return RoadFeatures(junctions=len(junctions), sharp_bends=bends, road_classes=sorted(classes))
    except (ValueError, TypeError, KeyError, IndexError, StopIteration, OverflowError):
        return None


# Coarse grid only. No user identifiers, endpoints or routes retained.
_rain_cache: dict[tuple[float, float], tuple[float, float]] = {}


def _midpoint(route: RouteCandidate):
    points = route.geometry.coordinates
    line = _local_line(points)
    mid = line.interpolate(0.5, normalized=True)
    lon, lat = points[0]
    return (round(lat + mid.y / 110_700, 1),
            round(lon + mid.x / (111_320 * math.cos(math.radians(lat))), 1))


async def route_rain(routes: list[RouteCandidate]) -> list[float] | None:
    """One opt-in batch request. Use a complete, recent sample or omit rain for all."""
    if not routes or any(r.is_mock or r.road_features is None for r in routes):
        return None
    cells = [_midpoint(r) for r in routes]
    now = time.monotonic()
    missing = [c for c in dict.fromkeys(cells) if c not in _rain_cache or _rain_cache[c][0] <= now]
    if not missing:
        return [_rain_cache[c][1] for c in cells]
    params = {"latitude": ",".join(str(c[0]) for c in missing),
              "longitude": ",".join(str(c[1]) for c in missing),
              "current": "precipitation", "timeformat": "unixtime"}
    try:
        async with httpx.AsyncClient(timeout=3) as client:
            response = await asyncio.wait_for(
                client.get("https://api.open-meteo.com/v1/forecast", params=params), timeout=4)
        response.raise_for_status()
        data = response.json()
        rows = data if isinstance(data, list) else [data]
        if len(rows) != len(missing):
            return None
        samples = {}
        for cell, row in zip(missing, rows):
            current = row["current"]
            mm = current["precipitation"]
            age = time.time() - current["time"]
            if (not -900 <= age <= 1800 or row["current_units"]["precipitation"] != "mm"
                    or type(mm) not in (float, int) or not 0 <= mm <= 500):
                return None
            samples[cell] = (now + min(600, 1800 - age), mm)
        values = [samples[c][1] if c in samples else _rain_cache[c][1] for c in cells]
        _rain_cache.update(samples)
        while len(_rain_cache) > 128:
            _rain_cache.pop(next(iter(_rain_cache)))
        return values
    except (httpx.HTTPError, asyncio.TimeoutError, KeyError, TypeError, ValueError, OverflowError):
        return None


WEIGHTS = {"low": 1, "medium": 3, "high": 6, "critical": 10}


def rank_routes(routes: list[AnalyzedRoute], rain: list[float] | None) -> str | None:
    """Preserve OSRM order and ties. Incomplete comparisons have no numeric scores."""
    if any(r.is_mock for r in routes):
        return "Demo routes are not ranked."
    if len(routes) < 2:
        return "Only one route returned."
    parts = []
    for i, route in enumerate(routes):
        e, road = route.hazard_evidence, route.road_features
        if road is None or "ferry" in road.road_classes:
            return "Road details are incomplete or unsupported. No ranking."
        if e.state != "available" or e.has_more or e.missing_geometry_count:
            return "Incomplete report data. No ranking."
        reports = {h.id: h.severity for h in e.hazards}
        if any(s not in WEIGHTS for s in reports.values()):
            return "Unknown report severity. No ranking."
        report_points = sum(WEIGHTS[s] for s in reports.values())
        road_points = road.sharp_bends + road.junctions // 5
        mm = rain[i] if rain is not None else None
        rain_points = 0 if not mm else (3 if mm >= 1 else 1)
        parts.append((report_points, road_points, mm, rain_points))
    totals = [h + g + w for h, g, _, w in parts]
    for route, (h, g, mm, w), total in zip(routes, parts, totals):
        route.assessment = RouteAssessment(
            report_points=h, road_points=g, rain_mm=mm, rain_points=w,
            points=total, rank=1 + sum(other < total for other in totals))
    return "No clear leader." if totals.count(min(totals)) > 1 else None
