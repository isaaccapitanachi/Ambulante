"""Servicio de orquestación del ciclo de vida de cobros CoDi con pey."""

from __future__ import annotations

import asyncio
import inspect
import logging
import secrets
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Awaitable, Callable, Mapping
from uuid import uuid4

from app.models import (
    CreateCodiPaymentRequest,
    PaymentRecord,
    PaymentStatus,
    WebhookAckResponse,
    quantize_mxn,
)
from app.pey import PeyClient, verify_pey_webhook
from app.store import PaymentStore

logger = logging.getLogger(__name__)

PaymentConfirmedHook = Callable[[PaymentRecord], Awaitable[None] | None]
BankAccountUpdatedHook = Callable[[dict[str, Any]], Awaitable[None] | None]


class PaymentEventBus:
    """Bus ligero en memoria para emitir cambios de estado en tiempo real vía SSE."""

    def __init__(self) -> None:
        self._subscribers: dict[str, set[asyncio.Queue[PaymentRecord]]] = defaultdict(set)

    def subscribe(self, payment_id: str) -> asyncio.Queue[PaymentRecord]:
        queue: asyncio.Queue[PaymentRecord] = asyncio.Queue(maxsize=16)
        self._subscribers[payment_id].add(queue)
        return queue

    def unsubscribe(self, payment_id: str, queue: asyncio.Queue[PaymentRecord]) -> None:
        subscribers = self._subscribers.get(payment_id)
        if not subscribers:
            return
        subscribers.discard(queue)
        if not subscribers:
            self._subscribers.pop(payment_id, None)

    def publish(self, record: PaymentRecord) -> None:
        for queue in list(self._subscribers.get(record.payment_id, ())):
            try:
                queue.put_nowait(record)
            except asyncio.QueueFull:
                logger.debug("Cola SSE llena para payment_id=%s", record.payment_id)


def _format_qr_data_url(qr_image: str | None) -> str | None:
    if not qr_image:
        return None
    if qr_image.startswith("data:image/"):
        return qr_image
    return f"data:image/png;base64,{qr_image}"


def _generate_num_ref() -> str:
    """Genera una referencia numérica de 7 dígitos compatible con CoDi (^[0-9]{1,7}$)."""
    return str(secrets.randbelow(9_000_000) + 1_000_000)


class PaymentService:
    """Coordina creación de QR CoDi, expiración y confirmación exclusiva vía webhook verificado."""

    def __init__(
        self,
        *,
        pey_client: PeyClient,
        store: PaymentStore,
        webhook_secret: str,
        webhook_tolerance_seconds: int = 300,
        default_bank_account_id: str | None = None,
        on_payment_confirmed: list[PaymentConfirmedHook] | None = None,
        on_bank_account_updated: list[BankAccountUpdatedHook] | None = None,
        clock: Callable[[], datetime] | None = None,
    ) -> None:
        self.pey_client = pey_client
        self.store = store
        self.webhook_secret = webhook_secret
        self.webhook_tolerance_seconds = webhook_tolerance_seconds
        self.default_bank_account_id = default_bank_account_id
        self.event_bus = PaymentEventBus()
        self._on_payment_confirmed: list[PaymentConfirmedHook] = list(on_payment_confirmed or [])
        self._on_bank_account_updated: list[BankAccountUpdatedHook] = list(on_bank_account_updated or [])
        self._clock = clock or (lambda: datetime.now(timezone.utc))

    def register_payment_confirmed_hook(self, hook: PaymentConfirmedHook) -> None:
        """Punto de extensión para que la capa de BD registre la venta y descuente inventario."""
        self._on_payment_confirmed.append(hook)

    def register_bank_account_updated_hook(self, hook: BankAccountUpdatedHook) -> None:
        """Punto de extensión para sincronizar `bank.account.updated` en PostgreSQL."""
        self._on_bank_account_updated.append(hook)

    def _now(self) -> datetime:
        now = self._clock()
        return now if now.tzinfo is not None else now.replace(tzinfo=timezone.utc)

    def _refresh_expiration_if_needed(self, record: PaymentRecord) -> PaymentRecord:
        if (
            record.status == PaymentStatus.PENDING
            and record.expires_at is not None
            and self._now() >= record.expires_at
        ):
            updated = self.store.mark_payment_expired(record.payment_id)
            if updated is not None:
                if updated.status == PaymentStatus.EXPIRED:
                    self.event_bus.publish(updated)
                return updated
        return record

    async def create_codi_payment(self, request: CreateCodiPaymentRequest) -> PaymentRecord:
        """Crea un cobro CoDi QR real en pey y lo guarda inicialmente en estado PENDING."""
        assert request.amount is not None  # Validado por CreateCodiPaymentRequest

        payment_id = f"pay_{uuid4().hex[:16]}"
        sale_id = request.sale_id or f"sale_{uuid4().hex[:12]}"
        num_ref = request.num_ref or _generate_num_ref()
        bank_account_id = request.bank_account_id or self.default_bank_account_id

        pey_metadata: dict[str, Any] = {
            **request.metadata,
            "payment_id": payment_id,
            "sale_id": sale_id,
        }

        pey_qr = await self.pey_client.create_codi_qr(
            amount=request.amount,
            concept=request.concept,
            expiration=request.expiration_seconds,
            num_ref=num_ref,
            generate_image=request.generate_image,
            bank_account_id=bank_account_id,
            metadata=pey_metadata,
        )

        created_at = self._now()
        expires_at = (
            created_at + timedelta(seconds=request.expiration_seconds)
            if request.expiration_seconds > 0
            else None
        )

        record = PaymentRecord(
            payment_id=payment_id,
            sale_id=sale_id,
            codi_qr_id=pey_qr.codi_qr_id,
            num_ref=num_ref,
            amount=request.amount,
            concept=request.concept,
            status=PaymentStatus.PENDING,
            qr_string=pey_qr.qr_string,
            qr_image=pey_qr.qr_image,
            qr_image_data_url=_format_qr_data_url(pey_qr.qr_image),
            bank_account_id=pey_qr.bank_account_id,
            items=request.items,
            metadata=pey_metadata,
            created_at=created_at,
            expires_at=expires_at,
        )
        return self.store.save_payment(record)

    def get_payment(self, payment_id: str) -> PaymentRecord | None:
        record = self.store.get_payment(payment_id)
        if record is None:
            return None
        return self._refresh_expiration_if_needed(record)

    def list_payments(
        self,
        *,
        status: PaymentStatus | None = None,
        limit: int = 100,
    ) -> list[PaymentRecord]:
        # Primero refrescamos cobros pendientes vencidos si el filtro incluye pending o expired.
        if status in (None, PaymentStatus.PENDING, PaymentStatus.EXPIRED):
            for pending in self.store.list_payments(status=PaymentStatus.PENDING, limit=limit):
                self._refresh_expiration_if_needed(pending)
        return self.store.list_payments(status=status, limit=limit)

    async def _run_confirmed_hooks(self, payment: PaymentRecord) -> None:
        for hook in self._on_payment_confirmed:
            result = hook(payment)
            if inspect.isawaitable(result):
                await result

    async def process_pey_webhook(
        self,
        *,
        raw_body: bytes,
        headers: Mapping[str, str],
    ) -> WebhookAckResponse:
        """Verifica firma Standard Webhooks y procesa el evento de pago de forma idempotente."""
        verified = verify_pey_webhook(
            raw_body=raw_body,
            headers=headers,
            secret=self.webhook_secret,
            tolerance_seconds=self.webhook_tolerance_seconds,
            now_timestamp=int(self._now().timestamp()),
        )

        payload = verified.payload
        event_type = payload.get("type") if isinstance(payload.get("type"), str) else None
        codi_qr_id = payload.get("codiQrId") if isinstance(payload.get("codiQrId"), str) else None
        transaction_id = (
            payload.get("transactionId") if isinstance(payload.get("transactionId"), str) else None
        )

        if self.store.has_processed_webhook(verified.webhook_id):
            existing = self.store.get_payment_by_codi_qr_id(codi_qr_id) if codi_qr_id else None
            return WebhookAckResponse(
                status="already_processed",
                event_type=event_type,
                payment_id=existing.payment_id if existing else None,
                transaction_id=transaction_id,
            )

        raw_text = raw_body.decode("utf-8", errors="replace")

        if event_type == "bank.account.updated":
            for hook in self._on_bank_account_updated:
                result = hook(payload)
                if inspect.isawaitable(result):
                    await result
            self.store.record_processed_webhook(
                webhook_id=verified.webhook_id,
                event_type=event_type,
                codi_qr_id=None,
                transaction_id=None,
                raw_payload=raw_text,
            )
            return WebhookAckResponse(
                status="processed",
                event_type=event_type,
            )

        if event_type != "codi.qr.payment_received":
            self.store.record_processed_webhook(
                webhook_id=verified.webhook_id,
                event_type=event_type,
                codi_qr_id=codi_qr_id,
                transaction_id=transaction_id,
                raw_payload=raw_text,
            )
            return WebhookAckResponse(
                status="ignored_event",
                event_type=event_type,
                transaction_id=transaction_id,
            )

        if not codi_qr_id or not transaction_id:
            logger.warning(
                "Webhook codi.qr.payment_received incompleto: webhook_id=%s",
                verified.webhook_id,
            )
            self.store.record_processed_webhook(
                webhook_id=verified.webhook_id,
                event_type=event_type,
                codi_qr_id=codi_qr_id,
                transaction_id=transaction_id,
                raw_payload=raw_text,
            )
            return WebhookAckResponse(
                status="invalid_payload",
                event_type=event_type,
                transaction_id=transaction_id,
            )

        payment = self.store.get_payment_by_codi_qr_id(codi_qr_id)
        if payment is None:
            logger.warning("No se encontró cobro local para codiQrId=%s", codi_qr_id)
            self.store.record_processed_webhook(
                webhook_id=verified.webhook_id,
                event_type=event_type,
                codi_qr_id=codi_qr_id,
                transaction_id=transaction_id,
                raw_payload=raw_text,
            )
            return WebhookAckResponse(
                status="unmatched_charge",
                event_type=event_type,
                transaction_id=transaction_id,
            )

        paid_amount_raw = payload.get("amount")
        if paid_amount_raw is None:
            logger.warning("Webhook sin monto para codiQrId=%s", codi_qr_id)
            return WebhookAckResponse(
                status="amount_mismatch",
                event_type=event_type,
                payment_id=payment.payment_id,
                transaction_id=transaction_id,
            )

        paid_amount = quantize_mxn(paid_amount_raw)
        if paid_amount != payment.amount:
            logger.error(
                "Monto del webhook (%s) no coincide con el cobro esperado (%s) para payment_id=%s",
                paid_amount,
                payment.amount,
                payment.payment_id,
            )
            self.store.record_processed_webhook(
                webhook_id=verified.webhook_id,
                event_type=event_type,
                codi_qr_id=codi_qr_id,
                transaction_id=transaction_id,
                raw_payload=raw_text,
            )
            return WebhookAckResponse(
                status="amount_mismatch",
                event_type=event_type,
                payment_id=payment.payment_id,
                transaction_id=transaction_id,
            )

        date_paid_raw = payload.get("datePaid")
        if isinstance(date_paid_raw, (int, float)):
            paid_at = datetime.fromtimestamp(date_paid_raw, tz=timezone.utc)
        else:
            paid_at = self._now()

        updated, newly_confirmed = self.store.confirm_payment(
            payment.payment_id,
            transaction_id=transaction_id,
            webhook_id=verified.webhook_id,
            paid_at=paid_at,
        )
        self.store.record_processed_webhook(
            webhook_id=verified.webhook_id,
            event_type=event_type,
            codi_qr_id=codi_qr_id,
            transaction_id=transaction_id,
            raw_payload=raw_text,
        )

        if updated is not None and newly_confirmed:
            await self._run_confirmed_hooks(updated)
            self.event_bus.publish(updated)
            return WebhookAckResponse(
                status="processed",
                event_type=event_type,
                payment_id=updated.payment_id,
                transaction_id=transaction_id,
            )

        return WebhookAckResponse(
            status="already_processed",
            event_type=event_type,
            payment_id=payment.payment_id,
            transaction_id=transaction_id,
        )
