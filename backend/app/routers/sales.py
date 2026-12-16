"""Endpoints de ventas (efectivo, CoDi, mixto), jornadas, corte de caja, transacciones y reportes (Vistas 17-30)."""

from __future__ import annotations

import secrets
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from psycopg.errors import UniqueViolation
from pydantic import BaseModel, Field

from app.models import CreateCodiPaymentRequest, SaleItem, quantize_mxn
from app.pey import PeyAPIError, PeyConfigError
from app.postgres_store import deduct_inventory_for_sale
from app.security import get_current_user, get_db

router = APIRouter(prefix="/api", tags=["Ventas, Jornadas y Corte de Caja"])


class OpenShiftRequest(BaseModel):
    efectivo_inicial: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    notas: str | None = Field(default=None, max_length=500)


class CloseShiftRequest(BaseModel):
    efectivo_contado: Decimal = Field(ge=Decimal("0.00"))
    notas: str | None = Field(default=None, max_length=500)


class SaleLineInput(BaseModel):
    producto_id: int | None = None
    codigo_producto: str | None = Field(default=None, max_length=60)
    nombre_producto: str | None = Field(default=None, max_length=160)
    cantidad: Decimal = Field(gt=Decimal("0"))
    precio_unitario: Decimal | None = Field(default=None, ge=Decimal("0.00"))
    descuento: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))


class PaymentSplitInput(BaseModel):
    metodo: Literal["EFECTIVO", "CODI"]
    monto: Decimal = Field(gt=Decimal("0.00"))


class CreateSaleRequest(BaseModel):
    items: list[SaleLineInput] = Field(min_length=1, max_length=100)
    payments: list[PaymentSplitInput] = Field(min_length=1, max_length=4)
    descuento: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    cliente_id: int | None = None
    notas: str | None = Field(default=None, max_length=500)
    codi_concept: str | None = Field(default=None, max_length=40)
    codi_expiration_seconds: int = Field(default=600, ge=0, le=86400)


class CustomerRequest(BaseModel):
    nombre: str = Field(min_length=1, max_length=160)
    telefono: str | None = Field(default=None, max_length=20)
    correo: str | None = Field(default=None, max_length=254)
    notas: str | None = Field(default=None, max_length=500)


def _cid(current: dict[str, Any]) -> int:
    cid = current.get("comercio_id")
    if not cid:
        raise HTTPException(status_code=404, detail="Comercio no encontrado.")
    return int(cid)


def _compute_shift_totals(cur: Any, comercio_id: int, jornada_id: int, efectivo_inicial: Decimal) -> dict[str, Any]:
    cur.execute(
        """
        SELECT
            mp.id AS metodo_pago_id,
            mp.codigo,
            mp.nombre,
            COALESCE(SUM(pg.monto), 0) AS total_confirmado,
            COUNT(pg.id) AS cantidad_pagos
        FROM metodos_pago mp
        LEFT JOIN pagos pg
               ON pg.metodo_pago_id = mp.id
              AND pg.comercio_id = %s
              AND pg.estado = 'confirmado'
              AND pg.venta_id IN (
                  SELECT id FROM ventas
                  WHERE comercio_id = %s AND jornada_id = %s AND estado = 'pagada'
              )
        WHERE mp.activo = TRUE
        GROUP BY mp.id, mp.codigo, mp.nombre
        ORDER BY mp.id ASC
        """,
        (comercio_id, comercio_id, jornada_id),
    )
    breakdown = [dict(r) for r in cur.fetchall()]

    total_efectivo = Decimal("0.00")
    total_digital = Decimal("0.00")
    for b in breakdown:
        amt = quantize_mxn(b["total_confirmado"])
        if b["codigo"] == "EFECTIVO":
            total_efectivo += amt
        else:
            total_digital += amt

    total_ventas = quantize_mxn(total_efectivo + total_digital)
    efectivo_esperado = quantize_mxn(efectivo_inicial + total_efectivo)

    cur.execute(
        """
        SELECT
            COUNT(*) FILTER (WHERE estado = 'pagada') AS ventas_pagadas,
            COUNT(*) FILTER (WHERE estado = 'pendiente') AS ventas_pendientes,
            COUNT(*) FILTER (WHERE estado IN ('cancelada', 'expirada')) AS ventas_canceladas
        FROM ventas
        WHERE comercio_id = %s AND jornada_id = %s
        """,
        (comercio_id, jornada_id),
    )
    counts = dict(cur.fetchone())

    return {
        "total_ventas": total_ventas,
        "total_efectivo": total_efectivo,
        "total_digital": total_digital,
        "efectivo_inicial": quantize_mxn(efectivo_inicial),
        "efectivo_esperado": efectivo_esperado,
        "detalle_por_metodo": breakdown,
        **counts,
    }


# --- Jornadas y Corte de Caja (Vistas 27, 28, 29) ---

@router.get("/shifts/current")
def get_current_shift(current: dict[str, Any] = Depends(get_current_user), db=Depends(get_db)) -> dict[str, Any]:
    comercio_id = _cid(current)
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT * FROM jornadas_comercio WHERE comercio_id = %s AND estado = 'abierta' LIMIT 1",
                (comercio_id,),
            )
            shift = cur.fetchone()
            if not shift:
                return {"jornada": None, "resumen": None}
            shift_dict = dict(shift)
            resumen = _compute_shift_totals(
                cur, comercio_id, int(shift_dict["id"]), Decimal(str(shift_dict["efectivo_inicial"]))
            )
    return {"jornada": shift_dict, "resumen": resumen}


@router.post("/shifts/open", status_code=status.HTTP_201_CREATED)
def open_shift(
    payload: OpenShiftRequest,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _cid(current)
    with db.connection() as conn:
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO jornadas_comercio (comercio_id, efectivo_inicial, notas, estado)
                    VALUES (%s, %s, %s, 'abierta')
                    RETURNING *
                    """,
                    (comercio_id, quantize_mxn(payload.efectivo_inicial), payload.notas),
                )
                shift = dict(cur.fetchone())
            conn.commit()
        except UniqueViolation as exc:
            conn.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Ya existe una jornada abierta para este comercio. Ciérrala antes de abrir otra.",
            ) from exc
    return {"jornada": shift}


@router.get("/shifts/preview-close")
def preview_close_shift(current: dict[str, Any] = Depends(get_current_user), db=Depends(get_db)) -> dict[str, Any]:
    result = get_current_shift(current=current, db=db)
    if not result["jornada"]:
        raise HTTPException(status_code=400, detail="No hay ninguna jornada abierta para hacer corte.")
    return result


@router.post("/shifts/close", status_code=status.HTTP_201_CREATED)
def close_shift(
    payload: CloseShiftRequest,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _cid(current)
    contado = quantize_mxn(payload.efectivo_contado)
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT * FROM jornadas_comercio WHERE comercio_id = %s AND estado = 'abierta' FOR UPDATE",
                (comercio_id,),
            )
            shift = cur.fetchone()
            if not shift:
                raise HTTPException(status_code=400, detail="No hay ninguna jornada abierta para cerrar.")

            jornada_id = int(shift["id"])
            totals = _compute_shift_totals(cur, comercio_id, jornada_id, Decimal(str(shift["efectivo_inicial"])))
            diferencia = quantize_mxn(contado - totals["efectivo_esperado"])

            cur.execute(
                """
                UPDATE jornadas_comercio
                SET estado = 'cerrada', cerrada_en = NOW()
                WHERE id = %s
                RETURNING *
                """,
                (jornada_id,),
            )
            closed_shift = dict(cur.fetchone())

            cur.execute(
                """
                INSERT INTO cortes_caja (
                    comercio_id, jornada_id, total_ventas, total_efectivo, total_digital,
                    efectivo_esperado, efectivo_contado, diferencia, notas
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING *
                """,
                (
                    comercio_id,
                    jornada_id,
                    totals["total_ventas"],
                    totals["total_efectivo"],
                    totals["total_digital"],
                    totals["efectivo_esperado"],
                    contado,
                    diferencia,
                    payload.notas,
                ),
            )
            corte = dict(cur.fetchone())

            detalle_rows = []
            for item in totals["detalle_por_metodo"]:
                cur.execute(
                    """
                    INSERT INTO detalle_corte_caja (corte_id, metodo_pago_id, total_confirmado, cantidad_pagos)
                    VALUES (%s, %s, %s, %s)
                    RETURNING *
                    """,
                    (
                        corte["id"],
                        item["metodo_pago_id"],
                        quantize_mxn(item["total_confirmado"]),
                        int(item["cantidad_pagos"]),
                    ),
                )
                det = dict(cur.fetchone())
                det["metodo_codigo"] = item["codigo"]
                det["metodo_nombre"] = item["nombre"]
                detalle_rows.append(det)
        conn.commit()

    return {"jornada": closed_shift, "corte": corte, "detalle": detalle_rows}


@router.get("/shifts/history")
def list_shifts_history(
    limit: int = Query(default=30, ge=1, le=100),
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> list[dict[str, Any]]:
    comercio_id = _cid(current)
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT j.*,
                       cc.id AS corte_id,
                       cc.total_ventas,
                       cc.total_efectivo,
                       cc.total_digital,
                       cc.efectivo_esperado,
                       cc.efectivo_contado,
                       cc.diferencia,
                       cc.realizado_en
                FROM jornadas_comercio j
                LEFT JOIN cortes_caja cc ON cc.jornada_id = j.id
                WHERE j.comercio_id = %s
                ORDER BY j.abierta_en DESC
                LIMIT %s
                """,
                (comercio_id, limit),
            )
            return [dict(r) for r in cur.fetchall()]


@router.get("/shifts/cortes/{corte_id}")
def get_corte_detail(
    corte_id: int,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _cid(current)
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT cc.*, j.abierta_en, j.cerrada_en, j.efectivo_inicial
                FROM cortes_caja cc
                JOIN jornadas_comercio j ON j.id = cc.jornada_id
                WHERE cc.id = %s AND cc.comercio_id = %s
                """,
                (corte_id, comercio_id),
            )
            corte = cur.fetchone()
            if not corte:
                raise HTTPException(status_code=404, detail="Corte de caja no encontrado.")
            cur.execute(
                """
                SELECT d.*, mp.codigo AS metodo_codigo, mp.nombre AS metodo_nombre
                FROM detalle_corte_caja d
                JOIN metodos_pago mp ON mp.id = d.metodo_pago_id
                WHERE d.corte_id = %s
                ORDER BY mp.id ASC
                """,
                (corte_id,),
            )
            detalle = [dict(r) for r in cur.fetchall()]
    return {"corte": dict(corte), "detalle": detalle}


# --- Ventas y Cobros (Vistas 17-26) ---

@router.post("/sales", status_code=status.HTTP_201_CREATED)
async def create_sale(
    payload: CreateSaleRequest,
    request: Request,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    """Crea una venta con pago en efectivo, CoDi (vía pey) o mixto (efectivo + CoDi)."""
    comercio_id = _cid(current)
    codi_splits = [p for p in payload.payments if p.metodo == "CODI"]
    cash_splits = [p for p in payload.payments if p.metodo == "EFECTIVO"]

    if len(codi_splits) > 1:
        raise HTTPException(
            status_code=422,
            detail="Solo se admite un cobro CoDi por venta; combina el monto digital en una sola línea.",
        )

    codi_amount = quantize_mxn(codi_splits[0].monto) if codi_splits else Decimal("0.00")
    cash_amount = quantize_mxn(sum((quantize_mxn(p.monto) for p in cash_splits), Decimal("0.00")))
    payments_total = quantize_mxn(codi_amount + cash_amount)

    resolved_lines: list[dict[str, Any]] = []
    subtotal = Decimal("0.00")

    with db.connection() as conn:
        with conn.cursor() as cur:
            # Resolver catálogo y validar stock
            for line in payload.items:
                prod_row = None
                if line.producto_id is not None:
                    cur.execute(
                        """
                        SELECT id, codigo, nombre, precio_venta, controla_inventario, existencia, activo
                        FROM productos
                        WHERE id = %s AND comercio_id = %s AND eliminado_en IS NULL
                        """,
                        (line.producto_id, comercio_id),
                    )
                    prod_row = cur.fetchone()
                    if not prod_row:
                        raise HTTPException(
                            status_code=404,
                            detail=f"Producto {line.producto_id} no encontrado en tu comercio.",
                        )
                    if prod_row["controla_inventario"] and Decimal(str(prod_row["existencia"])) < line.cantidad:
                        raise HTTPException(
                            status_code=400,
                            detail=(
                                f"Stock insuficiente para '{prod_row['nombre']}': "
                                f"disponible {prod_row['existencia']}, solicitado {line.cantidad}."
                            ),
                        )

                unit_price = (
                    quantize_mxn(line.precio_unitario)
                    if line.precio_unitario is not None
                    else (quantize_mxn(prod_row["precio_venta"]) if prod_row else None)
                )
                if unit_price is None:
                    raise HTTPException(
                        status_code=422,
                        detail="Cada artículo sin producto_id debe indicar precio_unitario y nombre_producto.",
                    )
                nombre = (
                    line.nombre_producto.strip()
                    if line.nombre_producto
                    else (prod_row["nombre"] if prod_row else "Producto")
                )
                codigo = (
                    line.codigo_producto.strip()
                    if line.codigo_producto
                    else (prod_row["codigo"] if prod_row else None)
                )
                line_disc = quantize_mxn(line.descuento)
                importe = quantize_mxn(line.cantidad * unit_price - line_disc)
                if importe < 0:
                    raise HTTPException(status_code=422, detail="El descuento de línea supera el importe.")

                subtotal += importe
                resolved_lines.append(
                    {
                        "producto_id": int(prod_row["id"]) if prod_row else None,
                        "codigo_producto": codigo,
                        "nombre_producto": nombre,
                        "cantidad": line.cantidad,
                        "precio_unitario": unit_price,
                        "descuento": line_disc,
                        "importe": importe,
                    }
                )

            descuento_total = quantize_mxn(payload.descuento)
            total = quantize_mxn(subtotal - descuento_total)
            if total <= 0:
                raise HTTPException(status_code=422, detail="El total de la venta debe ser mayor a $0.00.")
            if payments_total != total:
                raise HTTPException(
                    status_code=422,
                    detail=f"La suma de pagos (${payments_total}) no coincide con el total de la venta (${total}).",
                )

            destination_account: dict[str, Any] | None = None
            target_pey_bank_account_id: str | None = None
            if codi_amount > 0:
                cur.execute(
                    """
                    SELECT ip.estado AS integracion_estado,
                           ip.modalidad_integracion,
                           ip.identificador_comercio,
                           cb.banco,
                           cb.titular,
                           cb.cuenta_enmascarada,
                           cb.proveedor_cuenta_id,
                           cb.estado AS cuenta_estado
                    FROM integraciones_pago ip
                    JOIN proveedores_pago pp ON pp.id = ip.proveedor_id
                    LEFT JOIN cuentas_bancarias cb
                      ON cb.id = COALESCE(
                          ip.cuenta_bancaria_id,
                          (SELECT id FROM cuentas_bancarias
                           WHERE comercio_id = ip.comercio_id AND es_principal = TRUE
                           LIMIT 1)
                      )
                    WHERE ip.comercio_id = %s AND pp.codigo = 'PEY'
                    LIMIT 1
                    """,
                    (comercio_id,),
                )
                pey_link = cur.fetchone()
                if not pey_link or not pey_link["cuenta_enmascarada"] or not pey_link["proveedor_cuenta_id"]:
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail=(
                            "Tu cuenta bancaria aún no está registrada y validada en Pey. "
                            "Ve a «Cobros y pagos → Vincular Pey» e ingresa tu CLABE de 18 dígitos para darla de alta ante Pey/Banxico."
                        ),
                    )
                if pey_link["cuenta_estado"] in ("pendiente", "validando") or pey_link["integracion_estado"] == "validando":
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail=(
                            f"Tu cuenta ({pey_link['banco']} · {pey_link['cuenta_enmascarada']}, ID Pey {pey_link['proveedor_cuenta_id']}) "
                            "ya está registrada en Pey, pero Banxico aún la está activando (tarda hasta 5 días hábiles). "
                            "Por seguridad no enviamos tus cobros a otra cuenta; mientras tanto puedes cobrar en efectivo."
                        ),
                    )
                if pey_link["integracion_estado"] != "activo" or pey_link["cuenta_estado"] != "activa":
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail=(
                            f"Tu cuenta bancaria en Pey no está activa (estado: {pey_link['cuenta_estado']}). "
                            "Revisa «Cobros y pagos → Vincular Pey» para validar o registrar otra CLABE."
                        ),
                    )

                raw_pid = str(pey_link["proveedor_cuenta_id"])
                is_demo_account = raw_pid == "demo_pey_platform"
                target_pey_bank_account_id = None if is_demo_account else raw_pid
                destination_account = {
                    "banco": pey_link["banco"],
                    "titular": pey_link["titular"],
                    "cuenta_enmascarada": pey_link["cuenta_enmascarada"],
                    "bank_account_id": raw_pid,
                    "is_demo_account": is_demo_account,
                    "modalidad_integracion": pey_link["modalidad_integracion"],
                    "identificador_comercio": pey_link["identificador_comercio"],
                }

            # Obtener o abrir jornada activa si existe
            cur.execute(
                "SELECT id FROM jornadas_comercio WHERE comercio_id = %s AND estado = 'abierta' LIMIT 1",
                (comercio_id,),
            )
            jornada_row = cur.fetchone()
            jornada_id = int(jornada_row["id"]) if jornada_row else None

            folio = f"VTA-{datetime.now(timezone.utc).strftime('%y%m%d')}-{secrets.token_hex(3).upper()}"
            is_instant_cash = codi_amount == 0
            venta_estado = "pagada" if is_instant_cash else "pendiente"
            pagada_en = datetime.now(timezone.utc) if is_instant_cash else None

            cur.execute(
                """
                INSERT INTO ventas (
                    comercio_id, jornada_id, cliente_id, folio, estado,
                    subtotal, descuento, total, notas, pagada_en
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING *
                """,
                (
                    comercio_id,
                    jornada_id,
                    payload.cliente_id,
                    folio,
                    venta_estado,
                    subtotal,
                    descuento_total,
                    total,
                    payload.notas,
                    pagada_en,
                ),
            )
            venta = dict(cur.fetchone())
            venta_id = int(venta["id"])

            for rl in resolved_lines:
                cur.execute(
                    """
                    INSERT INTO detalle_venta (
                        venta_id, comercio_id, producto_id, codigo_producto,
                        nombre_producto, cantidad, precio_unitario, descuento, importe
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        venta_id,
                        comercio_id,
                        rl["producto_id"],
                        rl["codigo_producto"],
                        rl["nombre_producto"],
                        rl["cantidad"],
                        rl["precio_unitario"],
                        rl["descuento"],
                        rl["importe"],
                    ),
                )

            if cash_amount > 0:
                cur.execute("SELECT id FROM metodos_pago WHERE codigo = 'EFECTIVO' LIMIT 1")
                cash_method_id = int(cur.fetchone()["id"])
                cur.execute(
                    """
                    INSERT INTO pagos (
                        comercio_id, venta_id, metodo_pago_id, monto, estado, confirmado_en, referencia
                    ) VALUES (%s, %s, %s, %s, 'confirmado', NOW(), %s)
                    """,
                    (comercio_id, venta_id, cash_method_id, cash_amount, f"EF-{folio}"),
                )

            inventory_movements: list[dict[str, Any]] = []
            if is_instant_cash:
                inventory_movements = deduct_inventory_for_sale(
                    cur,
                    comercio_id=comercio_id,
                    venta_id=venta_id,
                    motivo=f"Venta en efectivo {folio}",
                )
        conn.commit()

    codi_payment = None
    if codi_amount > 0:
        payment_service = request.app.state.payment_service
        concept = (payload.codi_concept or f"Venta {folio}")[:40]
        sale_items_for_codi = [
            SaleItem(
                product_id=str(rl["producto_id"] or rl["codigo_producto"] or "item"),
                name=rl["nombre_producto"][:120],
                quantity=max(1, int(rl["cantidad"])),
                unit_price=max(Decimal("0.01"), rl["precio_unitario"]),
            )
            for rl in resolved_lines
            if rl["precio_unitario"] > 0
        ]
        codi_req = CreateCodiPaymentRequest(
            amount=codi_amount,
            concept=concept,
            expiration_seconds=payload.codi_expiration_seconds,
            sale_id=folio,
            bank_account_id=target_pey_bank_account_id,
            items=sale_items_for_codi,
            metadata={"db_venta_id": venta_id, "comercio_id": comercio_id},
        )
        try:
            codi_payment = await payment_service.create_codi_payment(codi_req)
        except (PeyConfigError, PeyAPIError) as exc:
            # Cancelar venta pendiente si pey no pudo generar el QR
            with db.connection() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        "UPDATE ventas SET estado = 'cancelada', cancelada_en = NOW() WHERE id = %s",
                        (venta_id,),
                    )
                conn.commit()
            status_code = (
                status.HTTP_503_SERVICE_UNAVAILABLE
                if isinstance(exc, PeyConfigError)
                else (exc.status_code if exc.status_code in (400, 401, 403, 404, 422, 429) else 502)
            )
            raise HTTPException(status_code=status_code, detail=str(exc)) from exc

    return {
        "venta": venta,
        "items": resolved_lines,
        "codi_payment": codi_payment.model_dump(mode="json") if codi_payment else None,
        "destination_account": destination_account,
        "sse_url": f"/api/payments/{codi_payment.payment_id}/events" if codi_payment else None,
        "inventory_movements": inventory_movements,
    }


@router.get("/sales")
def list_sales(
    estado: str | None = Query(default=None),
    jornada_id: int | None = Query(default=None),
    search: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> list[dict[str, Any]]:
    comercio_id = _cid(current)
    clauses = ["v.comercio_id = %s"]
    params: list[Any] = [comercio_id]

    if estado:
        clauses.append("v.estado = %s")
        params.append(estado)
    if jornada_id is not None:
        clauses.append("v.jornada_id = %s")
        params.append(jornada_id)
    if search and search.strip():
        like = f"%{search.strip()}%"
        clauses.append("(v.folio ILIKE %s OR COALESCE(v.notas, '') ILIKE %s)")
        params.extend([like, like])
    params.append(limit)

    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"""
                SELECT v.*,
                       COALESCE(
                           ARRAY_AGG(DISTINCT mp.codigo) FILTER (WHERE mp.codigo IS NOT NULL),
                           ARRAY[]::VARCHAR[]
                       ) AS metodos_pago,
                       (SELECT COUNT(*) FROM detalle_venta dv WHERE dv.venta_id = v.id) AS total_partidas
                FROM ventas v
                LEFT JOIN pagos pg ON pg.venta_id = v.id AND pg.comercio_id = v.comercio_id
                LEFT JOIN metodos_pago mp ON mp.id = pg.metodo_pago_id
                WHERE {' AND '.join(clauses)}
                GROUP BY v.id
                ORDER BY v.creada_en DESC
                LIMIT %s
                """,
                params,
            )
            return [dict(r) for r in cur.fetchall()]


@router.get("/sales/{sale_id}")
def get_sale_detail(
    sale_id: int,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _cid(current)
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT * FROM ventas WHERE id = %s AND comercio_id = %s",
                (sale_id, comercio_id),
            )
            venta = cur.fetchone()
            if not venta:
                raise HTTPException(status_code=404, detail="Venta no encontrada.")

            cur.execute(
                "SELECT * FROM detalle_venta WHERE venta_id = %s AND comercio_id = %s ORDER BY id ASC",
                (sale_id, comercio_id),
            )
            items = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT pg.*, mp.codigo AS metodo_codigo, mp.nombre AS metodo_nombre,
                       tx.id AS transaccion_id, tx.referencia_proveedor AS codi_qr_id,
                       tx.referencia_externa AS transaction_id, tx.estado AS transaccion_estado,
                       tx.expira_en, tx.confirmada_en AS transaccion_confirmada_en
                FROM pagos pg
                JOIN metodos_pago mp ON mp.id = pg.metodo_pago_id
                LEFT JOIN transacciones_pago tx ON tx.pago_id = pg.id
                WHERE pg.venta_id = %s AND pg.comercio_id = %s
                ORDER BY pg.id ASC
                """,
                (sale_id, comercio_id),
            )
            pagos = [dict(r) for r in cur.fetchall()]
    return {"venta": dict(venta), "items": items, "pagos": pagos}


@router.post("/sales/{sale_id}/cancel")
def cancel_pending_sale(
    sale_id: int,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _cid(current)
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT * FROM ventas WHERE id = %s AND comercio_id = %s FOR UPDATE",
                (sale_id, comercio_id),
            )
            venta = cur.fetchone()
            if not venta:
                raise HTTPException(status_code=404, detail="Venta no encontrada.")
            if venta["estado"] != "pendiente":
                raise HTTPException(
                    status_code=400,
                    detail=f"Solo se pueden cancelar ventas pendientes (estado actual: '{venta['estado']}').",
                )
            cur.execute(
                "UPDATE ventas SET estado = 'cancelada', cancelada_en = NOW() WHERE id = %s RETURNING *",
                (sale_id,),
            )
            updated = dict(cur.fetchone())
            cur.execute(
                "UPDATE pagos SET estado = 'cancelado' WHERE venta_id = %s AND estado = 'pendiente'",
                (sale_id,),
            )
            cur.execute(
                """
                UPDATE transacciones_pago
                SET estado = 'cancelada', actualizado_en = NOW()
                WHERE pago_id IN (SELECT id FROM pagos WHERE venta_id = %s)
                  AND estado = 'pendiente'
                """,
                (sale_id,),
            )
        conn.commit()
    return {"venta": updated}


@router.get("/transactions")
def list_transactions(
    estado: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> list[dict[str, Any]]:
    comercio_id = _cid(current)
    clauses = ["pg.comercio_id = %s"]
    params: list[Any] = [comercio_id]
    if estado:
        clauses.append("tx.estado = %s")
        params.append(estado)
    params.append(limit)

    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"""
                SELECT tx.id, tx.pago_id, tx.referencia_proveedor AS codi_qr_id,
                       tx.referencia_externa AS transaction_id, tx.estado,
                       tx.importe, tx.expira_en, tx.confirmada_en, tx.creado_en,
                       pg.referencia AS payment_id, pg.venta_id,
                       v.folio AS venta_folio, v.estado AS venta_estado,
                       pp.codigo AS proveedor_codigo, pp.nombre AS proveedor_nombre,
                       mp.codigo AS metodo_codigo,
                       EXISTS (
                           SELECT 1 FROM notificaciones_webhook nw
                           WHERE nw.transaccion_id = tx.id AND nw.firma_validada = TRUE
                       ) AS webhook_verificado
                FROM transacciones_pago tx
                JOIN pagos pg ON pg.id = tx.pago_id
                JOIN ventas v ON v.id = pg.venta_id
                JOIN metodos_pago mp ON mp.id = pg.metodo_pago_id
                LEFT JOIN proveedores_pago pp ON pp.id = tx.proveedor_id
                WHERE {' AND '.join(clauses)}
                ORDER BY tx.creado_en DESC
                LIMIT %s
                """,
                params,
            )
            return [dict(r) for r in cur.fetchall()]


def _cdmx_today() -> date:
    try:
        tz = ZoneInfo("America/Mexico_City")
    except Exception:
        tz = timezone(timedelta(hours=-6))
    return datetime.now(tz).date()


@router.get("/reports/daily")
def daily_report(
    fecha: date | None = Query(default=None),
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _cid(current)
    target_date = fecha or _cdmx_today()

    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    COUNT(*) FILTER (WHERE estado = 'pagada') AS total_ordenes,
                    COALESCE(SUM(total) FILTER (WHERE estado = 'pagada'), 0) AS total_ingresos,
                    COALESCE(AVG(total) FILTER (WHERE estado = 'pagada'), 0) AS ticket_promedio,
                    COUNT(*) FILTER (WHERE estado = 'pendiente') AS pendientes
                FROM ventas
                WHERE comercio_id = %s
                  AND (creada_en AT TIME ZONE 'America/Mexico_City')::DATE = %s
                """,
                (comercio_id, target_date),
            )
            kpis = dict(cur.fetchone())

            cur.execute(
                """
                SELECT mp.codigo, mp.nombre,
                       COALESCE(SUM(pg.monto), 0) AS total,
                       COUNT(pg.id) AS operaciones
                FROM metodos_pago mp
                LEFT JOIN pagos pg
                       ON pg.metodo_pago_id = mp.id
                      AND pg.comercio_id = %s
                      AND pg.estado = 'confirmado'
                      AND (pg.confirmado_en AT TIME ZONE 'America/Mexico_City')::DATE = %s
                WHERE mp.activo = TRUE
                GROUP BY mp.id, mp.codigo, mp.nombre
                ORDER BY mp.id ASC
                """,
                (comercio_id, target_date),
            )
            por_metodo = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT EXTRACT(HOUR FROM (pagada_en AT TIME ZONE 'America/Mexico_City'))::INT AS hora,
                       COALESCE(SUM(total), 0) AS total,
                       COUNT(*) AS ventas
                FROM ventas
                WHERE comercio_id = %s
                  AND estado = 'pagada'
                  AND (pagada_en AT TIME ZONE 'America/Mexico_City')::DATE = %s
                GROUP BY hora
                ORDER BY hora ASC
                """,
                (comercio_id, target_date),
            )
            por_hora = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT dv.nombre_producto,
                       SUM(dv.cantidad) AS unidades,
                       SUM(dv.importe) AS ingresos
                FROM detalle_venta dv
                JOIN ventas v ON v.id = dv.venta_id
                WHERE dv.comercio_id = %s
                  AND v.estado = 'pagada'
                  AND (v.pagada_en AT TIME ZONE 'America/Mexico_City')::DATE = %s
                GROUP BY dv.nombre_producto
                ORDER BY ingresos DESC
                LIMIT 10
                """,
                (comercio_id, target_date),
            )
            top_productos = [dict(r) for r in cur.fetchall()]

    return {
        "fecha": target_date.isoformat(),
        "kpis": kpis,
        "por_metodo": por_metodo,
        "por_hora": por_hora,
        "top_productos": top_productos,
    }


@router.get("/customers")
def list_customers(current: dict[str, Any] = Depends(get_current_user), db=Depends(get_db)) -> list[dict[str, Any]]:
    comercio_id = _cid(current)
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT * FROM clientes WHERE comercio_id = %s ORDER BY creado_en DESC LIMIT 100",
                (comercio_id,),
            )
            return [dict(r) for r in cur.fetchall()]


@router.post("/customers", status_code=status.HTTP_201_CREATED)
def create_customer(
    payload: CustomerRequest,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _cid(current)
    with db.connection() as conn:
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO clientes (comercio_id, nombre, telefono, correo, notas)
                    VALUES (%s, %s, %s, %s, %s)
                    RETURNING *
                    """,
                    (
                        comercio_id,
                        payload.nombre.strip(),
                        payload.telefono.strip() if payload.telefono else None,
                        payload.correo.strip().lower() if payload.correo else None,
                        payload.notas,
                    ),
                )
                row = dict(cur.fetchone())
            conn.commit()
        except UniqueViolation as exc:
            conn.rollback()
            raise HTTPException(status_code=409, detail="Ya existe un cliente con ese teléfono.") from exc
    return row
