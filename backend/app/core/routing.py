"""Routing-provider boundary and explicitly selected development fixtures."""
import asyncio
import math
import time

import httpx
from typing import List, Optional, Protocol, Sequence

from pydantic import ValidationError

from app.core.config import settings
from app.core.route_assessment import road_features
from app.core.spatial import haversine_distance_meters
from app.schemas.routes import RouteCandidate, RouteCoordinate, GeoJSONLineString

MOCK_PROVIDER_WARNING = (
    "Development fixture only: route geometry, distance, and duration are synthetic; "
    "they are not real routes or travel-time estimates."
)


class RoutingProviderUnavailableError(Exception):
    """Raised when a configured routing provider cannot supply valid routes."""

    def __init__(self, message: str, code: str = "ROUTING_UNAVAILABLE") -> None:
        super().__init__(message)
        self.code = code


class RoutingProvider(Protocol):
    """Interface implemented by route providers."""

    provider_id: str
    is_mock: bool
    warning: Optional[str]

    async def get_routes(
        self,
        origin: RouteCoordinate,
        destination: RouteCoordinate,
        alternative_count: int,
    ) -> Sequence[RouteCandidate]:
        """Return provider results before route-corridor analysis."""


class MockRoutingProvider:
    """Create deterministic synthetic routes for development and tests only."""

    provider_id = "mock-development-fixture"
    is_mock = True
    warning = MOCK_PROVIDER_WARNING

    async def get_routes(
        self,
        origin: RouteCoordinate,
        destination: RouteCoordinate,
        alternative_count: int,
    ) -> List[RouteCandidate]:
        if not 1 <= alternative_count <= 3:
            raise RoutingProviderUnavailableError(
                "The requested number of route alternatives is unsupported."
            )

        midpoint_lat = (origin.latitude + destination.latitude) / 2.0
        midpoint_lon = (origin.longitude + destination.longitude) / 2.0
        cos_latitude = max(abs(math.cos(math.radians(midpoint_lat))), 0.01)
        east_delta_meters = (
            (destination.longitude - origin.longitude) * 111320.0 * cos_latitude
        )
        north_delta_meters = (
            (destination.latitude - origin.latitude) * 111320.0
        )
        vector_length = math.hypot(east_delta_meters, north_delta_meters)

        routes: List[RouteCandidate] = []
        for rank in range(1, alternative_count + 1):
            direction = -1.0 if rank % 2 else 1.0
            offset_meters = direction * 15.0 * rank
            if vector_length > 0.0:
                perpendicular_east = -north_delta_meters / vector_length
                perpendicular_north = east_delta_meters / vector_length
            else:
                perpendicular_east = 1.0
                perpendicular_north = 0.0

            waypoint_lat = midpoint_lat + (
                perpendicular_north * offset_meters / 111320.0
            )
            waypoint_lon = midpoint_lon + (
                perpendicular_east * offset_meters / (111320.0 * cos_latitude)
            )
            waypoint_lat = min(89.999999, max(-89.999999, waypoint_lat))
            waypoint_lon = min(179.999999, max(-179.999999, waypoint_lon))
            coordinates = [
                (origin.longitude, origin.latitude),
                (waypoint_lon, waypoint_lat),
                (destination.longitude, destination.latitude),
            ]

            distance_meters = sum(
                haversine_distance_meters(
                    coordinates[index][1],
                    coordinates[index][0],
                    coordinates[index + 1][1],
                    coordinates[index + 1][0],
                )
                for index in range(len(coordinates) - 1)
            )
            routes.append(
                RouteCandidate(
                    route_id=f"mock-route-{rank}",
                    geometry=GeoJSONLineString(coordinates=coordinates),
                    distance_meters=max(distance_meters, 0.01),
                    estimated_duration_seconds=max(distance_meters / 8.0, 0.01),
                    provider_rank=rank,
                    provider_id=self.provider_id,
                    is_mock=True,
                )
            )
        return routes


class OSRMProvider:
    provider_id = "osrm"
    is_mock = False
    warning = None
    _lock = asyncio.Lock()
    _last_request = 0.0

    async def get_routes(self, origin, destination, alternative_count):
        points = ";".join(f"{p.longitude:.6f},{p.latitude:.6f}" for p in (origin, destination))
        base = settings.OSRM_BASE_URL.rstrip("/")
        url = f"{base}/route/v1/driving/{points}"
        params = {"geometries": "geojson", "overview": "full", "steps": "true",
                  "alternatives": "true" if alternative_count > 1 else "false",
                  "generate_hints": "false"}
        try:
            async with httpx.AsyncClient(timeout=settings.ROUTING_HTTP_TIMEOUT_SECONDS,
                                         headers={"User-Agent": "RoadSafety/1.0"}) as client:
                if base.startswith("https://routing.openstreetmap.de/"):
                    async with self._lock:
                        await asyncio.sleep(max(0, 1.05 - (time.monotonic() - self._last_request)))
                        type(self)._last_request = time.monotonic()
                        response = await client.get(url, params=params)
                else:
                    response = await client.get(url, params=params)
            data = response.json()
            if data.get("code") in ("NoRoute", "NoSegment"):
                raise RoutingProviderUnavailableError("No driving route found. Move the pins closer to a road.", "NO_ROUTE_FOUND")
            response.raise_for_status()
            if data.get("code") != "Ok" or not isinstance(data.get("routes"), list):
                raise ValueError("Invalid routing response")
            return [RouteCandidate(
                route_id=f"osrm-{rank}", provider_id=self.provider_id, provider_rank=rank,
                is_mock=False, distance_meters=item["distance"],
                estimated_duration_seconds=item["duration"], geometry=item["geometry"],
                road_features=road_features(item),
            ) for rank, item in enumerate(data["routes"][:alternative_count], 1)]
        except (httpx.HTTPError, KeyError, TypeError, AttributeError, ValueError) as exc:
            raise RoutingProviderUnavailableError("Driving routes are currently unavailable.") from exc


def get_routing_provider() -> RoutingProvider:
    """Build only the explicitly configured provider; never fall back to mock."""

    if settings.ROUTING_PROVIDER == "mock":
        if settings.ENVIRONMENT.strip().lower() not in {
            "development",
            "dev",
            "test",
            "testing",
        }:
            raise RoutingProviderUnavailableError(
                "The mock routing provider is permitted only in development or testing."
            )
        return MockRoutingProvider()
    if settings.ROUTING_PROVIDER == "osrm":
        return OSRMProvider()
    raise RoutingProviderUnavailableError("No routing provider is enabled.")


def normalize_provider_routes(
    provider: RoutingProvider,
    provider_routes: Sequence[RouteCandidate],
    requested_count: int,
) -> List[RouteCandidate]:
    """Validate route-provider output and reject malformed or mismatched results."""

    if not isinstance(provider_routes, (list, tuple)):
        raise RoutingProviderUnavailableError(
            "The routing provider returned an invalid response."
        )
    if not provider_routes:
        raise RoutingProviderUnavailableError(
            "The routing provider found no route for the requested endpoints.",
            code="NO_ROUTE_FOUND",
        )

    normalized: List[RouteCandidate] = []
    try:
        for route in provider_routes:
            candidate = RouteCandidate.model_validate(route)
            if (
                candidate.provider_id != provider.provider_id
                or candidate.is_mock is not provider.is_mock
            ):
                raise RoutingProviderUnavailableError(
                    "The routing provider returned inconsistent provider metadata."
                )
            normalized.append(candidate)
    except (ValidationError, TypeError, ValueError) as exc:
        raise RoutingProviderUnavailableError(
            "The routing provider returned an invalid route response."
        ) from exc

    if not normalized:
        raise RoutingProviderUnavailableError(
            "The routing provider found no route for the requested endpoints.",
            code="NO_ROUTE_FOUND",
        )
    ranks = [route.provider_rank for route in normalized]
    if len(set(ranks)) != len(ranks):
        raise RoutingProviderUnavailableError(
            "The routing provider returned duplicate route ranks."
        )
    return sorted(normalized, key=lambda route: route.provider_rank)[:requested_count]
