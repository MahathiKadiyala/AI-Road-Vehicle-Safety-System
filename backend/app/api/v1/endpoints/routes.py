"""Route safety analysis endpoints."""
import logging
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.ap_crash_areas import historical_areas
from app.core.route_assessment import rank_routes, route_rain
from app.core.database import get_db
from app.core.routing import (
    RoutingProvider,
    RoutingProviderUnavailableError,
    get_routing_provider,
    normalize_provider_routes,
)
from app.core.spatial import (
    SpatialServiceError,
    spatial_service,
)
from app.schemas.routes import (
    AnalyzedRoute,
    RouteAnalysisRequest,
    RouteAnalysisResponse,
    RouteHazardEvidence,
)

logger = logging.getLogger("roadsafety.api.routes")

router = APIRouter(prefix="/routes", tags=["Route Safety"])


def get_selected_routing_provider() -> RoutingProvider:
    """Resolve the configured provider into a typed API error if unavailable."""
    try:
        return get_routing_provider()
    except RoutingProviderUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": exc.code, "message": str(exc)},
        ) from exc


@router.post(
    "/analyze",
    response_model=RouteAnalysisResponse,
    summary="Compare driving routes and match reported hazards",
)
async def analyze_routes(
    request: RouteAnalysisRequest,
    provider: RoutingProvider = Depends(get_selected_routing_provider),
    db: AsyncSession = Depends(get_db),
) -> RouteAnalysisResponse:
    """Return provider routes with bounded, database-backed hazard evidence."""
    try:
        provider_routes = await provider.get_routes(
            request.origin,
            request.destination,
            request.alternative_count,
        )
        routes = normalize_provider_routes(
            provider,
            provider_routes,
            request.alternative_count,
        )
    except RoutingProviderUnavailableError as exc:
        logger.warning("Route provider unavailable (%s): %s", exc.code, exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": exc.code, "message": str(exc)},
        ) from exc

    corridor_width = (
        request.corridor_width_meters
        if request.corridor_width_meters is not None
        else settings.ROUTE_CORRIDOR_WIDTH_METERS
    )
    response_warnings: List[str] = [
        "Hazard evidence is not a safety score, accident prediction, or guarantee that a route is hazard-free."
    ]
    if provider.warning:
        response_warnings.append(provider.warning)

    rain = await route_rain(routes) if request.include_weather and len(routes) > 1 else None
    analyzed_routes: List[AnalyzedRoute] = []
    for route in routes:
        try:
            query_result = await spatial_service.query_hazards_along_route(
                db=db,
                route_geometry=route.geometry,
                corridor_width_meters=corridor_width,
                limit=settings.ROUTE_HAZARD_RESULT_LIMIT,
            )
        except SpatialServiceError as exc:
            logger.warning("Route hazard evidence is unavailable: %s", exc)
            evidence = RouteHazardEvidence(
                state="unavailable",
                hazards=None,
                returned_count=None,
                has_more=None,
                missing_geometry_count=None,
                message="Hazard evidence could not be retrieved for this route.",
                coverage_limitations=[
                    "No conclusion can be drawn about hazards along this route while the database query is unavailable."
                ],
            )
        else:
            coverage_limitations = [
                "Active reports use stored geometry or a temporary point from valid coordinates.",
                "An authority-assigned 'verified' status is a workflow label, not independent physical verification.",
            ]
            if query_result.missing_geometry_count:
                coverage_limitations.append(
                    f"{query_result.missing_geometry_count} active report(s) have no usable location."
                )
            if not query_result.hazards:
                message = (
                    "No matching active hazard reports were found in this database for this corridor. "
                    "This does not mean the route is hazard-free."
                )
            else:
                message = (
                    "Matching active hazard reports from this database are listed below; "
                    "this is not an exhaustive safety assessment."
                )
            evidence = RouteHazardEvidence(
                state="available",
                hazards=query_result.hazards,
                returned_count=len(query_result.hazards),
                has_more=query_result.has_more,
                missing_geometry_count=query_result.missing_geometry_count,
                message=message,
                coverage_limitations=coverage_limitations,
            )
        analyzed_routes.append(
            AnalyzedRoute(
                **route.model_dump(),
                hazard_evidence=evidence,
                historical_crash_areas=[] if provider.is_mock or route.is_mock else historical_areas(route.geometry),
            )
        )

    note = rank_routes(analyzed_routes, rain)
    if request.include_weather and rain is None and any(r.assessment for r in analyzed_routes):
        note = " ".join(filter(None, [note, "Weather unavailable. Rain excluded for all routes."]))
    return RouteAnalysisResponse(
        comparison_note=note,
        provider_id=provider.provider_id,
        is_mock=provider.is_mock,
        corridor_width_meters=corridor_width,
        warnings=response_warnings,
        routes=analyzed_routes,
    )
