"""FastAPI Application Entry Point."""
import os
import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.core.config import settings
from app.core.database import check_database_connectivity
from app.api.v1.router import api_router
from app.api.v1.endpoints.health import get_health_status
from app.schemas.health import HealthResponse

# Configure logging
logging.basicConfig(
    level=logging.INFO if not settings.DEBUG else logging.DEBUG,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s"
)
logger = logging.getLogger("roadsafety.main")


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application startup and shutdown events."""
    logger.info(f"Starting {settings.PROJECT_NAME} (v{settings.VERSION})...")
    logger.info(f"Environment: {settings.ENVIRONMENT} | Debug: {settings.DEBUG}")

    # Ensure uploads directory exists
    os.makedirs(settings.UPLOAD_DIR, exist_ok=True)

    # Schema changes are applied explicitly through reviewed Alembic migrations.
    logger.info("Checking database connectivity...")
    db_status = await check_database_connectivity()
    if db_status.get("connected"):
        logger.info(
            "Database connected; PostGIS %s.",
            "enabled" if db_status.get("postgis_enabled") else "not enabled",
        )
    else:
        logger.warning("Database is unavailable: %s", db_status.get("error"))

    yield

    logger.info("Shutting down application...")


# FastAPI Application Instance
app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    description=(
        "AI-Powered Road and Vehicle Safety System backend API. "
        "Provides road hazard tracking, preliminary vehicle assessment, "
        "and emergency hospital advisory services."
    ),
    openapi_url=f"{settings.API_V1_PREFIX}/openapi.json",
    docs_url=f"{settings.API_V1_PREFIX}/docs",
    redoc_url=f"{settings.API_V1_PREFIX}/redoc",
    lifespan=lifespan
)

@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    # Validation input may include the whole registration payload, including passwords.
    if request.url.path.startswith(f"{settings.API_V1_PREFIX}/auth/"):
        return JSONResponse(status_code=422, content={"detail": [
            {key: error[key] for key in ("loc", "msg", "type")}
            for error in exc.errors()
        ]})
    return await request_validation_exception_handler(request, exc)


# Global exception handler to prevent leaking internal stack traces or paths
@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.error(f"Unhandled exception during {request.method} {request.url.path}: {exc}", exc_info=True)
    return JSONResponse(
        status_code=500,
        content={"detail": "An internal server error occurred. Please try again later."},
    )


# Security headers middleware (OWASP recommendations)
@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-XSS-Protection"] = "1; mode=block"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


# CORS Middleware Configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
    allow_headers=["Content-Type", "Authorization", "Accept", "X-Requested-With"],
)

# Root-level health endpoint for easy monitoring (GET /health)
@app.get("/health", response_model=HealthResponse, tags=["Health"])
async def root_health():
    """Root health endpoint."""
    return await get_health_status()

# Include API v1 routes
app.include_router(api_router, prefix=settings.API_V1_PREFIX)

# Ensure upload directory exists and mount static uploads route
os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
app.mount("/static/uploads", StaticFiles(directory=settings.UPLOAD_DIR), name="uploads")
