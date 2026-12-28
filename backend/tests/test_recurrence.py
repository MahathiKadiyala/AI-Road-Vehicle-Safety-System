from types import SimpleNamespace

import numpy as np

from app.ml.risk.recurrence import cell, predict, select_threshold, wider_counts


def test_threshold_favors_recall():
    assert select_threshold(np.array([1, 1, 0]), np.array([0.8, 0.21, 0.1])) == 0.21


def test_merge_preserves_counts():
    assert wider_counts({2023: {(0, 0): 2, (1, 1): 4, (2, 0): 1}}) == {
        2023: {(0, 0): 6, (1, 0): 1}
    }


def test_fine_then_regional_then_unavailable():
    request = SimpleNamespace(latitude=12.9716, longitude=77.5946)
    i, j = cell(request.latitude, request.longitude)
    model = dict(cells={}, weights=[0, 0, 0], bias=0)
    assert predict(model, request, {}).risk_score is None
    model["regional"] = dict(model, width=2, cells={f"{i//2},{j//2}": [1, 2, 0]})
    assert predict(model, request, {}).features_used["grid_km"] == 2
    model["cells"][f"{i},{j}"] = [1, 0, 0]
    assert predict(model, request, {}).features_used["grid_km"] == 1
