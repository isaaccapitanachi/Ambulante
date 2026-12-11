"""Capa de almacenamiento desacoplada para cobros CoDi.

Define el protocolo `PaymentStore` para que el integrante de base de datos pueda conectar
su repositorio definitivo (Postgres/Supabase/SQLAlchemy/etc.) sin modificar la lógica de pey.
Incluye `SQLitePaymentStore` (persistente por defecto para pruebas locales) y
`InMemoryPaymentStore` (para tests rápidos).
"""

from __future__ import annotations

import json
import sqlite3
import threading
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from typing import Protocol

from app.models import PaymentRecord, PaymentStatus, SaleItem


class PaymentStore(Protocol):
    """Contrato de persistencia de cobros y deduplicación de webhooks."""

    def save_payment(self, payment: PaymentRecord) -> PaymentRecord: ...

    def get_payment(self, payment_id: str) -> PaymentRecord | None: ...

    def get_payment_by_codi_qr_id(self, codi_qr_id: str) -> PaymentRecord | None: ...

    def list_payments(
        self,
        *,
        status: PaymentStatus | None = None,
        limit: int = 100,
    ) -> list[PaymentRecord]: ...

    def mark_payment_expired(self, payment_id: str) -> PaymentRecord | None: ...

    def confirm_payment(
        self,
        payment_id: str,
        *,
        transaction_id: str,
        webhook_id: str,
        paid_at: datetime,
    ) -> tuple[PaymentRecord | None, bool]:
        """Marca un cobro como PAID de forma idempotente.

        Returns:
            (record, newly_confirmed): `newly_confirmed` es True solo la primera vez que pasa a PAID.
        """
        ...

    def has_processed_webhook(self, webhook_id: str) -> bool: ...

    def record_processed_webhook(
        self,
        *,
        webhook_id: str,
        event_type: str | None,
        codi_qr_id: str | None,
        transaction_id: str | None,
        raw_payload: str,
    ) -> bool: ...


def _dt_to_iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.isoformat()


def _iso_to_dt(value: str | None) -> datetime | None:
    if not value:
        return None
    return datetime.fromisoformat(value)


class InMemoryPaymentStore:
    """Almacenamiento en memoria (thread-safe) ideal para tests unitarios."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._payments: dict[str, PaymentRecord] = {}
        self._by_codi_qr_id: dict[str, str] = {}
        self._processed_webhooks: dict[str, dict[str, str | None]] = {}

    def save_payment(self, payment: PaymentRecord) -> PaymentRecord:
        with self._lock:
            stored = payment.model_copy(deep=True)
            self._payments[stored.payment_id] = stored
            self._by_codi_qr_id[stored.codi_qr_id] = stored.payment_id
            return stored.model_copy(deep=True)

    def get_payment(self, payment_id: str) -> PaymentRecord | None:
        with self._lock:
            record = self._payments.get(payment_id)
            return record.model_copy(deep=True) if record else None

    def get_payment_by_codi_qr_id(self, codi_qr_id: str) -> PaymentRecord | None:
        with self._lock:
            payment_id = self._by_codi_qr_id.get(codi_qr_id)
            if not payment_id:
                return None
            record = self._payments.get(payment_id)
            return record.model_copy(deep=True) if record else None

    def list_payments(
        self,
        *,
        status: PaymentStatus | None = None,
        limit: int = 100,
    ) -> list[PaymentRecord]:
        with self._lock:
            records = list(self._payments.values())
            if status is not None:
                records = [r for r in records if r.status == status]
            records.sort(key=lambda r: r.created_at, reverse=True)
            return [r.model_copy(deep=True) for r in records[:limit]]

    def mark_payment_expired(self, payment_id: str) -> PaymentRecord | None:
        with self._lock:
            record = self._payments.get(payment_id)
            if not record:
                return None
            if record.status == PaymentStatus.PENDING:
                record = record.model_copy(update={"status": PaymentStatus.EXPIRED})
                self._payments[payment_id] = record
            return record.model_copy(deep=True)

    def confirm_payment(
        self,
        payment_id: str,
        *,
        transaction_id: str,
        webhook_id: str,
        paid_at: datetime,
    ) -> tuple[PaymentRecord | None, bool]:
        with self._lock:
            record = self._payments.get(payment_id)
            if not record:
                return None, False
            if record.status == PaymentStatus.PAID:
                return record.model_copy(deep=True), False

            updated = record.model_copy(
                update={
                    "status": PaymentStatus.PAID,
                    "transaction_id": transaction_id,
                    "webhook_id": webhook_id,
                    "paid_at": paid_at,
                }
            )
            self._payments[payment_id] = updated
            return updated.model_copy(deep=True), True

    def has_processed_webhook(self, webhook_id: str) -> bool:
        with self._lock:
            return webhook_id in self._processed_webhooks

    def record_processed_webhook(
        self,
        *,
        webhook_id: str,
        event_type: str | None,
        codi_qr_id: str | None,
        transaction_id: str | None,
        raw_payload: str,
    ) -> bool:
        with self._lock:
            if webhook_id in self._processed_webhooks:
                return False
            self._processed_webhooks[webhook_id] = {
                "event_type": event_type,
                "codi_qr_id": codi_qr_id,
                "transaction_id": transaction_id,
                "raw_payload": raw_payload,
            }
            return True


class SQLitePaymentStore:
    """Almacenamiento SQLite local persistente mientras se conecta la DB definitiva del equipo."""

    def __init__(self, db_path: str | Path) -> None:
        self._db_path = Path(db_path)
        if str(db_path) != ":memory:":
            self._db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self._db_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_schema(self) -> None:
        with self._lock, self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS payments (
                    payment_id TEXT PRIMARY KEY,
                    sale_id TEXT NOT NULL,
                    codi_qr_id TEXT NOT NULL UNIQUE,
                    num_ref TEXT NOT NULL,
                    amount TEXT NOT NULL,
                    currency TEXT NOT NULL,
                    concept TEXT NOT NULL,
                    status TEXT NOT NULL,
                    qr_string TEXT,
                    qr_image TEXT,
                    qr_image_data_url TEXT,
                    bank_account_id TEXT,
                    items_json TEXT NOT NULL,
                    metadata_json TEXT NOT NULL,
                    transaction_id TEXT UNIQUE,
                    webhook_id TEXT,
                    created_at TEXT NOT NULL,
                    expires_at TEXT,
                    paid_at TEXT
                );

                CREATE INDEX IF NOT EXISTS idx_payments_status_created
                    ON payments(status, created_at DESC);

                CREATE TABLE IF NOT EXISTS processed_webhooks (
                    webhook_id TEXT PRIMARY KEY,
                    event_type TEXT,
                    codi_qr_id TEXT,
                    transaction_id TEXT,
                    raw_payload TEXT NOT NULL,
                    received_at TEXT NOT NULL
                );
                """
            )

    @staticmethod
    def _row_to_record(row: sqlite3.Row) -> PaymentRecord:
        items_raw = json.loads(row["items_json"])
        metadata_raw = json.loads(row["metadata_json"])
        return PaymentRecord(
            payment_id=row["payment_id"],
            sale_id=row["sale_id"],
            codi_qr_id=row["codi_qr_id"],
            num_ref=row["num_ref"],
            amount=Decimal(row["amount"]),
            currency=row["currency"],
            concept=row["concept"],
            status=PaymentStatus(row["status"]),
            qr_string=row["qr_string"],
            qr_image=row["qr_image"],
            qr_image_data_url=row["qr_image_data_url"],
            bank_account_id=row["bank_account_id"],
            items=[SaleItem.model_validate(item) for item in items_raw],
            metadata=metadata_raw,
            transaction_id=row["transaction_id"],
            webhook_id=row["webhook_id"],
            created_at=_iso_to_dt(row["created_at"]) or datetime.now(timezone.utc),
            expires_at=_iso_to_dt(row["expires_at"]),
            paid_at=_iso_to_dt(row["paid_at"]),
        )

    def save_payment(self, payment: PaymentRecord) -> PaymentRecord:
        items_json = json.dumps([item.model_dump(mode="json") for item in payment.items])
        metadata_json = json.dumps(payment.metadata)
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO payments (
                    payment_id, sale_id, codi_qr_id, num_ref, amount, currency,
                    concept, status, qr_string, qr_image, qr_image_data_url,
                    bank_account_id, items_json, metadata_json, transaction_id,
                    webhook_id, created_at, expires_at, paid_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    payment.payment_id,
                    payment.sale_id,
                    payment.codi_qr_id,
                    payment.num_ref,
                    str(payment.amount),
                    payment.currency,
                    payment.concept,
                    payment.status.value,
                    payment.qr_string,
                    payment.qr_image,
                    payment.qr_image_data_url,
                    payment.bank_account_id,
                    items_json,
                    metadata_json,
                    payment.transaction_id,
                    payment.webhook_id,
                    _dt_to_iso(payment.created_at),
                    _dt_to_iso(payment.expires_at),
                    _dt_to_iso(payment.paid_at),
                ),
            )
        return payment.model_copy(deep=True)

    def get_payment(self, payment_id: str) -> PaymentRecord | None:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM payments WHERE payment_id = ?", (payment_id,)
            ).fetchone()
            return self._row_to_record(row) if row else None

    def get_payment_by_codi_qr_id(self, codi_qr_id: str) -> PaymentRecord | None:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM payments WHERE codi_qr_id = ?", (codi_qr_id,)
            ).fetchone()
            return self._row_to_record(row) if row else None

    def list_payments(
        self,
        *,
        status: PaymentStatus | None = None,
        limit: int = 100,
    ) -> list[PaymentRecord]:
        with self._lock, self._connect() as conn:
            if status is not None:
                rows = conn.execute(
                    "SELECT * FROM payments WHERE status = ? ORDER BY created_at DESC LIMIT ?",
                    (status.value, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM payments ORDER BY created_at DESC LIMIT ?",
                    (limit,),
                ).fetchall()
            return [self._row_to_record(row) for row in rows]

    def mark_payment_expired(self, payment_id: str) -> PaymentRecord | None:
        with self._lock, self._connect() as conn:
            conn.execute(
                "UPDATE payments SET status = ? WHERE payment_id = ? AND status = ?",
                (PaymentStatus.EXPIRED.value, payment_id, PaymentStatus.PENDING.value),
            )
            row = conn.execute(
                "SELECT * FROM payments WHERE payment_id = ?", (payment_id,)
            ).fetchone()
            return self._row_to_record(row) if row else None

    def confirm_payment(
        self,
        payment_id: str,
        *,
        transaction_id: str,
        webhook_id: str,
        paid_at: datetime,
    ) -> tuple[PaymentRecord | None, bool]:
        with self._lock, self._connect() as conn:
            cursor = conn.execute(
                """
                UPDATE payments
                SET status = ?, transaction_id = ?, webhook_id = ?, paid_at = ?
                WHERE payment_id = ? AND status != ?
                """,
                (
                    PaymentStatus.PAID.value,
                    transaction_id,
                    webhook_id,
                    _dt_to_iso(paid_at),
                    payment_id,
                    PaymentStatus.PAID.value,
                ),
            )
            newly_confirmed = cursor.rowcount > 0
            row = conn.execute(
                "SELECT * FROM payments WHERE payment_id = ?", (payment_id,)
            ).fetchone()
            return (self._row_to_record(row) if row else None), newly_confirmed

    def has_processed_webhook(self, webhook_id: str) -> bool:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT 1 FROM processed_webhooks WHERE webhook_id = ?", (webhook_id,)
            ).fetchone()
            return row is not None

    def record_processed_webhook(
        self,
        *,
        webhook_id: str,
        event_type: str | None,
        codi_qr_id: str | None,
        transaction_id: str | None,
        raw_payload: str,
    ) -> bool:
        with self._lock, self._connect() as conn:
            cursor = conn.execute(
                """
                INSERT OR IGNORE INTO processed_webhooks (
                    webhook_id, event_type, codi_qr_id, transaction_id, raw_payload, received_at
                ) VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    webhook_id,
                    event_type,
                    codi_qr_id,
                    transaction_id,
                    raw_payload,
                    _dt_to_iso(datetime.now(timezone.utc)),
                ),
            )
            return cursor.rowcount > 0
