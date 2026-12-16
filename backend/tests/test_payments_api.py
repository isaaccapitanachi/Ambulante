"""Pruebas end-to-end de endpoints FastAPI, cliente pey, SQLite y webhooks."""

from __future__ import annotations

import base64
import json
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.models import PaymentRecord, PaymentStatus
from app.pey import PeyClient, compute_webhook_signature
from app.service import PaymentService
from app.store import InMemoryPaymentStore, SQLitePaymentStore

TEST_WEBHOOK_SECRET = "whsec_" + base64.b64encode(b"test-webhook-secret-ambulante-01").decode("ascii")
TEST_API_KEY = "pey_live_test_key_12345"


class FakeClock:
    def __init__(self, initial: datetime) -> None:
        self.current = initial

    def __call__(self) -> datetime:
        return self.current

    def advance(self, seconds: int) -> None:
        self.current += timedelta(seconds=seconds)


def _make_mock_pey_client(
    captured_requests: list[dict[str, Any]],
    *,
    status_code: int = 200,
    response_json: dict[str, Any] | None = None,
) -> PeyClient:
    def handler(request: httpx.Request) -> httpx.Response:
        captured_requests.append(
            {
                "method": request.method,
                "url": str(request.url),
                "authorization": request.headers.get("authorization"),
                "body": json.loads(request.content.decode("utf-8")) if request.content else None,
            }
        )
        if status_code >= 400:
            return httpx.Response(status_code, json=response_json or {"message": "Unauthorized"})
        payload = response_json or {
            "codiQrId": "01HXYZQR1234567890ABCDEFGH",
            "qrString": '{"TYP":20,"DES":"Tacos","AMT":0.01}',
            "qrImage": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB",
            "bankAccountId": "01JBAVWE4NS5TGXHWGMX3KH23Q",
        }
        return httpx.Response(status_code, json=payload)

    http_client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return PeyClient(
        api_key=TEST_API_KEY,
        base_url="https://api.pey.mx",
        http_client=http_client,
    )


def _signed_headers(webhook_id: str, timestamp: int, raw_body: bytes) -> dict[str, str]:
    return {
        "Content-Type": "application/json",
        "webhook-id": webhook_id,
        "webhook-timestamp": str(timestamp),
        "webhook-signature": compute_webhook_signature(
            TEST_WEBHOOK_SECRET, webhook_id, timestamp, raw_body
        ),
    }


def test_health_and_missing_credentials_return_503() -> None:
    settings = Settings(
        pey_api_key="",
        pey_webhook_secret="",
        pey_base_url="https://api.pey.mx",
    )
    app = create_app(settings=settings, store=InMemoryPaymentStore())
    client = TestClient(app)

    health = client.get("/health")
    assert health.status_code == 200
    assert health.json() == {
        "status": "ok",
        "pey_base_url": "https://api.pey.mx",
        "pey_api_key_configured": False,
        "pey_webhook_secret_configured": False,
        "database_backend": "custom",
        "database_connected": True,
    }

    create_resp = client.post(
        "/api/payments/codi",
        json={"amount": 0.01, "concept": "Prueba sin llave"},
    )
    assert create_resp.status_code == 503
    assert "PEY_API_KEY" in create_resp.json()["detail"]


def test_full_codi_payment_lifecycle_with_sqlite_and_idempotency(tmp_path: Path) -> None:
    captured: list[dict[str, Any]] = []
    confirmed_events: list[PaymentRecord] = []
    clock = FakeClock(datetime(2026, 12, 12, 18, 0, 0, tzinfo=timezone.utc))

    store = SQLitePaymentStore(tmp_path / "payments.db")
    service = PaymentService(
        pey_client=_make_mock_pey_client(captured),
        store=store,
        webhook_secret=TEST_WEBHOOK_SECRET,
        on_payment_confirmed=[confirmed_events.append],
        clock=clock,
    )
    app = create_app(
        settings=Settings(pey_api_key=TEST_API_KEY, pey_webhook_secret=TEST_WEBHOOK_SECRET),
        payment_service=service,
    )
    client = TestClient(app)

    # 1. Crear cobro CoDi a partir de items del carrito (el backend calcula el total exacto)
    resp = client.post(
        "/api/payments/codi",
        json={
            "concept": "2 tacos al pastor + agua",
            "expiration_seconds": 600,
            "num_ref": "102030",
            "items": [
                {"product_id": "p-taco", "name": "Taco pastor", "quantity": 2, "unit_price": "18.50"},
                {"product_id": "p-agua", "name": "Agua horchata", "quantity": 1, "unit_price": "20.00"},
            ],
        },
    )
    assert resp.status_code == 201
    created = resp.json()
    assert created["status"] == "pending"
    assert Decimal(created["amount"]) == Decimal("57.00")
    assert created["codi_qr_id"] == "01HXYZQR1234567890ABCDEFGH"
    assert created["qr_image_data_url"].startswith("data:image/png;base64,")
    assert len(created["items"]) == 2

    # Verificar petición enviada a la API real de pey
    assert len(captured) == 1
    assert captured[0]["method"] == "POST"
    assert captured[0]["url"] == "https://api.pey.mx/codi/qr"
    assert captured[0]["authorization"] == f"Bearer {TEST_API_KEY}"
    assert captured[0]["body"]["amount"] == 57.0
    assert captured[0]["body"]["numRef"] == "102030"
    assert captured[0]["body"]["expiration"] == 600
    assert captured[0]["body"]["generateImage"] is True

    payment_id = created["payment_id"]

    # 2. Un webhook falsificado debe devolver 401 y NO cambiar el estado
    webhook_body = json.dumps(
        {
            "amount": 57.0,
            "apiKeyId": "01M3QMMR6X9CBVDY1SF3G8QBJW",
            "codiQrId": "01HXYZQR1234567890ABCDEFGH",
            "concept": "2 tacos al pastor + agua",
            "datePaid": int(clock().timestamp()),
            "numRef": "102030",
            "transactionId": "01HXYZTXN_REAL_001",
            "type": "codi.qr.payment_received",
        }
    ).encode("utf-8")

    forged = client.post(
        "/api/webhooks/pey",
        content=webhook_body,
        headers={
            "Content-Type": "application/json",
            "webhook-id": "msg_forged",
            "webhook-timestamp": str(int(clock().timestamp())),
            "webhook-signature": "v1,firmaFalsa==",
        },
    )
    assert forged.status_code == 401
    assert client.get(f"/api/payments/{payment_id}").json()["status"] == "pending"
    assert len(confirmed_events) == 0

    # 3. Webhook válido firmado por pey confirma el pago y dispara el hook de venta/inventario
    clock.advance(25)
    valid = client.post(
        "/api/webhooks/pey",
        content=webhook_body,
        headers=_signed_headers("msg_valid_001", int(clock().timestamp()), webhook_body),
    )
    assert valid.status_code == 200
    assert valid.json()["status"] == "processed"
    assert valid.json()["payment_id"] == payment_id

    fetched = client.get(f"/api/payments/{payment_id}").json()
    assert fetched["status"] == "paid"
    assert fetched["transaction_id"] == "01HXYZTXN_REAL_001"
    assert fetched["paid_at"] is not None
    assert len(confirmed_events) == 1
    assert confirmed_events[0].payment_id == payment_id
    assert len(confirmed_events[0].items) == 2

    # 4. Webhook duplicado (mismo webhook-id) es idempotente y NO dispara el hook dos veces
    dup_same_id = client.post(
        "/api/webhooks/pey",
        content=webhook_body,
        headers=_signed_headers("msg_valid_001", int(clock().timestamp()), webhook_body),
    )
    assert dup_same_id.status_code == 200
    assert dup_same_id.json()["status"] == "already_processed"
    assert len(confirmed_events) == 1

    # 5. Reenvío con distinto webhook-id para el mismo QR ya pagado tampoco duplica la venta
    dup_new_id = client.post(
        "/api/webhooks/pey",
        content=webhook_body,
        headers=_signed_headers("msg_valid_002_retry", int(clock().timestamp()), webhook_body),
    )
    assert dup_new_id.status_code == 200
    assert dup_new_id.json()["status"] == "already_processed"
    assert len(confirmed_events) == 1


def test_expired_qr_never_registers_sale() -> None:
    captured: list[dict[str, Any]] = []
    confirmed_events: list[PaymentRecord] = []
    clock = FakeClock(datetime(2026, 12, 12, 18, 0, 0, tzinfo=timezone.utc))

    service = PaymentService(
        pey_client=_make_mock_pey_client(captured),
        store=InMemoryPaymentStore(),
        webhook_secret=TEST_WEBHOOK_SECRET,
        on_payment_confirmed=[confirmed_events.append],
        clock=clock,
    )
    client = TestClient(create_app(payment_service=service))

    resp = client.post(
        "/api/payments/codi",
        json={"amount": 0.01, "concept": "Prueba expiracion", "expiration_seconds": 360},
    )
    assert resp.status_code == 201
    payment_id = resp.json()["payment_id"]

    # Avanzar reloj más allá de 360 segundos
    clock.advance(361)

    fetched = client.get(f"/api/payments/{payment_id}")
    assert fetched.status_code == 200
    assert fetched.json()["status"] == PaymentStatus.EXPIRED.value
    assert len(confirmed_events) == 0


def test_webhook_amount_mismatch_does_not_confirm_payment() -> None:
    captured: list[dict[str, Any]] = []
    confirmed_events: list[PaymentRecord] = []
    clock = FakeClock(datetime(2026, 12, 12, 18, 0, 0, tzinfo=timezone.utc))

    service = PaymentService(
        pey_client=_make_mock_pey_client(captured),
        store=InMemoryPaymentStore(),
        webhook_secret=TEST_WEBHOOK_SECRET,
        on_payment_confirmed=[confirmed_events.append],
        clock=clock,
    )
    client = TestClient(create_app(payment_service=service))

    created = client.post(
        "/api/payments/codi",
        json={"amount": 50.00, "concept": "Combo tacos"},
    ).json()

    wrong_amount_body = json.dumps(
        {
            "amount": 1.00,
            "codiQrId": created["codi_qr_id"],
            "transactionId": "01HXYZTXN_MISMATCH",
            "type": "codi.qr.payment_received",
        }
    ).encode("utf-8")

    res = client.post(
        "/api/webhooks/pey",
        content=wrong_amount_body,
        headers=_signed_headers("msg_mismatch", int(clock().timestamp()), wrong_amount_body),
    )
    assert res.status_code == 200
    assert res.json()["status"] == "amount_mismatch"
    assert client.get(f"/api/payments/{created['payment_id']}").json()["status"] == "pending"
    assert len(confirmed_events) == 0


@pytest.mark.parametrize(
    "bad_payload",
    [
        {"amount": 10, "concept": "Expiracion muy corta", "expiration_seconds": 120},
        {"amount": 8000.01, "concept": "Supera limite CoDi"},
        {"amount": 10, "concept": "x" * 41},
        {"amount": 10, "concept": "Ref invalida", "num_ref": "ABC123"},
        {"concept": "Sin monto ni items"},
        {
            "amount": 99.00,
            "concept": "Monto alterado",
            "items": [{"product_id": "1", "name": "Taco", "quantity": 1, "unit_price": "20.00"}],
        },
    ],
)
def test_validation_rejects_invalid_codi_payloads(bad_payload: dict[str, Any]) -> None:
    captured: list[dict[str, Any]] = []
    service = PaymentService(
        pey_client=_make_mock_pey_client(captured),
        store=InMemoryPaymentStore(),
        webhook_secret=TEST_WEBHOOK_SECRET,
    )
    client = TestClient(create_app(payment_service=service))

    resp = client.post("/api/payments/codi", json=bad_payload)
    assert resp.status_code == 422
    assert len(captured) == 0


def test_upstream_pey_error_propagates_clean_http_status() -> None:
    captured: list[dict[str, Any]] = []
    service = PaymentService(
        pey_client=_make_mock_pey_client(
            captured,
            status_code=401,
            response_json={"message": "Invalid API Key"},
        ),
        store=InMemoryPaymentStore(),
        webhook_secret=TEST_WEBHOOK_SECRET,
    )
    client = TestClient(create_app(payment_service=service))

    resp = client.post("/api/payments/codi", json={"amount": 0.01, "concept": "Test 401"})
    assert resp.status_code == 401
    assert "Invalid API Key" in resp.json()["detail"]


def test_list_payments_filter_and_sse_terminal_status() -> None:
    captured: list[dict[str, Any]] = []
    clock = FakeClock(datetime(2026, 12, 12, 18, 0, 0, tzinfo=timezone.utc))
    service = PaymentService(
        pey_client=_make_mock_pey_client(captured),
        store=InMemoryPaymentStore(),
        webhook_secret=TEST_WEBHOOK_SECRET,
        clock=clock,
    )
    client = TestClient(create_app(payment_service=service))

    created = client.post(
        "/api/payments/codi",
        json={"amount": 12.50, "concept": "Elote preparado"},
    ).json()
    payment_id = created["payment_id"]

    # Confirmar vía webhook
    webhook_body = json.dumps(
        {
            "amount": 12.50,
            "codiQrId": created["codi_qr_id"],
            "transactionId": "01HXYZTXN_SSE_001",
            "type": "codi.qr.payment_received",
        }
    ).encode("utf-8")
    assert (
        client.post(
            "/api/webhooks/pey",
            content=webhook_body,
            headers=_signed_headers("msg_sse_001", int(clock().timestamp()), webhook_body),
        ).status_code
        == 200
    )

    # Filtrar solo pagados
    paid_list = client.get("/api/payments", params={"status": "paid"})
    assert paid_list.status_code == 200
    assert len(paid_list.json()) == 1
    assert paid_list.json()[0]["payment_id"] == payment_id

    # SSE emite estado terminal 'paid' inmediatamente y cierra el stream
    with client.stream("GET", f"/api/payments/{payment_id}/events") as sse_resp:
        assert sse_resp.status_code == 200
        assert "text/event-stream" in sse_resp.headers["content-type"]
        body_text = "".join(sse_resp.iter_text())
        assert "event: status" in body_text
        assert '"status":"paid"' in body_text
