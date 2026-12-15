"""Configuración centralizada cargada desde variables de entorno / archivo .env."""

from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Variables de configuración para la integración con pey y el servidor."""

    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parent.parent / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    pey_api_key: str = Field(default="", description="API Key Bearer de pey")
    pey_webhook_secret: str = Field(
        default="",
        description="Secreto Standard Webhooks proporcionado por pey (ej. whsec_...)",
    )
    pey_base_url: str = Field(
        default="https://api.pey.mx",
        description="URL base de la API de producción de pey",
    )
    pey_bank_account_id: str | None = Field(
        default=None,
        description="ULID opcional de cuenta bancaria registrada en pey",
    )
    pey_timeout_seconds: float = Field(default=15.0, ge=1.0, le=60.0)
    pey_webhook_tolerance_seconds: int = Field(default=300, ge=30, le=600)

    allowed_origins: str = Field(default="*")
    allowed_origin_regex: str = Field(
        default="",
        description="Regex opcional para orígenes CORS (ej. ^https://.*\\.vercel\\.app$)",
    )
    payment_store_path: str = Field(default="data/ambulante_payments.db")
    database_url: str | None = Field(
        default=None,
        description="URL de PostgreSQL para Railway (preparada para siguiente fase)",
    )

    @property
    def cors_origins(self) -> list[str]:
        origins = [origin.strip() for origin in self.allowed_origins.split(",") if origin.strip()]
        return origins or ["*"]

    @property
    def has_pey_api_key(self) -> bool:
        return bool(self.pey_api_key.strip())

    @property
    def has_webhook_secret(self) -> bool:
        return bool(self.pey_webhook_secret.strip())


@lru_cache
def get_settings() -> Settings:
    return Settings()
