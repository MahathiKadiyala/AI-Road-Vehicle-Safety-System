"""Karnataka historical crash recurrence. Only aggregate cell counts are retained."""
import argparse
import csv
import hashlib
import io
import json
import math
import zipfile
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

from app.ml.risk.metrics import evaluate_risk_model
from app.schemas.risk import RiskPredictionResponse

SOURCE = "https://www.kaggle.com/datasets/shubham2703/karnataka-accident-dataset"
VERSION = "ka-recurrence-v1"
FEATURES = ["prior_year", "recent_year", "surrounding_cells"]
TARGET = "Two or more recorded crashes in the following year in a 0.01° grid cell"
NOTICE = ("Historical Karnataka reporting patterns only. Incomplete coordinates and traffic "
          "exposure limit interpretation. This is not a live forecast or individual crash probability.")


def cell(lat, lon):
    return math.floor(lat * 100), math.floor(lon * 100)


def aggregate(archive):
    counts = {year: Counter() for year in range(2019, 2024)}
    seen = set()
    with zipfile.ZipFile(archive) as z, z.open("Copy of AccidentReports.csv") as f:
        for row in csv.DictReader(io.TextIOWrapper(f, encoding="cp1252", errors="replace")):
            try:
                year = int(row["Year"])
                lat, lon = float(row["Latitude"]), float(row["Longitude"])
            except (TypeError, ValueError):
                continue
            if year not in counts or not (11.5 <= lat <= 18.6 and 74 <= lon <= 78.7):
                continue
            if lat.is_integer() or lon.is_integer():
                continue
            # Crime_No is rounded scientific notation in the source. Deduplicate exact rows only.
            key = hashlib.sha256(repr(tuple(row.values())).encode()).digest()
            if key in seen:
                continue
            seen.add(key)
            counts[year][cell(lat, lon)] += 1
    return counts


def examples(counts, end):
    """Features only use the two years ending at end, including for geographic holdout."""
    a, b = counts[end - 1], counts[end]
    for i, j in sorted(a.keys() | b.keys()):
        nearby = sum(a[x, y] + b[x, y] for x in range(i-1, i+2) for y in range(j-1, j+2)
                     if (x, y) != (i, j))
        yield (i, j), [a[i, j], b[i, j], nearby]


def fold(key):
    # Keep roughly 10 km blocks together, fixed across years.
    return (key[0] // 10 * 17 + key[1] // 10 * 31) % 5


def select_threshold(truth, probs):
    """Maximize validation F1 subject to recovering at least 60% of positives."""
    candidates = []
    for step in range(1, 51):
        threshold = step / 100
        positive = probs >= threshold
        hits = np.count_nonzero(positive & (truth == 1))
        if hits >= 0.6 * truth.sum():
            candidates.append((2 * hits / (positive.sum() + truth.sum()), threshold))
    if not candidates:
        raise ValueError("No operating point meets validation recall")
    return max(candidates)[1]


def wider_counts(counts):
    result = {}
    for year, original in counts.items():
        merged = Counter()
        for (i, j), n in original.items():
            merged[i // 2, j // 2] += n
        result[year] = merged
    return result


def fit_scale(counts, width, existing=None):
    from app.ml.risk.train import LogisticRegressionBaseline

    def dataset(end, groups):
        rows = [(values, int(counts[end+1][key] >= 2))
                for key, values in examples(counts, end)
                if fold((key[0]*width, key[1]*width)) in groups]
        x, y = zip(*rows)
        if len(set(y)) != 2:
            raise ValueError("Need positive and negative examples")
        return np.log1p(x), np.array(y)

    x, y = dataset(2020, {0, 1, 2})
    if existing is None:
        mean, scale = x.mean(axis=0), x.std(axis=0)
        model = LogisticRegressionBaseline(l2_reg=0.002, max_iter=1000).fit((x-mean)/scale, y)
        weights = model.weights / scale
        bias = float(model.bias - mean @ weights)
    else:
        weights = np.asarray(existing["weights"])
        bias = existing["bias"]

    def probability(data):
        return 1 / (1 + np.exp(-(data @ weights + bias)))

    validation, labels = dataset(2021, {3})
    threshold = select_threshold(labels, probability(validation))

    def evaluate(end, group):
        data, truth = dataset(end, {group})
        probs = probability(data)
        report = evaluate_risk_model(truth.tolist(), probs.tolist(), threshold=threshold)
        report["constant_brier"] = float(np.mean((truth-y.mean())**2))
        return report

    return {
        "threshold": threshold, "width": width,
        "features": FEATURES, "weights": weights.tolist(), "bias": bias,
        "train_cells": len(y), "train_prevalence": float(y.mean()),
        "validation_2022": evaluate(2021, 3), "test_2023": evaluate(2022, 4),
        "cells": {f"{i},{j}": values for (i,j), values in examples(counts, 2023)},
    }


def train(archive, output, reuse=None):
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    existing = json.loads(reuse.read_text()) if reuse else None
    if existing and (existing["archive_sha256"] != digest or existing["features"] != FEATURES):
        raise ValueError("Incompatible source or features")
    counts = aggregate(archive)
    artifact = {
        "model_version": VERSION, "target": TARGET, "source": SOURCE,
        "license": "CC BY-NC-SA 4.0", "archive_sha256": digest,
        "training_date": datetime.now(timezone.utc).isoformat(),
        "reports": {year: sum(c.values()) for year, c in counts.items()},
        **fit_scale(counts, 1, existing),
        "regional": fit_scale(wider_counts(counts), 2),
    }
    with output.open("x", encoding="utf-8") as handle:
        json.dump(artifact, handle, allow_nan=False)
    print({k: artifact[k] for k in ["reports", "train_cells", "train_prevalence", "weights"]})
    for m in (artifact, artifact["regional"]):
        print("width", m["width"], "covered", len(m["cells"]))
        for split in ("validation_2022", "test_2023"):
            print(split, {k:m[split][k] for k in ("threshold","total_samples","recall","precision","f1","roc_auc","brier_score")})


def predict(artifact, request, density):
    lat, lon = request.latitude, request.longitude
    i, j = cell(lat, lon)
    values = artifact["cells"].get(f"{i},{j}")
    if values is None and "regional" in artifact:
        artifact = artifact["regional"]
        values = artifact["cells"].get(f"{i//2},{j//2}")
    width = artifact.get("width", 1)
    threshold = artifact.get("threshold", 0.5)
    score, tier = None, "Unavailable"
    if values is not None:
        logit = artifact["bias"] + sum(w * math.log1p(n) for w, n in zip(artifact["weights"], values, strict=True))
        probability = 1 / (1 + math.exp(-logit))
        score = round(100 * probability, 1)
        tier = "High" if probability >= threshold else "Medium" if probability >= threshold / 2 else "Low"
    return RiskPredictionResponse(
        status="success" if values else "outside_coverage", risk_score=score, risk_tier=tier,
        risk_score_interpretation=TARGET.replace("0.01", f"{width/100:.2f}") if values else "No usable 2022–23 history for this area.",
        model_version=VERSION, corridor_coordinates={"latitude": lat, "longitude": lon},
        features_used={**dict(zip(FEATURES, values)), "grid_km": width, "review_threshold": threshold} if values else {},
        spatial_hazard_density=density,
        disclaimer=NOTICE,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--reuse", type=Path)
    args = parser.parse_args()
    train(args.archive, args.output, args.reuse)
