"""Application settings, read from environment variables or the private backend/.env file."""
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL

BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore", env_ignore_empty=True)

    # A closed list, because a typo such as "prod" would otherwise run without the production protections.
    environment: Literal["development", "test", "production"] = "development"
    frontend_url: str = "http://localhost:5173"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    db_host: str = "127.0.0.1"
    db_port: int = 3306
    db_name: str = "gov_project"
    db_user: str = ""
    db_password: SecretStr = SecretStr("")
    db_ssl_ca: str | None = None

    jwt_secret: SecretStr = Field(min_length=32)
    jwt_expire_minutes: int = 60 * 12

    upload_dir: Path = BACKEND_DIR / "private_uploads"
    max_image_mb: int = 12
    max_model_mb: int = 60
    max_images_per_building: int = 60
    max_buildings_per_user: int = 50

    redis_url: str | None = None
    colmap_path: str | None = None
    meshroom_path: str | None = None
    blender_path: str | None = None

    # Heuristic thresholds for the solar health demo (relative shortfall, percent).
    health_attention_pct: float = 15
    health_significant_pct: float = 30

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    @property
    def database_url(self) -> URL:
        return URL.create(
            "mysql+pymysql",
            username=self.db_user or None,
            password=self.db_password.get_secret_value() or None,
            host=self.db_host,
            port=self.db_port,
            database=self.db_name,
            query={"charset": "utf8mb4"},
        )

    @property
    def cors_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
