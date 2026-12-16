"""Pruebas unitarias para seguridad (scrypt/SHA-256), rutas REST y healthcheck."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.pey import validate_mexican_clabe
from app.security import generate_token, hash_password, hash_token, verify_password
from app.store import InMemoryPaymentStore


def test_validate_mexican_clabe_checksum() -> None:
    assert validate_mexican_clabe("012180015826225713") == "012180015826225713"
    assert validate_mexican_clabe("012180001234567899") == "012180001234567899"
    with pytest.raises(ValueError, match="dígito verificador"):
        validate_mexican_clabe("012180001234567890")
    with pytest.raises(ValueError, match="18 dígitos"):
        validate_mexican_clabe("12345")


def test_scrypt_password_hashing_and_verification() -> None:
    hashed = hash_password("Ambulante2026!")
    assert hashed.startswith("scrypt$")
    assert verify_password("Ambulante2026!", hashed) is True
    assert verify_password("otra-clave", hashed) is False
    assert verify_password("Ambulante2026!", "REEMPLAZAR_POR_HASH_BCRYPT_O_ARGON2_GENERADO_POR_BACKEND") is False


def test_token_generation_and_sha256_hash() -> None:
    tok1 = generate_token()
    tok2 = generate_token()
    assert tok1 != tok2
    assert len(hash_token(tok1)) == 64
    assert hash_token(tok1) == hash_token(tok1)


def test_app_registers_all_rest_routers_and_enforces_auth() -> None:
    settings = Settings(
        pey_api_key="test_key",
        pey_webhook_secret="whsec_dGVzdA==",
        database_url=None,
    )
    app = create_app(settings=settings, store=InMemoryPaymentStore())
    client = TestClient(app)

    # Root & Health report database backend
    r_root = client.get("/")
    assert r_root.status_code == 200
    assert r_root.json()["service"] == "ambulante-backend"

    r_health = client.get("/health")
    assert r_health.status_code == 200
    health = r_health.json()
    assert health["status"] == "ok"
    assert health["database_backend"] in ("sqlite", "custom")
    assert health["database_connected"] is True

    # Protected routes reject unauthenticated callers with 401
    for path in [
        "/api/auth/me",
        "/api/business/profile",
        "/api/products",
        "/api/categories",
        "/api/sales",
        "/api/shifts/current",
        "/api/reports/daily",
        "/api/transactions",
        "/api/notifications",
    ]:
        r = client.get(path)
        assert r.status_code == 401, f"Expected 401 on {path}, got {r.status_code}"

    # Login without DATABASE_URL configured returns clean 503
    r_login = client.post("/api/auth/login", json={"correo": "a@b.com", "password": "secret"})
    assert r_login.status_code == 503
