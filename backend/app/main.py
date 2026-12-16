"""Aplicación FastAPI para cobros CoDi con la API de pey (Ambulante)."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, AsyncIterator

from fastapi import Depends, FastAPI, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from app.config import Settings, get_settings
from app.db import Database
from app.models import (
    CreateCodiPaymentRequest,
    HealthResponse,
    PaymentRecord,
    PaymentStatus,
    WebhookAckResponse,
)
from app.pey import PeyAPIError, PeyClient, PeyConfigError, WebhookVerificationError
from app.postgres_store import PostgresPaymentStore
from app.routers import auth as auth_router
from app.routers import business as business_router
from app.routers import catalog as catalog_router
from app.routers import sales as sales_router
from app.security import get_optional_user
from app.service import PaymentConfirmedHook, PaymentService
from app.store import PaymentStore, SQLitePaymentStore


def create_app(
    *,
    settings: Settings | None = None,
    pey_client: PeyClient | None = None,
    store: PaymentStore | None = None,
    db: Database | None = None,
    on_payment_confirmed: list[PaymentConfirmedHook] | None = None,
    payment_service: PaymentService | None = None,
) -> FastAPI:
    """Fábrica de la app FastAPI (soporta PostgreSQL en producción y SQLite/memoria en pruebas)."""
    resolved_settings = settings or get_settings()

    resolved_db: Database | None = db
    database_backend = "custom"

    if resolved_db is None and resolved_settings.database_url and store is None and payment_service is None:
        resolved_db = Database(resolved_settings.database_url)

    if payment_service is None:
        resolved_client = pey_client or PeyClient(
            api_key=resolved_settings.pey_api_key,
            base_url=resolved_settings.pey_base_url,
            timeout_seconds=resolved_settings.pey_timeout_seconds,
        )
        if store is not None:
            resolved_store: PaymentStore = store
            database_backend = "postgresql" if resolved_db is not None else "custom"
        elif resolved_db is not None:
            resolved_store = PostgresPaymentStore(resolved_db)
            database_backend = "postgresql"
        else:
            db_path = Path(resolved_settings.payment_store_path)
            if not db_path.is_absolute():
                db_path = Path(__file__).resolve().parent.parent / db_path
            resolved_store = SQLitePaymentStore(db_path)
            database_backend = "sqlite"

        payment_service = PaymentService(
            pey_client=resolved_client,
            store=resolved_store,
            webhook_secret=resolved_settings.pey_webhook_secret,
            webhook_tolerance_seconds=resolved_settings.pey_webhook_tolerance_seconds,
            default_bank_account_id=resolved_settings.pey_bank_account_id,
            on_payment_confirmed=on_payment_confirmed,
        )

        if resolved_db is not None:
            def _handle_bank_account_updated(payload: dict[str, Any]) -> None:
                bank_account_id = payload.get("bankAccountId")
                codi_status = str(payload.get("codiStatus") or "").upper()
                if not bank_account_id or not isinstance(bank_account_id, str):
                    return
                cuenta_estado = "activa" if codi_status == "ACTIVE" else (
                    "rechazada" if codi_status == "ERROR" else "validando"
                )
                int_estado = "activo" if codi_status == "ACTIVE" else (
                    "rechazado" if codi_status == "ERROR" else "validando"
                )
                with resolved_db.connection() as conn:
                    with conn.cursor() as cur:
                        cur.execute(
                            """
                            UPDATE cuentas_bancarias
                            SET estado = %s, actualizado_en = NOW()
                            WHERE proveedor_cuenta_id = %s
                            RETURNING id, comercio_id, banco, cuenta_enmascarada
                            """,
                            (cuenta_estado, bank_account_id),
                        )
                        updated_rows = cur.fetchall()
                        for row in updated_rows:
                            cur.execute(
                                """
                                UPDATE integraciones_pago
                                SET estado = %s,
                                    fecha_activacion = CASE WHEN %s = 'activo' THEN COALESCE(fecha_activacion, NOW()) ELSE fecha_activacion END,
                                    actualizado_en = NOW()
                                WHERE comercio_id = %s AND cuenta_bancaria_id = %s
                                """,
                                (int_estado, int_estado, row["comercio_id"], row["id"]),
                            )
                            if codi_status == "ACTIVE":
                                cur.execute(
                                    """
                                    INSERT INTO notificaciones (comercio_id, tipo, titulo, mensaje)
                                    VALUES (%s, 'pagos', %s, %s)
                                    """,
                                    (
                                        row["comercio_id"],
                                        "¡Tu cuenta bancaria ya está activa en CoDi!",
                                        f"Banxico activó tu cuenta {row['banco']} ({row['cuenta_enmascarada']}) en Pey. Ya puedes generar códigos QR CoDi directo a tu cuenta.",
                                    ),
                                )
                    conn.commit()

            payment_service.register_bank_account_updated_hook(_handle_bank_account_updated)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        if resolved_db is not None:
            resolved_db.ensure_initialized()
        try:
            yield
        finally:
            if resolved_db is not None and db is None:
                resolved_db.close()

    app = FastAPI(
        title="Ambulante — API Completa (PostgreSQL + Cobros CoDi pey)",
        version="0.2.0",
        description=(
            "Backend de Ambulante para comercio independiente: autenticación, catálogo e inventario, "
            "ventas (efectivo, CoDi vía pey y pago mixto), jornadas, corte de caja y verificación "
            "Standard Webhooks (Hackatón México 2026)."
        ),
        lifespan=lifespan,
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
    app.state.db = resolved_db
    app.state.payment_service = payment_service

    # Registrar routers REST del dominio (PostgreSQL)
    app.include_router(auth_router.router)
    app.include_router(business_router.router)
    app.include_router(catalog_router.router)
    app.include_router(sales_router.router)

    @app.get("/", tags=["Sistema"])
    async def root() -> dict[str, str]:
        return {
            "service": "ambulante-backend",
            "status": "ok",
            "database": database_backend,
            "health": "/health",
            "docs": "/docs",
        }

    @app.get("/health", response_model=HealthResponse, tags=["Sistema"])
    async def health() -> HealthResponse:
        db_ok = resolved_db.ping() if resolved_db is not None else True
        return HealthResponse(
            status="ok" if db_ok else "degraded",
            pey_base_url=resolved_settings.pey_base_url,
            pey_api_key_configured=resolved_settings.has_pey_api_key,
            pey_webhook_secret_configured=resolved_settings.has_webhook_secret,
            database_backend=database_backend,
            database_connected=db_ok,
        )

    @app.post(
        "/api/payments/codi",
        response_model=PaymentRecord,
        status_code=status.HTTP_201_CREATED,
        tags=["Cobros CoDi"],
    )
    async def create_codi_payment(
        payload: CreateCodiPaymentRequest,
        current: dict[str, Any] | None = Depends(get_optional_user),
    ) -> PaymentRecord:
        if current and current.get("comercio_id") and "comercio_id" not in payload.metadata:
            payload = payload.model_copy(
                update={"metadata": {**payload.metadata, "comercio_id": current["comercio_id"]}}
            )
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
