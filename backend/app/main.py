"""Aplicación FastAPI para cobros CoDi con la API de pey (Ambulante)."""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any, AsyncIterator

from fastapi import FastAPI, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from app.config import Settings, get_settings
from app.models import (
    CreateCodiPaymentRequest,
    HealthResponse,
    PaymentRecord,
    PaymentStatus,
    WebhookAckResponse,
)
from app.pey import PeyAPIError, PeyClient, PeyConfigError, WebhookVerificationError
from app.service import PaymentConfirmedHook, PaymentService
from app.store import PaymentStore, SQLitePaymentStore


def create_app(
    *,
    settings: Settings | None = None,
    pey_client: PeyClient | None = None,
    store: PaymentStore | None = None,
    on_payment_confirmed: list[PaymentConfirmedHook] | None = None,
    payment_service: PaymentService | None = None,
) -> FastAPI:
    """Fábrica de la app FastAPI (facilita inyectar la BD definitiva y pruebas)."""
    resolved_settings = settings or get_settings()

    if payment_service is None:
        resolved_client = pey_client or PeyClient(
            api_key=resolved_settings.pey_api_key,
            base_url=resolved_settings.pey_base_url,
            timeout_seconds=resolved_settings.pey_timeout_seconds,
        )
        if store is None:
            db_path = Path(resolved_settings.payment_store_path)
            if not db_path.is_absolute():
                db_path = Path(__file__).resolve().parent.parent / db_path
            resolved_store: PaymentStore = SQLitePaymentStore(db_path)
        else:
            resolved_store = store

        payment_service = PaymentService(
            pey_client=resolved_client,
            store=resolved_store,
            webhook_secret=resolved_settings.pey_webhook_secret,
            webhook_tolerance_seconds=resolved_settings.pey_webhook_tolerance_seconds,
            default_bank_account_id=resolved_settings.pey_bank_account_id,
            on_payment_confirmed=on_payment_confirmed,
        )

    app = FastAPI(
        title="Ambulante — API de Cobros CoDi (pey)",
        version="0.1.0",
        description=(
            "Servicio de cobros CoDi sin comisiones mediante la API de pey y verificación "
            "Standard Webhooks para Ambulante (Hackatón México 2026)."
        ),
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=resolved_settings.cors_origins,
        allow_origin_regex=resolved_settings.allowed_origin_regex or None,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.state.settings = resolved_settings
    app.state.payment_service = payment_service

    @app.get("/", tags=["Sistema"])
    async def root() -> dict[str, str]:
        return {
            "service": "ambulante-backend",
            "status": "ok",
            "health": "/health",
            "docs": "/docs",
        }

    @app.get("/health", response_model=HealthResponse, tags=["Sistema"])
    async def health() -> HealthResponse:
        return HealthResponse(
            status="ok",
            pey_base_url=resolved_settings.pey_base_url,
            pey_api_key_configured=resolved_settings.has_pey_api_key,
            pey_webhook_secret_configured=resolved_settings.has_webhook_secret,
        )

    @app.post(
        "/api/payments/codi",
        response_model=PaymentRecord,
        status_code=status.HTTP_201_CREATED,
        tags=["Cobros CoDi"],
    )
    async def create_codi_payment(payload: CreateCodiPaymentRequest) -> PaymentRecord:
        try:
            return await payment_service.create_codi_payment(payload)
        except PeyConfigError as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=str(exc),
            ) from exc
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=str(exc),
            ) from exc
        except PeyAPIError as exc:
            upstream_status = exc.status_code if exc.status_code in (400, 401, 403, 404, 422, 429) else 502
            raise HTTPException(
                status_code=upstream_status,
                detail=str(exc),
            ) from exc

    @app.get(
        "/api/payments",
        response_model=list[PaymentRecord],
        tags=["Cobros CoDi"],
    )
    async def list_payments(
        payment_status: PaymentStatus | None = Query(default=None, alias="status"),
        limit: int = Query(default=100, ge=1, le=500),
    ) -> list[PaymentRecord]:
        return payment_service.list_payments(status=payment_status, limit=limit)

    @app.get(
        "/api/payments/{payment_id}",
        response_model=PaymentRecord,
        tags=["Cobros CoDi"],
    )
    async def get_payment(payment_id: str) -> PaymentRecord:
        record = payment_service.get_payment(payment_id)
        if record is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"No existe el cobro '{payment_id}'.",
            )
        return record

    @app.get(
        "/api/payments/{payment_id}/events",
        tags=["Cobros CoDi"],
    )
    async def stream_payment_events(payment_id: str, request: Request) -> StreamingResponse:
        """Stream SSE para que el frontend marque la venta como Pagada sin recargar."""
        current = payment_service.get_payment(payment_id)
        if current is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"No existe el cobro '{payment_id}'.",
            )

        async def event_generator() -> AsyncIterator[str]:
            yield f"event: status\ndata: {current.model_dump_json()}\n\n"
            if current.status in (PaymentStatus.PAID, PaymentStatus.EXPIRED, PaymentStatus.FAILED):
                return

            queue = payment_service.event_bus.subscribe(payment_id)
            try:
                while True:
                    if await request.is_disconnected():
                        break
                    try:
                        updated = await asyncio.wait_for(queue.get(), timeout=15.0)
                        yield f"event: status\ndata: {updated.model_dump_json()}\n\n"
                        if updated.status in (
                            PaymentStatus.PAID,
                            PaymentStatus.EXPIRED,
                            PaymentStatus.FAILED,
                        ):
                            break
                    except asyncio.TimeoutError:
                        # Verificar expiración periódica y enviar keepalive SSE
                        refreshed = payment_service.get_payment(payment_id)
                        if refreshed and refreshed.status != PaymentStatus.PENDING:
                            yield f"event: status\ndata: {refreshed.model_dump_json()}\n\n"
                            break
                        yield ": keepalive\n\n"
            finally:
                payment_service.event_bus.unsubscribe(payment_id, queue)

        return StreamingResponse(
            event_generator(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    @app.post(
        "/api/webhooks/pey",
        response_model=WebhookAckResponse,
        tags=["Webhooks"],
    )
    async def receive_pey_webhook(request: Request) -> WebhookAckResponse:
        """Recibe notificaciones de pey, verifica firma Standard Webhooks y actualiza la venta."""
        raw_body = await request.body()
        try:
            return await payment_service.process_pey_webhook(
                raw_body=raw_body,
                headers=request.headers,
            )
        except WebhookVerificationError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=str(exc),
            ) from exc
        except PeyConfigError as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=str(exc),
            ) from exc

    @app.get(
        "/api/pey/bank-accounts/{bank_account_id}",
        tags=["Diagnóstico pey"],
    )
    async def get_pey_bank_account(bank_account_id: str) -> dict[str, Any]:
        """Consulta el estado CoDi (ej. ACTIVE) de una cuenta bancaria registrada en pey."""
        try:
            return await payment_service.pey_client.get_bank_account(bank_account_id)
        except PeyConfigError as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=str(exc),
            ) from exc
        except PeyAPIError as exc:
            upstream_status = exc.status_code if exc.status_code in (400, 401, 403, 404) else 502
            raise HTTPException(
                status_code=upstream_status,
                detail=str(exc),
            ) from exc

    return app


app = create_app()
