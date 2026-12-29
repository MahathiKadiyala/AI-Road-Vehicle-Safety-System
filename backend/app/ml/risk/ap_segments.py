"""Offline AP road-segment evaluation. Never writes to the active predictor."""
import argparse
import csv
import hashlib
import json
from pathlib import Path

import numpy as np
from shapely import from_wkt

from app.ml.risk.metrics import evaluate_risk_model
from app.ml.risk.recurrence import select_threshold
from app.ml.risk.train import LogisticRegressionBaseline

YEARS = tuple(range(2021, 2026))
COLUMNS = {"state", "segment_id", "corridor_id", "year", "coverage", "crashes", "wkt"}


def read_panel(stream):
    """Reject identifiers outside the schema, missing coverage and moving segments."""
    reader = csv.DictReader(stream)
    if len(reader.fieldnames or []) != len(COLUMNS) or set(reader.fieldnames or []) != COLUMNS:
        raise ValueError("Expected only the documented AP segment columns")
    segments = {}
    for number, row in enumerate(reader, 2):
        if None in row or any(not v or not v.strip() for v in row.values()):
            raise ValueError(f"Missing or extra data on line {number}")
        if row["state"] != "AP" or row["coverage"] != "complete":
            raise ValueError(f"Invalid state or incomplete reporting on line {number}")
        year, count = int(row["year"]), int(row["crashes"])
        if year not in YEARS or count < 0:
            raise ValueError(f"Unexpected year or negative count on line {number}")
        segment, corridor = row["segment_id"].strip(), row["corridor_id"].strip()
        geometry = from_wkt(row["wkt"], on_invalid="ignore")
        if (geometry is None or geometry.geom_type != "LineString" or geometry.is_empty
                or not geometry.is_valid or geometry.has_z or not geometry.is_simple):
            raise ValueError(f"Expected a valid WGS84 centerline on line {number}")
        # Sanity bounds only. The supplying authority must confirm jurisdiction.
        west, south, east, north = geometry.bounds
        if not (76.5 <= west <= east <= 85 and 12.5 <= south <= north <= 19.5):
            raise ValueError(f"Coordinates outside AP envelope on line {number}")
        original, road, annual = segments.setdefault(segment, (geometry, corridor, {}))
        if not original.equals(geometry) or road != corridor or year in annual:
            raise ValueError(f"Changed segment or duplicate year on line {number}")
        annual[year] = count
    if not segments or any(set(annual) != set(YEARS) for _, _, annual in segments.values()):
        raise ValueError("Each segment requires five complete years including explicit zeros")
    if len({g.normalize().wkb for g, _, _ in segments.values()}) != len(segments):
        raise ValueError("Repeated segment geometry under different IDs")
    return segments


def group(corridor):
    # Keep every segment of a corridor in the same partition across all years.
    return int(hashlib.sha256(corridor.encode()).hexdigest(), 16) % 5


def evaluate(segments):
    def sample(target, groups):
        rows = [(a[target-2], a[target-1], int(a[target] >= 2))
                for _, road, a in segments.values() if group(road) in groups]
        if {r[2] for r in rows} != {0, 1}:
            raise ValueError(f"Need both outcome classes in the {target} corridor split")
        values = np.array(rows, dtype=float)
        return np.log1p(values[:, :2]), values[:, 2].astype(int)

    train, labels = sample(2023, {0, 1, 2})
    validation, valid_labels = sample(2024, {3})
    test, test_labels = sample(2025, {4})
    model = LogisticRegressionBaseline().fit(train, labels)
    threshold = select_threshold(valid_labels, model.predict_proba(validation))
    scores = model.predict_proba(test)
    return {
        "target": "At least two recorded crashes on a covered segment in the next year",
        "status": "offline evaluation only",
        "split_sizes": [len(train), len(validation), len(test)],
        "threshold": threshold,
        "test_2025": evaluate_risk_model(test_labels.tolist(), scores.tolist(), threshold=threshold),
        "constant_brier": float(np.mean((test_labels - labels.mean()) ** 2)),
    }


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("csv_file", type=Path)
    cli.add_argument("--evaluate", action="store_true", help="Fit an in-memory baseline after validation")
    args = cli.parse_args()
    with args.csv_file.open(encoding="utf-8-sig", newline="") as stream:
        panel = read_panel(stream)
    print(json.dumps(evaluate(panel) if args.evaluate else {"segments": len(panel)}, allow_nan=False))
