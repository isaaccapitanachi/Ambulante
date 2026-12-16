"""Implementación PostgreSQL de PaymentStore sobre el esquema ambulante v2.0.

Mapea cobros CoDi (pey) directamente a las tablas:
`ventas`, `detalle_venta`, `pagos`, `transacciones_pago`, `notificaciones_webhook`,
`productos`, `movimientos_inventario` y `notificaciones`.
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

from psycopg.types.json import Jsonb

from app.db import Database
from app.models import PaymentRecord, PaymentStatus, SaleItem


def _ensure_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def deduct_inventory_for_sale(
    cur: Any,
    *,
    comercio_id: int,
    venta_id: int,
    motivo: str,
) -> list[dict[str, Any]]:
    """Descuenta existencias de los productos con controla_inventario=TRUE dentro de la transacción."""
    cur.execute(
        """
        SELECT id, producto_id, nombre_producto, cantidad
        FROM detalle_venta
        WHERE venta_id = %s AND comercio_id = %s AND producto_id IS NOT NULL
        ORDER BY id ASC
        """,
        (venta_id, comercio_id),
    )
    items = cur.fetchall()
    movements: list[dict[str, Any]] = []

    for item in items:
        product_id = item["producto_id"]
        qty = Decimal(str(item["cantidad"]))
        cur.execute(
            """
            SELECT id, controla_inventario, existencia
            FROM productos
            WHERE id = %s AND comercio_id = %s
            FOR UPDATE
            """,
            (product_id, comercio_id),
        )
        prod = cur.fetchone()
        if not prod or not prod["controla_inventario"]:
            continue

        prev_stock = Decimal(str(prod["existencia"]))
        if prev_stock <= 0:
            continue
        deduct = min(prev_stock, qty)
        if deduct <= 0:
            continue

        new_stock = prev_stock - deduct
        cur.execute(
            """
            UPDATE productos
            SET existencia = %s, actualizado_en = NOW()
            WHERE id = %s AND comercio_id = %s
            """,
            (new_stock, product_id, comercio_id),
        )
        cur.execute(
            """
            INSERT INTO movimientos_inventario (
                comercio_id, producto_id, tipo_movimiento, cantidad,
                existencia_anterior, existencia_nueva, motivo, referencia_tipo, referencia_id
            ) VALUES (%s, %s, 'venta', %s, %s, %s, %s, 'venta', %s)
            RETURNING id
            """,
            (comercio_id, product_id, deduct, prev_stock, new_stock, motivo, venta_id),
        )
        mov = cur.fetchone()
        movements.append(
            {
                "movement_id": mov["id"],
                "producto_id": product_id,
                "deducted": str(deduct),
                "new_stock": str(new_stock),
            }
        )

    return movements


class PostgresPaymentStore:
    """Almacenamiento persistente en PostgreSQL compatible con el protocolo PaymentStore."""

    def __init__(self, db: Database) -> None:
        self._db = db

    def _get_pey_provider_id(self, cur: Any) -> int:
        cur.execute("SELECT id FROM proveedores_pago WHERE codigo = 'PEY' LIMIT 1")
        row = cur.fetchone()
        if row:
            return int(row["id"])
        cur.execute(
            "INSERT INTO proveedores_pago (codigo, nombre, activo) VALUES ('PEY', 'Pey', TRUE) RETURNING id"
        )
        return int(cur.fetchone()["id"])

    def _get_codi_method_id(self, cur: Any) -> int:
        cur.execute("SELECT id FROM metodos_pago WHERE codigo = 'CODI' LIMIT 1")
        row = cur.fetchone()
        if row:
            return int(row["id"])
        cur.execute(
            """
            INSERT INTO metodos_pago (codigo, nombre, requiere_confirmacion_externa, activo)
            VALUES ('CODI', 'CoDi', TRUE, TRUE)
            RETURNING id
            """
        )
        return int(cur.fetchone()["id"])

    def _resolve_comercio_id(self, cur: Any, metadata: dict[str, Any]) -> int:
        raw = metadata.get("comercio_id")
        if raw is not None:
            try:
                return int(raw)
            except (TypeError, ValueError):
                pass
        cur.execute("SELECT id FROM comercios ORDER BY id ASC LIMIT 1")
        row = cur.fetchone()
        if not row:
            raise RuntimeError("No existe ningún comercio registrado en la base de datos.")
        return int(row["id"])

    def _resolve_open_jornada_id(self, cur: Any, comercio_id: int) -> int | None:
        cur.execute(
            "SELECT id FROM jornadas_comercio WHERE comercio_id = %s AND estado = 'abierta' LIMIT 1",
            (comercio_id,),
        )
        row = cur.fetchone()
        return int(row["id"]) if row else None

    def _resolve_product_id(self, cur: Any, comercio_id: int, product_ref: str) -> int | None:
        if not product_ref:
            return None
        if product_ref.isdigit():
            cur.execute(
                "SELECT id FROM productos WHERE id = %s AND comercio_id = %s",
                (int(product_ref), comercio_id),
            )
            row = cur.fetchone()
            if row:
                return int(row["id"])
        cur.execute(
            "SELECT id FROM productos WHERE codigo = %s AND comercio_id = %s",
            (product_ref, comercio_id),
        )
        row = cur.fetchone()
        return int(row["id"]) if row else None

    def _row_to_record(self, row: dict[str, Any]) -> PaymentRecord:
        payload = row.get("respuesta_proveedor") or {}
        if isinstance(payload, str):
            payload = json.loads(payload)
        if isinstance(payload, dict) and payload.get("payment_id"):
            # Sincronizar campos autoritativos desde columnas SQL
            status_map = {
                "pendiente": PaymentStatus.PENDING.value,
                "confirmada": PaymentStatus.PAID.value,
                "expirada": PaymentStatus.EXPIRED.value,
                "rechazada": PaymentStatus.FAILED.value,
                "cancelada": PaymentStatus.FAILED.value,
                "reembolsada": PaymentStatus.FAILED.value,
            }
            payload = dict(payload)
            payload["status"] = status_map.get(row["estado"], payload.get("status", "pending"))
            if row.get("referencia_externa"):
                payload["transaction_id"] = row["referencia_externa"]
            if row.get("confirmada_en"):
                payload["paid_at"] = _ensure_utc(row["confirmada_en"]).isoformat()
            return PaymentRecord.model_validate(payload)

        # Fallback si existiera una transacción creada fuera de save_payment (ej. seed)
        status_map = {
            "pendiente": PaymentStatus.PENDING,
            "confirmada": PaymentStatus.PAID,
            "expirada": PaymentStatus.EXPIRED,
            "rechazada": PaymentStatus.FAILED,
            "cancelada": PaymentStatus.FAILED,
            "reembolsada": PaymentStatus.FAILED,
        }
        return PaymentRecord(
            payment_id=row.get("pago_referencia") or f"pay_tx_{row['id']}",
            sale_id=row.get("venta_folio") or f"sale_{row.get('venta_id', row['id'])}",
            codi_qr_id=row.get("referencia_proveedor") or "",
            num_ref="",
            amount=Decimal(str(row["importe"])),
            currency="MXN",
            concept="Cobro CoDi",
            status=status_map.get(row["estado"], PaymentStatus.PENDING),
            qr_string=row.get("qr_payload"),
            qr_image=None,
            qr_image_data_url=row.get("qr_url"),
            bank_account_id=None,
            items=[],
            metadata={},
            transaction_id=row.get("referencia_externa"),
            webhook_id=None,
            created_at=_ensure_utc(row["creado_en"]) or datetime.now(timezone.utc),
            expires_at=_ensure_utc(row.get("expira_en")),
            paid_at=_ensure_utc(row.get("confirmada_en")),
        )

    def save_payment(self, payment: PaymentRecord) -> PaymentRecord:
        record_json = payment.model_dump(mode="json")
        with self._db.connection() as conn:
            with conn.cursor() as cur:
                provider_id = self._get_pey_provider_id(cur)
                codi_method_id = self._get_codi_method_id(cur)
                comercio_id = self._resolve_comercio_id(cur, payment.metadata)

                db_venta_id = payment.metadata.get("db_venta_id")
                if db_venta_id is not None:
                    venta_id = int(db_venta_id)
                else:
                    jornada_id = self._resolve_open_jornada_id(cur, comercio_id)
                    folio = payment.sale_id[:40]
                    cur.execute(
                        """
                        INSERT INTO ventas (
                            comercio_id, jornada_id, folio, estado,
                            subtotal, descuento, total, notas
                        ) VALUES (%s, %s, %s, 'pendiente', %s, 0, %s, %s)
                        RETURNING id
                        """,
                        (comercio_id, jornada_id, folio, payment.amount, payment.amount, payment.concept),
                    )
                    venta_id = int(cur.fetchone()["id"])

                    for item in payment.items:
                        prod_id = self._resolve_product_id(cur, comercio_id, item.product_id)
                        importe = item.subtotal
                        cur.execute(
                            """
                            INSERT INTO detalle_venta (
                                venta_id, comercio_id, producto_id, codigo_producto,
                                nombre_producto, cantidad, precio_unitario, descuento, importe
                            ) VALUES (%s, %s, %s, %s, %s, %s, %s, 0, %s)
                            """,
                            (
                                venta_id,
                                comercio_id,
                                prod_id,
                                item.product_id[:60],
                                item.name[:160],
                                Decimal(item.quantity),
                                item.unit_price,
                                importe,
                            ),
                        )

                    record_json["metadata"] = dict(record_json.get("metadata") or {})
                    record_json["metadata"]["db_venta_id"] = venta_id
                    record_json["metadata"]["comercio_id"] = comercio_id

                cur.execute(
                    """
                    INSERT INTO pagos (
                        comercio_id, venta_id, metodo_pago_id, monto, estado, referencia
                    ) VALUES (%s, %s, %s, %s, 'pendiente', %s)
                    RETURNING id
                    """,
                    (comercio_id, venta_id, codi_method_id, payment.amount, payment.payment_id),
                )
                pago_id = int(cur.fetchone()["id"])

                cur.execute(
                    """
                    INSERT INTO transacciones_pago (
                        pago_id, proveedor_id, referencia_proveedor, estado,
                        importe, qr_payload, qr_url, expira_en, respuesta_proveedor
                    ) VALUES (%s, %s, %s, 'pendiente', %s, %s, %s, %s, %s)
                    RETURNING id
                    """,
                    (
                        pago_id,
                        provider_id,
                        payment.codi_qr_id,
                        payment.amount,
                        payment.qr_string,
                        payment.qr_image_data_url,
                        _ensure_utc(payment.expires_at),
                        Jsonb(record_json),
                    ),
                )
            conn.commit()
        return PaymentRecord.model_validate(record_json)

    def get_payment(self, payment_id: str) -> PaymentRecord | None:
        with self._db.connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT t.*, p.referencia AS pago_referencia, p.venta_id, v.folio AS venta_folio
                    FROM transacciones_pago t
                    JOIN pagos p ON p.id = t.pago_id
                    JOIN ventas v ON v.id = p.venta_id
                    WHERE p.referencia = %s
                    ORDER BY t.id DESC
                    LIMIT 1
                    """,
                    (payment_id,),
                )
                row = cur.fetchone()
                return self._row_to_record(row) if row else None

    def get_payment_by_codi_qr_id(self, codi_qr_id: str) -> PaymentRecord | None:
        with self._db.connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT t.*, p.referencia AS pago_referencia, p.venta_id, v.folio AS venta_folio
                    FROM transacciones_pago t
                    JOIN pagos p ON p.id = t.pago_id
                    JOIN ventas v ON v.id = p.venta_id
                    WHERE t.referencia_proveedor = %s
                    ORDER BY t.id DESC
                    LIMIT 1
                    """,
                    (codi_qr_id,),
                )
                row = cur.fetchone()
                return self._row_to_record(row) if row else None

    def list_payments(
        self,
        *,
        status: PaymentStatus | None = None,
        limit: int = 100,
    ) -> list[PaymentRecord]:
        sql_status_map = {
            PaymentStatus.PENDING: "pendiente",
            PaymentStatus.PAID: "confirmada",
            PaymentStatus.EXPIRED: "expirada",
            PaymentStatus.FAILED: "rechazada",
        }
        with self._db.connection() as conn:
            with conn.cursor() as cur:
                if status is not None:
                    cur.execute(
                        """
                        SELECT t.*, p.referencia AS pago_referencia, p.venta_id, v.folio AS venta_folio
                        FROM transacciones_pago t
                        JOIN pagos p ON p.id = t.pago_id
                        JOIN ventas v ON v.id = p.venta_id
                        WHERE t.estado = %s
                        ORDER BY t.creado_en DESC
                        LIMIT %s
                        """,
                        (sql_status_map[status], limit),
                    )
                else:
                    cur.execute(
                        """
                        SELECT t.*, p.referencia AS pago_referencia, p.venta_id, v.folio AS venta_folio
                        FROM transacciones_pago t
                        JOIN pagos p ON p.id = t.pago_id
                        JOIN ventas v ON v.id = p.venta_id
                        ORDER BY t.creado_en DESC
                        LIMIT %s
                        """,
                        (limit,),
                    )
                return [self._row_to_record(r) for r in cur.fetchall()]

    def mark_payment_expired(self, payment_id: str) -> PaymentRecord | None:
        with self._db.connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT t.id AS tx_id, t.estado, t.respuesta_proveedor,
                           p.id AS pago_id, p.venta_id, p.comercio_id,
                           p.referencia AS pago_referencia, v.folio AS venta_folio
                    FROM transacciones_pago t
                    JOIN pagos p ON p.id = t.pago_id
                    JOIN ventas v ON v.id = p.venta_id
                    WHERE p.referencia = %s
                    FOR UPDATE OF t, p, v
                    """,
                    (payment_id,),
                )
                row = cur.fetchone()
                if not row:
                    return None
                if row["estado"] == "pendiente":
                    payload = dict(row["respuesta_proveedor"] or {})
                    payload["status"] = PaymentStatus.EXPIRED.value
                    cur.execute(
                        """
                        UPDATE transacciones_pago
                        SET estado = 'expirada', respuesta_proveedor = %s, actualizado_en = NOW()
                        WHERE id = %s
                        """,
                        (Jsonb(payload), row["tx_id"]),
                    )
                    cur.execute(
                        "UPDATE pagos SET estado = 'cancelado' WHERE id = %s AND estado = 'pendiente'",
                        (row["pago_id"],),
                    )
                    cur.execute(
                        """
                        UPDATE ventas
                        SET estado = 'expirada'
                        WHERE id = %s AND estado = 'pendiente'
                        """,
                        (row["venta_id"],),
                    )
            conn.commit()
        return self.get_payment(payment_id)

    def confirm_payment(
        self,
        payment_id: str,
        *,
        transaction_id: str,
        webhook_id: str,
        paid_at: datetime,
    ) -> tuple[PaymentRecord | None, bool]:
        paid_utc = _ensure_utc(paid_at) or datetime.now(timezone.utc)
        newly_confirmed = False

        with self._db.connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT t.id AS tx_id, t.estado AS tx_estado, t.importe, t.respuesta_proveedor,
                           p.id AS pago_id, p.venta_id, p.comercio_id, p.referencia AS pago_referencia,
                           v.estado AS venta_estado, v.folio AS venta_folio
                    FROM transacciones_pago t
                    JOIN pagos p ON p.id = t.pago_id
                    JOIN ventas v ON v.id = p.venta_id
                    WHERE p.referencia = %s
                    FOR UPDATE OF t, p, v
                    """,
                    (payment_id,),
                )
                row = cur.fetchone()
                if not row:
                    return None, False

                if row["tx_estado"] == "confirmada":
                    return self.get_payment(payment_id), False

                payload = dict(row["respuesta_proveedor"] or {})
                payload["status"] = PaymentStatus.PAID.value
                payload["transaction_id"] = transaction_id
                payload["webhook_id"] = webhook_id
                payload["paid_at"] = paid_utc.isoformat()

                cur.execute(
                    """
                    UPDATE transacciones_pago
                    SET estado = 'confirmada',
                        referencia_externa = %s,
                        confirmada_en = %s,
                        respuesta_proveedor = %s,
                        actualizado_en = NOW()
                    WHERE id = %s
                    """,
                    (transaction_id, paid_utc, Jsonb(payload), row["tx_id"]),
                )
                cur.execute(
                    """
                    UPDATE pagos
                    SET estado = 'confirmado', confirmado_en = %s
                    WHERE id = %s
                    """,
                    (paid_utc, row["pago_id"]),
                )

                # Verificar si todos los pagos de la venta ya están confirmados (soporta pago mixto)
                cur.execute(
                    """
                    SELECT COUNT(*) AS pendientes
                    FROM pagos
                    WHERE venta_id = %s AND estado <> 'confirmado'
                    """,
                    (row["venta_id"],),
                )
                pending_count = int(cur.fetchone()["pendientes"])

                if pending_count == 0 and row["venta_estado"] != "pagada":
                    cur.execute(
                        """
                        UPDATE ventas
                        SET estado = 'pagada', pagada_en = %s
                        WHERE id = %s
                        """,
                        (paid_utc, row["venta_id"]),
                    )
                    # Descuento automático de inventario en la misma transacción
                    deduct_inventory_for_sale(
                        cur,
                        comercio_id=int(row["comercio_id"]),
                        venta_id=int(row["venta_id"]),
                        motivo=f"Venta CoDi confirmada {row['venta_folio']}",
                    )

                # Notificación visible en la app del comerciante
                cur.execute(
                    """
                    INSERT INTO notificaciones (comercio_id, tipo, titulo, mensaje, datos)
                    VALUES (%s, 'pago_confirmado', 'Pago CoDi confirmado', %s, %s)
                    """,
                    (
                        int(row["comercio_id"]),
                        f"Se confirmó cobro CoDi por ${Decimal(str(row['importe'])):.2f} MXN (Folio {row['venta_folio']}).",
                        Jsonb(
                            {
                                "payment_id": payment_id,
                                "venta_id": int(row["venta_id"]),
                                "transaction_id": transaction_id,
                                "amount": str(row["importe"]),
                            }
                        ),
                    ),
                )
                newly_confirmed = True
            conn.commit()

        return self.get_payment(payment_id), newly_confirmed

    def has_processed_webhook(self, webhook_id: str) -> bool:
        with self._db.connection() as conn:
            with conn.cursor() as cur:
                provider_id = self._get_pey_provider_id(cur)
                cur.execute(
                    """
                    SELECT 1
                    FROM notificaciones_webhook
                    WHERE proveedor_id = %s AND identificador_evento = %s
                    LIMIT 1
                    """,
                    (provider_id, webhook_id),
                )
                return cur.fetchone() is not None

    def record_processed_webhook(
        self,
        *,
        webhook_id: str,
        event_type: str | None,
        codi_qr_id: str | None,
        transaction_id: str | None,
        raw_payload: str,
    ) -> bool:
        try:
            parsed_payload = json.loads(raw_payload)
        except Exception:
            parsed_payload = {"raw": raw_payload}

        with self._db.connection() as conn:
            with conn.cursor() as cur:
                provider_id = self._get_pey_provider_id(cur)
                tx_id = None
                if codi_qr_id:
                    cur.execute(
                        "SELECT id FROM transacciones_pago WHERE referencia_proveedor = %s ORDER BY id DESC LIMIT 1",
                        (codi_qr_id,),
                    )
                    tx_row = cur.fetchone()
                    if tx_row:
                        tx_id = int(tx_row["id"])

                cur.execute(
                    """
                    INSERT INTO notificaciones_webhook (
                        proveedor_id, transaccion_id, identificador_evento, tipo_evento,
                        payload, firma_validada, procesado, procesado_en
                    ) VALUES (%s, %s, %s, %s, %s, TRUE, TRUE, NOW())
                    ON CONFLICT (proveedor_id, identificador_evento) DO NOTHING
                    RETURNING id
                    """,
                    (provider_id, tx_id, webhook_id, event_type, Jsonb(parsed_payload)),
                )
                inserted = cur.fetchone() is not None
            conn.commit()
        return inserted
