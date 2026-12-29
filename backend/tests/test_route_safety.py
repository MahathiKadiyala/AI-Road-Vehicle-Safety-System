"""Focused tests for route providers, PostGIS corridor queries, and the API."""
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient

from app.api.v1.endpoints.routes import get_selected_routing_provider
from app.core import routing
from app.core import route_assessment as assessment
from app.core.ap_crash_areas import historical_areas
from app.core.database import get_db
from app.core.routing import (
    MockRoutingProvider,
    RoutingProviderUnavailableError,
    normalize_provider_routes,
)
from app.core.spatial import (
    ROUTE_HAZARD_ACTIVE_STATUSES,
    SpatialServiceUnavailableError,
    spatial_service,
)
from app.main import app
from app.schemas.routes import (
    GeoJSONLineString,
    RouteCandidate,
    RouteCoordinate,
    RouteHazardMatch,
    RouteHazardQueryResult,
)

ORIGIN = RouteCoordinate(latitude=12.9716, longitude=77.5946)
DESTINATION = RouteCoordinate(latitude=12.9816, longitude=77.6046)
REQUEST_BODY = {
    "origin": {"latitude": ORIGIN.latitude, "longitude": ORIGIN.longitude},
    "destination": {
        "latitude": DESTINATION.latitude,
        "longitude": DESTINATION.longitude,
    },
    "alternative_count": 2,
    "corridor_width_meters": 30,
}


@pytest.mark.asyncio
async def test_osrm_coordinates_and_alternatives(monkeypatch):
    monkeypatch.setattr(routing.settings, "OSRM_BASE_URL", "http://localhost:5000")
    coordinates = [[77.5946, 12.9716], [77.6046, 12.9816]]
    candidate = {"distance": 1800, "duration": 280,
                 "geometry": {"type": "LineString", "coordinates": coordinates}}
    response = SimpleNamespace(json=lambda: {"code": "Ok", "routes": [candidate, candidate]},
                               raise_for_status=lambda: None)
    get = AsyncMock(return_value=response)
    monkeypatch.setattr(AsyncClient, "get", get)
    routes = await routing.OSRMProvider().get_routes(ORIGIN, DESTINATION, 1)
    assert len(routes) == 1 and not routes[0].is_mock
    assert routes[0].geometry.coordinates == list(map(tuple, coordinates))
    assert get.await_args.args[0].endswith("/77.594600,12.971600;77.604600,12.981600")
    assert get.await_args.kwargs["params"]["alternatives"] == "false"
    assert get.await_args.kwargs["params"]["steps"] == "true"
    assert routes[0].road_features is None


@pytest.mark.asyncio
@pytest.mark.parametrize("data,code", [
    ({"code": "NoRoute"}, "NO_ROUTE_FOUND"),
    ({"code": "NoSegment"}, "NO_ROUTE_FOUND"),
    ({"code": "Ok", "routes": [{}]}, "ROUTING_UNAVAILABLE"),
])
async def test_osrm_failure_does_not_invent_routes(monkeypatch, data, code):
    monkeypatch.setattr(routing.settings, "OSRM_BASE_URL", "http://localhost:5000")
    response = SimpleNamespace(json=lambda: data, raise_for_status=lambda: None)
    monkeypatch.setattr(AsyncClient, "get", AsyncMock(return_value=response))
    with pytest.raises(RoutingProviderUnavailableError) as err:
        await routing.OSRMProvider().get_routes(ORIGIN, DESTINATION, 2)
    assert err.value.code == code


class _Result:
    def __init__(self, rows=(), scalar=None):
        self._rows = list(rows)
        self._scalar = scalar

    def all(self):
        return self._rows

    def scalar(self):
        return self._scalar


class _SpatialSession:
    def __init__(self, missing_geometry_count=0, rows=()):
        self.missing_geometry_count = missing_geometry_count
        self.rows = list(rows)
        self.queries = []

    async def execute(self, statement):
        self.queries.append(statement)
        if len(self.queries) == 1:
            return _Result(scalar=self.missing_geometry_count)
        return _Result(rows=self.rows)


class _FailingSpatialSession:
    async def execute(self, statement):
        raise RuntimeError("database unavailable")


def _hazard(status="reported", **overrides):
    values = {
        "id": uuid4(),
        "title": "Reported road defect",
        "hazard_type": "pothole",
        "severity": "high",
        "status": status,
        "source": "citizen_report",
        "latitude": 12.975,
        "longitude": 77.599,
        "created_at": datetime(2026, 1, 1, tzinfo=timezone.utc),
        "updated_at": datetime(2026, 1, 2, tzinfo=timezone.utc),
    }
    values.update(overrides)
    return SimpleNamespace(**values)


@pytest.fixture
def restore_app_overrides():
    original = app.dependency_overrides.copy()
    yield
    app.dependency_overrides.clear()
    app.dependency_overrides.update(original)


def _configure_endpoint(provider, db=None):
    async def fake_db():
        yield db or object()

    app.dependency_overrides[get_db] = fake_db
    app.dependency_overrides[get_selected_routing_provider] = lambda: provider


def _road_item():
    nodes = [{"location": [80.63 + i * 0.001, 16.5], "bearings": [0, 90, 180],
              "classes": ["toll"]} for i in range(5)]
    return {"distance": 2000, "duration": 300,
            "geometry": {"type": "LineString", "coordinates": [
                [80.63, 16.5], [80.635, 16.500001], [80.64, 16.5], [80.64, 16.51]]},
            "legs": [{"steps": [{"intersections": nodes + nodes[:1]}]}]}


def test_road_details_filter_noise_and_duplicates():
    item = _road_item()
    features = assessment.road_features(item)
    assert (features.sharp_bends, features.junctions, features.road_classes) == (1, 5, ["toll"])
    item["legs"][0]["steps"][0]["intersections"][0]["bearings"] = None
    assert assessment.road_features(item) is None


@pytest.mark.asyncio
@pytest.mark.parametrize("mode", ["ordinary", "tie", "truncated", "missing", "offline", "rain", "stale"])
async def test_route_indicators(restore_app_overrides, monkeypatch, mode):
    _configure_endpoint(routing.OSRMProvider())
    monkeypatch.setattr(routing.settings, "OSRM_BASE_URL", "http://localhost:5000")
    monkeypatch.setattr(assessment, "_rain_cache", {})
    first, second = _road_item(), _road_item()
    second["geometry"]["coordinates"][1][1] += 0.000001
    provider = SimpleNamespace(json=lambda: {"code": "Ok", "routes": [first, second]},
                               raise_for_status=lambda: None)
    rain = SimpleNamespace(raise_for_status=lambda: None, json=lambda: {
        "current": {"time": 0 if mode == "stale" else assessment.time.time(), "precipitation": 1.2},
        "current_units": {"precipitation": "mm"}})
    get = AsyncMock(side_effect=[provider, rain])
    monkeypatch.setattr(AsyncClient, "get", get)
    match = RouteHazardMatch(**vars(_hazard(source="yolo")), distance_from_route_meters=2)
    evidence = RouteHazardQueryResult(hazards=[match], has_more=mode == "truncated",
                                      missing_geometry_count=int(mode == "missing"))
    empty = RouteHazardQueryResult(hazards=[], has_more=False, missing_geometry_count=0)
    results = [SpatialServiceUnavailableError("offline") if mode == "offline" else evidence,
               evidence if mode == "tie" else empty]
    monkeypatch.setattr(spatial_service, "query_hazards_along_route", AsyncMock(side_effect=results))
    weather = mode in {"rain", "stale"}
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.post("/api/v1/routes/analyze", json={**REQUEST_BODY, "include_weather": weather})
    assert response.status_code == 200
    data = response.json()
    a, b = [r["assessment"] for r in data["routes"]]
    assert get.await_count == (2 if weather else 1)
    if mode in {"truncated", "missing", "offline"}:
        assert a is None and b is None and data["comparison_note"]
        return
    assert a["road_points"] == 2 and a["report_points"] == 6
    assert a["rank"] == (1 if mode == "tie" else 2) and b["rank"] == 1
    assert a["points"] == (11 if mode == "rain" else 8)
    if mode == "rain":
        assert get.await_args.kwargs["params"]["latitude"] == "16.5"
        assert b["rain_mm"] == 1.2 and len(assessment._rain_cache) == 1
        candidates = [RouteCandidate(**{k: r[k] for k in RouteCandidate.model_fields})
                      for r in data["routes"]]
        assert await assessment.route_rain(candidates) == [1.2, 1.2]
        assert get.await_count == 2
    if mode == "stale":
        assert a["rain_mm"] is None and "excluded" in data["comparison_note"]


@pytest.mark.asyncio
async def test_mock_provider_returns_deterministic_single_and_multiple_routes():
    provider = MockRoutingProvider()
    single = await provider.get_routes(ORIGIN, DESTINATION, 1)
    multiple = await provider.get_routes(ORIGIN, DESTINATION, 3)

    assert len(single) == 1
    assert len(multiple) == 3
    assert [route.provider_rank for route in multiple] == [1, 2, 3]
    assert all(route.provider_id == "mock-development-fixture" for route in multiple)
    assert all(route.is_mock for route in multiple)
    assert multiple[0].geometry.coordinates[0] == (
        ORIGIN.longitude,
        ORIGIN.latitude,
    )
    assert multiple[0].geometry.coordinates[-1] == (
        DESTINATION.longitude,
        DESTINATION.latitude,
    )
    assert multiple == await provider.get_routes(ORIGIN, DESTINATION, 3)


def test_provider_output_validation_rejects_bad_geometry_and_no_routes():
    provider = MockRoutingProvider()
    invalid_route = {
        "route_id": "invalid",
        "geometry": {"type": "LineString", "coordinates": [[200, 12], [77, 13]]},
        "distance_meters": 10,
        "estimated_duration_seconds": 2,
        "provider_rank": 1,
        "provider_id": provider.provider_id,
        "is_mock": True,
    }

    with pytest.raises(RoutingProviderUnavailableError, match="invalid route response"):
        normalize_provider_routes(provider, [invalid_route], 1)
    with pytest.raises(RoutingProviderUnavailableError) as exc_info:
        normalize_provider_routes(provider, [], 1)
    assert exc_info.value.code == "NO_ROUTE_FOUND"


def test_configured_provider_never_silently_falls_back_to_mock(monkeypatch):
    monkeypatch.setattr(routing.settings, "ROUTING_PROVIDER", "osrm")
    assert isinstance(routing.get_routing_provider(), routing.OSRMProvider)
    monkeypatch.setattr(routing.settings, "ROUTING_PROVIDER", "disabled")
    with pytest.raises(RoutingProviderUnavailableError, match="No routing provider"):
        routing.get_routing_provider()

    monkeypatch.setattr(routing.settings, "ROUTING_PROVIDER", "mock")
    monkeypatch.setattr(routing.settings, "ENVIRONMENT", "production")
    with pytest.raises(RoutingProviderUnavailableError, match="only in development"):
        routing.get_routing_provider()

    monkeypatch.setattr(routing.settings, "ENVIRONMENT", "development")
    assert isinstance(routing.get_routing_provider(), MockRoutingProvider)


@pytest.mark.asyncio
async def test_route_corridor_query_uses_geography_and_preserves_actual_hazard_fields():
    hazard = _hazard(status="verified", source="authority")
    db = _SpatialSession(
        missing_geometry_count=2,
        rows=[(hazard, 12.6)],
    )

    result = await spatial_service.query_hazards_along_route(
        db,
        GeoJSONLineString(
            coordinates=[
                (ORIGIN.longitude, ORIGIN.latitude),
                (DESTINATION.longitude, DESTINATION.latitude),
            ]
        ),
        corridor_width_meters=30,
    )

    query = str(db.queries[1]).lower()
    assert "st_dwithin" in query
    assert "st_distance" in query
    assert "geography" in query
    assert "geom is not null" in query
    assert "st_makepoint(hazards.longitude, hazards.latitude)" in query
    assert "st_setsrid" in query and "case when" in query
    assert "is not true" in str(db.queries[0]).lower()
    assert result.has_more is False
    assert result.missing_geometry_count == 2
    assert len(result.hazards) == 1
    assert result.hazards[0].id == hazard.id
    assert result.hazards[0].status == "verified"
    assert result.hazards[0].source == "authority"
    assert result.hazards[0].distance_from_route_meters == 12.6


@pytest.mark.asyncio
async def test_route_corridor_empty_outside_matches_and_status_policy():
    db = _SpatialSession(missing_geometry_count=0, rows=[])
    result = await spatial_service.query_hazards_along_route(
        db,
        GeoJSONLineString(
            coordinates=[
                (ORIGIN.longitude, ORIGIN.latitude),
                (DESTINATION.longitude, DESTINATION.latitude),
            ]
        ),
        corridor_width_meters=30,
    )
    query = db.queries[1]
    compiled = query.compile()
    values = list(compiled.params.values())

    assert result.hazards == []
    assert result.has_more is False
    assert result.missing_geometry_count == 0
    assert ROUTE_HAZARD_ACTIVE_STATUSES == ("reported", "verified", "in_progress")
    assert any(
        isinstance(value, (list, tuple)) and tuple(value) == ROUTE_HAZARD_ACTIVE_STATUSES
        for value in values
    )


@pytest.mark.asyncio
async def test_route_corridor_result_limit_deduplicates_and_reports_has_more():
    first = _hazard()
    second = _hazard()
    db = _SpatialSession(
        rows=[
            (first, 5.0),
            (first, 5.0),
            (second, 10.0),
        ]
    )

    result = await spatial_service.query_hazards_along_route(
        db,
        GeoJSONLineString(
            coordinates=[
                (ORIGIN.longitude, ORIGIN.latitude),
                (DESTINATION.longitude, DESTINATION.latitude),
            ]
        ),
        limit=1,
    )

    assert len(result.hazards) == 1
    assert result.hazards[0].id == first.id
    assert result.has_more is True
    assert "limit" in str(db.queries[1]).lower()


@pytest.mark.asyncio
async def test_route_corridor_query_failure_is_not_an_empty_result():
    with pytest.raises(SpatialServiceUnavailableError):
        await spatial_service.query_hazards_along_route(
            _FailingSpatialSession(),
            GeoJSONLineString(
                coordinates=[
                    (ORIGIN.longitude, ORIGIN.latitude),
                    (DESTINATION.longitude, DESTINATION.latitude),
                ]
            ),
        )


@pytest.mark.asyncio
async def test_route_analysis_success_includes_mock_warning_and_database_evidence(
    restore_app_overrides, monkeypatch
):
    hazard = _hazard()
    _configure_endpoint(
        MockRoutingProvider(),
        db=_SpatialSession(rows=[(hazard, 12.0)]),
    )
    monkeypatch.setattr(
        spatial_service,
        "query_hazards_along_route",
        AsyncMock(
            return_value=RouteHazardQueryResult(
                hazards=[
                    RouteHazardMatch(
                        id=hazard.id,
                        title=hazard.title,
                        hazard_type=hazard.hazard_type,
                        severity=hazard.severity,
                        status=hazard.status,
                        source=hazard.source,
                        latitude=hazard.latitude,
                        longitude=hazard.longitude,
                        created_at=hazard.created_at,
                        updated_at=hazard.updated_at,
                        distance_from_route_meters=12.0,
                    )
                ],
                has_more=False,
                missing_geometry_count=0,
            )
        ),
    )

    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.post("/api/v1/routes/analyze", json=REQUEST_BODY)

    assert response.status_code == 200
    data = response.json()
    assert data["is_mock"] is True
    assert all(r["assessment"] is None for r in data["routes"])
    assert all(r["historical_crash_areas"] == [] for r in data["routes"])
    assert any("Development fixture only" in warning for warning in data["warnings"])
    assert len(data["routes"]) == 2
    assert data["routes"][0]["hazard_evidence"]["state"] == "available"
    assert data["routes"][0]["hazard_evidence"]["hazards"][0]["status"] == "reported"
    assert "safety_score" not in data
    assert "risk_prediction" not in data


@pytest.mark.asyncio
async def test_route_analysis_hazard_query_unavailable_preserves_route_geometry(
    restore_app_overrides, monkeypatch
):
    _configure_endpoint(MockRoutingProvider())

    async def unavailable(*args, **kwargs):
        raise SpatialServiceUnavailableError("database unavailable")

    monkeypatch.setattr(spatial_service, "query_hazards_along_route", unavailable)
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.post("/api/v1/routes/analyze", json=REQUEST_BODY)

    assert response.status_code == 200
    route = response.json()["routes"][0]
    assert route["geometry"]["type"] == "LineString"
    assert route["hazard_evidence"]["state"] == "unavailable"
    assert route["hazard_evidence"]["hazards"] is None
    assert route["hazard_evidence"]["returned_count"] is None


@pytest.mark.asyncio
async def test_route_analysis_successful_empty_evidence_is_not_unavailable(
    restore_app_overrides, monkeypatch
):
    _configure_endpoint(MockRoutingProvider())
    monkeypatch.setattr(
        spatial_service,
        "query_hazards_along_route",
        AsyncMock(
            return_value=RouteHazardQueryResult(
                hazards=[],
                has_more=False,
                missing_geometry_count=0,
            )
        ),
    )
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.post("/api/v1/routes/analyze", json=REQUEST_BODY)

    evidence = response.json()["routes"][0]["hazard_evidence"]
    assert response.status_code == 200
    assert evidence["state"] == "available"
    assert evidence["hazards"] == []
    assert evidence["returned_count"] == 0
    assert "not mean the route is hazard-free" in evidence["message"]


@pytest.mark.parametrize(("points", "expected"), [
    ([(83.17, 17.685), (83.22, 17.685), (83.17, 17.685)], ["G1", "G2"]),
    ([(83.20, 17.69), (83.21, 17.69)], []),
    ([(83.357, 17.809), (83.357, 17.821)], ["P1"]),
    ([(80.64, 16.50), (80.67, 16.52)], []),
    ([(17.685, 83.17), (17.685, 83.22)], []),
    ([(179.9, 17.685), (-179.9, 17.685)], []),
])
def test_historical_area_intersection(points, expected):
    matches = historical_areas(GeoJSONLineString(coordinates=points))
    assert [area.area_id for area in matches] == expected


@pytest.mark.asyncio
async def test_vizag_route_areas_are_separate_from_local_reports(restore_app_overrides, monkeypatch):
    class RecordedGeometry:
        provider_id = "osrm"
        is_mock = False
        warning = None

        async def get_routes(self, origin, destination, alternative_count):
            return [RouteCandidate(
                route_id="segment", provider_id="osrm", provider_rank=1, is_mock=False,
                geometry=GeoJSONLineString(coordinates=[(83.17, 17.685), (83.195, 17.685)]),
                distance_meters=2700, estimated_duration_seconds=300,
            )]

    _configure_endpoint(RecordedGeometry())
    monkeypatch.setattr(spatial_service, "query_hazards_along_route",
                        AsyncMock(side_effect=SpatialServiceUnavailableError("offline")))
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.post("/api/v1/routes/analyze", json={
            **REQUEST_BODY, "origin": {"latitude": 17.685, "longitude": 83.17},
            "destination": {"latitude": 17.685, "longitude": 83.195},
        })
    assert response.status_code == 200
    route = response.json()["routes"][0]
    assert route["hazard_evidence"]["state"] == "unavailable"
    assert [area["area_id"] for area in route["historical_crash_areas"]] == ["G1"]
    assert "risk_prediction" not in route


@pytest.mark.asyncio
async def test_route_analysis_provider_unavailable_returns_typed_error(
    restore_app_overrides, monkeypatch
):
    class UnavailableProvider:
        provider_id = "osrm"
        is_mock = False
        warning = None

        async def get_routes(self, origin, destination, alternative_count):
            raise RoutingProviderUnavailableError("provider unavailable")

    _configure_endpoint(UnavailableProvider())
    query = AsyncMock()
    monkeypatch.setattr(spatial_service, "query_hazards_along_route", query)
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.post("/api/v1/routes/analyze", json=REQUEST_BODY)

    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "ROUTING_UNAVAILABLE"
    assert "routes" not in response.json()
    query.assert_not_awaited()


@pytest.mark.asyncio
async def test_route_analysis_rejects_invalid_coordinates_and_corridor_width(
    restore_app_overrides,
):
    _configure_endpoint(MockRoutingProvider())
    invalid_coordinates = {
        **REQUEST_BODY,
        "origin": {"latitude": 91, "longitude": 77.5946},
    }
    invalid_width = {**REQUEST_BODY, "corridor_width_meters": 1001}
    invalid_alternative_count = {**REQUEST_BODY, "alternative_count": 4}

    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        coordinates_response = await client.post(
            "/api/v1/routes/analyze", json=invalid_coordinates
        )
        width_response = await client.post(
            "/api/v1/routes/analyze", json=invalid_width
        )
        alternatives_response = await client.post(
            "/api/v1/routes/analyze", json=invalid_alternative_count
        )

    assert coordinates_response.status_code == 422
    assert width_response.status_code == 422
    assert alternatives_response.status_code == 422
