from io import StringIO

import pytest

from app.ml.risk.ap_segments import YEARS, group, read_panel, evaluate


def sample():
    return 'state,segment_id,corridor_id,year,coverage,crashes,wkt\n' + ''.join(
        f'AP,one,A,{year},complete,0,"LINESTRING(80.6 16.5,80.61 16.5)"\n' for year in YEARS)


def test_zeros_are_real_observations():
    panel = read_panel(StringIO(sample()))
    assert panel["one"][2][2025] == 0
    with pytest.raises(ValueError, match="outcome classes"):
        evaluate(panel)


@pytest.mark.parametrize("defect", [
    ("complete", "partial"), ("2025", "2024"), ("AP,", "KA,"),
    ("complete,0", "complete,-1"), ("80.61", "80.62"), ("80.6 16.5", "16.5 80.6"),
    ("corridor_id", "email"),
])
def test_bad_records_are_rejected(defect):
    with pytest.raises(ValueError):
        read_panel(StringIO(sample().replace(*defect, 1)))


def test_missing_year_is_not_a_zero():
    with pytest.raises(ValueError, match="five complete"):
        read_panel(StringIO(sample().rsplit('\n', 2)[0]))


def test_offline_evaluator_contract_only():
    # Artificial fixture exercises partitioning, never exported as model evidence.
    roads = [next(str(i) for i in range(100) if group(str(i)) == g) for g in range(5)]
    panel = {(road, k): (None, road, dict.fromkeys(YEARS, k)) for road in roads for k in (0, 3)}
    result = evaluate(panel)
    assert result["split_sizes"] == [6, 2, 2]
    assert result["status"] == "offline evaluation only"
