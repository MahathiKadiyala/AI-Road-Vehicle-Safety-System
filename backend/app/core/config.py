"""Application configuration using Pydantic Settings."""
import secrets
from pathlib import Path
from typing import List, Literal
from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_DIR = Path(__file__).resolve().parent.parent.parent


class Settings(BaseSettings):
    """Application settings with environment variable overrides."""
    
    model_config = SettingsConfigDict(
        env_file=(_BACKEND_DIR / ".env", ".env"),
        env_file_encoding="utf-8",
        case_sensitive=False,
        hide_input_in_errors=True,
        extra="ignore"
    )

    # Core project metadata
    PROJECT_NAME: str = "AI-Powered Road and Vehicle Safety System"
    VERSION: str = "0.1.0"
    ENVIRONMENT: str = "development"
    DEBUG: bool = True
    API_V1_PREFIX: str = "/api/v1"

    # CORS
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Database
    DATABASE_URL: str = Field(
        default="postgresql+asyncpg://postgres:postgres@localhost:5432/roadsafety_db",
        description="Async PostgreSQL connection string."
    )

    # Storage
    STORAGE_BACKEND: str = "local"
    UPLOAD_DIR: str = "static/uploads"
    MAX_UPLOAD_SIZE_MB: int = 10

    # Security
    SECRET_KEY: str = Field(default="", repr=False, exclude=True)
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 1440

    # Machine Learning (Phase 3 Road Damage Detection)
    ROAD_DAMAGE_MODEL_PATH: str = "app/ml/artifacts/road_damage_yolo.pt"
    ML_DEVICE: str = "cpu"
    DAMAGE_IMAGE_SIZE: int = Field(default=320, ge=32, le=2048, multiple_of=32)
    DAMAGE_CONFIDENCE_THRESHOLD: float = 0.25

    # Route analysis (mock is opt-in; OSRM remains a future local adapter)
    ROUTING_PROVIDER: Literal["disabled", "mock", "osrm"] = "disabled"
    OSRM_BASE_URL: str = "http://127.0.0.1:5000"
    ROUTING_HTTP_TIMEOUT_SECONDS: float = Field(default=3.0, gt=0.0, le=60.0)
    ROUTE_CORRIDOR_WIDTH_METERS: float = Field(default=30.0, ge=1.0, le=1000.0)
    ROUTE_HAZARD_RESULT_LIMIT: int = Field(default=100, ge=1, le=500)

    @model_validator(mode="after")
    def validate_security(self):
        local = self.ENVIRONMENT.strip().lower() in {"development", "test", "testing", "local"}
        key = self.SECRET_KEY.strip()
        if not local:
            if len(key) < 64:
                raise ValueError("Set SECRET_KEY to at least 64 random characters outside development")
            self.DEBUG = False
        elif not key or key == "temporary_development_secret_key_change_in_production":
            key = secrets.token_urlsafe(48)
        self.SECRET_KEY = key
        return self

    @property
    def cors_origins_list(self) -> List[str]:
        """Convert comma-separated origins into a trimmed list.

        Defaults to local client origins if unset or wildcard to prevent invalid
        CORS configurations when allow_credentials=True.
        """
        if not self.CORS_ORIGINS or self.CORS_ORIGINS.strip() == "*":
            return ["http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:3000"]
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]


settings = Settings()
