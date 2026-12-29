"""Schemas for route-safety analysis and provider-normalized route data."""
from datetime import datetime
from typing import List, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, FiniteFloat, field_validator, model_validator


class RouteCoordinate(BaseModel):
    """A WGS84 coordinate expressed as latitude and longitude."""

    model_config = ConfigDict(extra="forbid")

    latitude: FiniteFloat = Field(..., ge=-90.0, le=90.0)
    longitude: FiniteFloat = Field(..., ge=-180.0, le=180.0)


class GeoJSONLineString(BaseModel):
    """GeoJSON LineString; coordinate pairs are always [longitude, latitude]."""

    model_config = ConfigDict(extra="forbid")

    type: Literal["LineString"] = "LineString"
    coordinates: List[tuple[FiniteFloat, FiniteFloat]]

    @field_validator("coordinates")
    @classmethod
    def validate_coordinates(
        cls, coordinates: List[tuple[FiniteFloat, FiniteFloat]]
    ) -> List[tuple[FiniteFloat, FiniteFloat]]:
        if len(coordinates) < 2:
            raise ValueError("A route LineString must contain at least two coordinates.")
        for longitude, latitude in coordinates:
            if not -180.0 <= longitude <= 180.0:
                raise ValueError("GeoJSON longitude must be between -180 and 180.")
            if not -90.0 <= latitude <= 90.0:
                raise ValueError("GeoJSON latitude must be between -90 and 90.")
        if len(set(coordinates)) < 2:
            raise ValueError("A route LineString must contain at least two distinct coordinates.")
        return coordinates


class RouteAnalysisRequest(BaseModel):
    """Coordinates and bounded evidence settings for route analysis."""

    model_config = ConfigDict(extra="forbid")

    origin: RouteCoordinate
    destination: RouteCoordinate
    alternative_count: int = Field(default=2, ge=1, le=3)
    include_weather: bool = False
    corridor_width_meters: Optional[FiniteFloat] = Field(
        default=None,
        ge=1.0,
        le=1000.0,
        description="Route evidence corridor width in meters; default is configured by the server.",
    )

    @model_validator(mode="after")
    def validate_distinct_endpoints(self) -> "RouteAnalysisRequest":
        if self.origin == self.destination:
            raise ValueError("Origin and destination must be different coordinates.")
        return self


class RoadFeatures(BaseModel):
    junctions: int = Field(ge=0)
    sharp_bends: int = Field(ge=0)
    road_classes: list[str]


class RouteAssessment(BaseModel):
    report_points: int = Field(ge=0)
    road_points: int = Field(ge=0)
    rain_mm: Optional[FiniteFloat] = Field(default=None, ge=0)
    rain_points: int = Field(ge=0)
    points: int = Field(ge=0)
    rank: int = Field(ge=1)


class RouteCandidate(BaseModel):
    """A route normalized from a routing provider."""

    model_config = ConfigDict(extra="forbid")

    route_id: str = Field(..., min_length=1, max_length=100)
    geometry: GeoJSONLineString
    distance_meters: FiniteFloat = Field(..., gt=0.0)
    estimated_duration_seconds: FiniteFloat = Field(..., gt=0.0)
    provider_rank: int = Field(..., ge=1)
    road_features: Optional[RoadFeatures] = None
    provider_id: str = Field(..., min_length=1, max_length=80)
    is_mock: bool


class RouteHazardMatch(BaseModel):
    """An actual hazard record matched to a route corridor."""

    id: UUID
    title: str
    hazard_type: str
    severity: str
    status: str
    source: str
    latitude: FiniteFloat = Field(..., ge=-90.0, le=90.0)
    longitude: FiniteFloat = Field(..., ge=-180.0, le=180.0)
    created_at: datetime
    updated_at: datetime
    distance_from_route_meters: FiniteFloat = Field(..., ge=0.0)


class RouteHazardQueryResult(BaseModel):
    """Internal result from a bounded PostGIS route-corridor query."""

    hazards: List[RouteHazardMatch]
    has_more: bool
    missing_geometry_count: int = Field(..., ge=0)


class RouteHazardEvidence(BaseModel):
    """Hazard evidence status for a single route."""

    state: Literal["available", "unavailable"]
    hazards: Optional[List[RouteHazardMatch]] = None
    returned_count: Optional[int] = Field(default=None, ge=0)
    has_more: Optional[bool] = None
    missing_geometry_count: Optional[int] = Field(default=None, ge=0)
    message: str
    coverage_limitations: List[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_evidence_shape(self) -> "RouteHazardEvidence":
        if self.state == "available":
            if (
                self.hazards is None
                or self.returned_count is None
                or self.has_more is None
                or self.missing_geometry_count is None
            ):
                raise ValueError("Available evidence requires a complete query result.")
            if self.returned_count != len(self.hazards):
                raise ValueError("Evidence returned_count must match the returned hazard list.")
        elif any(
            value is not None
            for value in (
                self.hazards,
                self.returned_count,
                self.has_more,
                self.missing_geometry_count,
            )
        ):
            raise ValueError("Unavailable evidence must not imply hazard query results.")
        return self


class HistoricalCrashArea(BaseModel):
    """Published cluster bounds, expressed as west, south, east, north."""

    area_id: str
    locality: str
    bounds: tuple[float, float, float, float]
    study_years: str
    source: str


class AnalyzedRoute(RouteCandidate):
    """A provider route plus its hazard-evidence query result."""

    hazard_evidence: RouteHazardEvidence
    assessment: Optional[RouteAssessment] = None
    historical_crash_areas: List[HistoricalCrashArea] = Field(default_factory=list)


class RouteAnalysisResponse(BaseModel):
    """Route candidates and their database-backed hazard evidence."""

    provider_id: str
    comparison_note: Optional[str] = None
    is_mock: bool
    corridor_width_meters: FiniteFloat = Field(..., ge=1.0, le=1000.0)
    warnings: List[str] = Field(default_factory=list)
    routes: List[AnalyzedRoute] = Field(..., min_length=1)
