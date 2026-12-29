"""Visakhapatnam NH16 study rectangles, independent of active hazard reports."""
from shapely.geometry import LineString, box

from app.schemas.routes import GeoJSONLineString, HistoricalCrashArea

SOURCE = "https://doi.org/10.1007/s12145-024-01271-0"
# Results section, Gajuwaka and PM Palem. Preserve the published precision.
# Geographic ranges are approximate. No inference about individual roads.
_AREAS = (
    ("G1", "Gajuwaka", (83.18, 17.68, 83.19, 17.69)),
    ("G2", "Gajuwaka", (83.20, 17.68, 83.21, 17.69)),
    ("G3", "Gajuwaka", (83.20, 17.69, 83.21, 17.70)),
    ("G4", "Gajuwaka", (83.20, 17.72, 83.21, 17.73)),
    ("P1", "PM Palem", (83.356, 17.81, 83.358, 17.82)),
    ("P2", "PM Palem", (83.358, 17.83, 83.359, 17.84)),
    ("P3", "PM Palem", (83.362, 17.85, 83.364, 17.86)),
)


def historical_areas(geometry: GeoJSONLineString) -> list[HistoricalCrashArea]:
    """Match whole segments once per area. Exclude boundary-only contact."""
    line = LineString(geometry.coordinates)
    west, south, east, north = line.bounds
    if east < 83.18 or west > 83.364 or north < 17.68 or south > 17.86:
        return []
    # A longitude wrap cannot be treated as a straight segment across India.
    if east - west > 180:
        return []
    return [
        HistoricalCrashArea(area_id=key, locality=name, bounds=bounds,
                            study_years="2014–2016", source=SOURCE)
        for key, name, bounds in _AREAS
        if line.relate_pattern(box(*bounds), "1********")
    ]
