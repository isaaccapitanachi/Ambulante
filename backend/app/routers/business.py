"""Endpoints de perfil del comerciante, datos fiscales, horarios, configuración Pey/CoDi y notificaciones (Vistas 05-09, 27, 32)."""

from __future__ import annotations

import re
from datetime import time
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

from app.pey import PeyAPIError, PeyConfigError, validate_mexican_clabe
from app.security import get_current_user, get_db

router = APIRouter(prefix="/api", tags=["Comercio y Configuración"])


def _map_pey_codi_status(codi_status: str | None) -> tuple[str, str]:
    """Traduce el estado real de Pey (`PENDING|PROCESSING|ACTIVE|ERROR`) a (cuentas_bancarias, integraciones_pago)."""
    normalized = (codi_status or "PENDING").strip().upper()
    if normalized == "ACTIVE":
        return "activa", "activo"
    if normalized == "PROCESSING":
        return "validando", "validando"
    if normalized == "ERROR":
        return "rechazada", "rechazado"
    return "pendiente", "validando"


class UpdateProfileRequest(BaseModel):
    nombre: str | None = Field(default=None, min_length=1, max_length=100)
    apellido_paterno: str | None = Field(default=None, min_length=1, max_length=100)
    apellido_materno: str | None = Field(default=None, max_length=100)
    telefono_usuario: str | None = Field(default=None, max_length=20)
    nombre_comercial: str | None = Field(default=None, min_length=1, max_length=160)
    descripcion: str | None = Field(default=None, max_length=1000)
    giro: str | None = Field(default=None, max_length=120)
    telefono_comercio: str | None = Field(default=None, max_length=20)
    correo_contacto: str | None = Field(default=None, max_length=254)
    logotipo_url: str | None = Field(default=None, max_length=1000)


class FiscalDataRequest(BaseModel):
    tipo_persona: Literal["fisica", "moral"]
    nombre_legal: str = Field(min_length=2, max_length=200)
    rfc: str | None = Field(default=None, max_length=13)
    codigo_postal: str | None = Field(default=None, max_length=10)
    regimen_fiscal: str | None = Field(default=None, max_length=100)


class DayScheduleItem(BaseModel):
    dia_semana: int = Field(ge=0, le=6)
    hora_apertura: time | None = None
    hora_cierre: time | None = None
    cerrado: bool = False


class UpdateScheduleRequest(BaseModel):
    horarios: list[DayScheduleItem] = Field(min_length=1, max_length=7)


class BankAccountRequest(BaseModel):
    banco: str = Field(min_length=2, max_length=120)
    titular: str = Field(min_length=2, max_length=200)
    clabe: str = Field(min_length=18, max_length=18)
    tipo_persona: Literal["fisica", "moral"] | None = None
    rfc: str | None = Field(default=None, max_length=13)
    proveedor_cuenta_id: str | None = Field(default=None, max_length=150)


class AuthorizePeyRequest(BaseModel):
    version_terminos: str = Field(default="v1.0-hackaton-2026", min_length=1, max_length=40)
    aceptado: bool = True
    identificador_comercio: str | None = Field(default=None, max_length=180)
    evidencia: str | None = Field(default=None, max_length=500)


def _require_comercio_id(current: dict[str, Any]) -> int:
    cid = current.get("comercio_id")
    if not cid:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="El usuario no tiene un comercio asociado.",
        )
    return int(cid)


@router.get("/business/profile")
def get_profile(current: dict[str, Any] = Depends(get_current_user), db=Depends(get_db)) -> dict[str, Any]:
    comercio_id = _require_comercio_id(current)
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, nombre, apellido_paterno, apellido_materno, correo, telefono,
                       estado, correo_verificado_en, creado_en, actualizado_en
                FROM usuarios WHERE id = %s
                """,
                (current["user_id"],),
            )
            user = dict(cur.fetchone())
            cur.execute(
                """
                SELECT id, propietario_id, nombre_comercial, descripcion, giro, id_giro, otro_giro,
                       telefono, correo_contacto, logotipo_url, estado, creado_en, actualizado_en
                FROM comercios WHERE id = %s
                """,
                (comercio_id,),
            )
            business = dict(cur.fetchone())
    return {"user": user, "business": business}


@router.put("/business/profile")
def update_profile(
    payload: UpdateProfileRequest,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _require_comercio_id(current)
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE usuarios
                SET nombre = COALESCE(%s, nombre),
                    apellido_paterno = COALESCE(%s, apellido_paterno),
                    apellido_materno = COALESCE(%s, apellido_materno),
                    telefono = COALESCE(%s, telefono),
                    actualizado_en = NOW()
                WHERE id = %s
                """,
                (
                    payload.nombre.strip() if payload.nombre is not None else None,
                    payload.apellido_paterno.strip() if payload.apellido_paterno is not None else None,
                    payload.apellido_materno.strip() if payload.apellido_materno is not None else None,
                    payload.telefono_usuario.strip() if payload.telefono_usuario is not None else None,
                    current["user_id"],
                ),
            )
            # El editor de perfil admite texto libre. Si cambia, resolver de nuevo
            # la referencia sin alterar los giros históricos de hasta 120 caracteres.
            giro = payload.giro.strip() if payload.giro is not None else None
            if giro is not None:
                cur.execute(
                    """
                    WITH destino AS (
                        SELECT id_giro, es_otro FROM giros_negocio g
                        JOIN categorias_giro c USING (id_categoria)
                        WHERE g.activo AND c.activo AND (lower(g.nombre) = lower(%s) OR g.es_otro)
                        ORDER BY g.es_otro, g.id_giro LIMIT 1
                    )
                    UPDATE comercios SET (id_giro, otro_giro) = (
                        SELECT id_giro, CASE WHEN es_otro THEN %s END FROM destino
                        WHERE NOT es_otro OR length(%s) BETWEEN 1 AND 100
                    ) WHERE id = %s AND giro IS DISTINCT FROM %s
                    """,
                    (giro, giro, giro, comercio_id, giro),
                )
            cur.execute(
                """
                UPDATE comercios
                SET nombre_comercial = COALESCE(%s, nombre_comercial),
                    descripcion = COALESCE(%s, descripcion),
                    giro = COALESCE(%s, giro),
                    telefono = COALESCE(%s, telefono),
                    correo_contacto = COALESCE(%s, correo_contacto),
                    logotipo_url = COALESCE(%s, logotipo_url),
                    actualizado_en = NOW()
                WHERE id = %s
                """,
                (
                    payload.nombre_comercial.strip() if payload.nombre_comercial is not None else None,
                    payload.descripcion.strip() if payload.descripcion is not None else None,
                    giro,
                    payload.telefono_comercio.strip() if payload.telefono_comercio is not None else None,
                    payload.correo_contacto.strip() if payload.correo_contacto is not None else None,
                    payload.logotipo_url.strip() if payload.logotipo_url is not None else None,
                    comercio_id,
                ),
            )
        conn.commit()
    return get_profile(current=current, db=db)


@router.get("/business/fiscal")
def get_fiscal(current: dict[str, Any] = Depends(get_current_user), db=Depends(get_db)) -> dict[str, Any]:
    comercio_id = _require_comercio_id(current)
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM datos_fiscales WHERE comercio_id = %s", (comercio_id,))
            row = cur.fetchone()
    return {"fiscal": dict(row) if row else None}


@router.put("/business/fiscal")
def upsert_fiscal(
    payload: FiscalDataRequest,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _require_comercio_id(current)
    rfc = payload.rfc.strip().upper() if payload.rfc else None
    if rfc and not re.match(r"^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$", rfc):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="El RFC no tiene un formato válido (12 o 13 caracteres).",
        )
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO datos_fiscales (
                    comercio_id, tipo_persona, nombre_legal, rfc, codigo_postal, regimen_fiscal
                ) VALUES (%s, %s, %s, %s, %s, %s)
                ON CONFLICT (comercio_id) DO UPDATE SET
                    tipo_persona = EXCLUDED.tipo_persona,
                    nombre_legal = EXCLUDED.nombre_legal,
                    rfc = EXCLUDED.rfc,
                    codigo_postal = EXCLUDED.codigo_postal,
                    regimen_fiscal = EXCLUDED.regimen_fiscal,
                    actualizado_en = NOW()
                RETURNING *
                """,
                (
                    comercio_id,
                    payload.tipo_persona,
                    payload.nombre_legal.strip(),
                    rfc,
                    payload.codigo_postal.strip() if payload.codigo_postal else None,
                    payload.regimen_fiscal.strip() if payload.regimen_fiscal else None,
                ),
            )
            row = dict(cur.fetchone())
        conn.commit()
    return {"fiscal": row}


@router.get("/business/schedule")
def get_schedule(current: dict[str, Any] = Depends(get_current_user), db=Depends(get_db)) -> dict[str, Any]:
    comercio_id = _require_comercio_id(current)
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, dia_semana, hora_apertura::TEXT AS hora_apertura,
                       hora_cierre::TEXT AS hora_cierre, cerrado
                FROM horarios_comercio
                WHERE comercio_id = %s
                ORDER BY dia_semana ASC
                """,
                (comercio_id,),
            )
            rows = [dict(r) for r in cur.fetchall()]
    return {"horarios": rows}


@router.put("/business/schedule")
def update_schedule(
    payload: UpdateScheduleRequest,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _require_comercio_id(current)
    for item in payload.horarios:
        if not item.cerrado and (item.hora_apertura is None or item.hora_cierre is None):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"El día {item.dia_semana} está abierto pero falta hora_apertura o hora_cierre.",
            )
    with db.connection() as conn:
        with conn.cursor() as cur:
            for item in payload.horarios:
                cur.execute(
                    """
                    INSERT INTO horarios_comercio (comercio_id, dia_semana, hora_apertura, hora_cierre, cerrado)
                    VALUES (%s, %s, %s, %s, %s)
                    ON CONFLICT (comercio_id, dia_semana) DO UPDATE SET
                        hora_apertura = EXCLUDED.hora_apertura,
                        hora_cierre = EXCLUDED.hora_cierre,
                        cerrado = EXCLUDED.cerrado
                    """,
                    (
                        comercio_id,
                        item.dia_semana,
                        None if item.cerrado else item.hora_apertura,
                        None if item.cerrado else item.hora_cierre,
                        item.cerrado,
                    ),
                )
        conn.commit()
    return get_schedule(current=current, db=db)


@router.get("/business/payment-setup")
async def get_payment_setup(
    request: Request,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _require_comercio_id(current)
    settings = request.app.state.settings
    payment_service = request.app.state.payment_service

    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, proveedor_cuenta_id, estado
                FROM cuentas_bancarias
                WHERE comercio_id = %s AND es_principal = TRUE
                LIMIT 1
                """,
                (comercio_id,),
            )
            current_primary = cur.fetchone()

    # Sincronizar estado REAL con Pey (`GET /bank-account/:id`) si existe un ID real de Pey
    pey_live_bank: dict[str, Any] | None = None
    pey_sync_error: str | None = None
    if (
        current_primary
        and current_primary.get("proveedor_cuenta_id")
        and current_primary["proveedor_cuenta_id"] != "demo_pey_platform"
        and settings.has_pey_api_key
    ):
        pid = str(current_primary["proveedor_cuenta_id"])
        try:
            pey_live_bank = await payment_service.pey_client.get_bank_account(pid)
            live_status = str(pey_live_bank.get("codiStatus") or "PENDING").upper()
            cuenta_estado, int_estado = _map_pey_codi_status(live_status)
            with db.connection() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        UPDATE cuentas_bancarias
                        SET estado = %s, actualizado_en = NOW()
                        WHERE id = %s AND estado <> %s
                        """,
                        (cuenta_estado, current_primary["id"], cuenta_estado),
                    )
                    cur.execute(
                        """
                        UPDATE integraciones_pago
                        SET estado = %s,
                            fecha_activacion = CASE WHEN %s = 'activo' THEN COALESCE(fecha_activacion, NOW()) ELSE fecha_activacion END,
                            actualizado_en = NOW()
                        WHERE comercio_id = %s AND cuenta_bancaria_id = %s AND estado <> %s
                        """,
                        (int_estado, int_estado, comercio_id, current_primary["id"], int_estado),
                    )
                conn.commit()
        except (PeyAPIError, PeyConfigError) as exc:
            pey_sync_error = str(exc)

    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id, codigo, nombre, activo FROM proveedores_pago ORDER BY id")
            providers = [dict(r) for r in cur.fetchall()]

            cur.execute(
                "SELECT id, codigo, nombre, requiere_confirmacion_externa, activo FROM metodos_pago ORDER BY id"
            )
            methods = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT id, banco, titular, cuenta_enmascarada, proveedor_cuenta_id,
                       estado, es_principal, creado_en, actualizado_en
                FROM cuentas_bancarias
                WHERE comercio_id = %s
                ORDER BY es_principal DESC, id DESC
                """,
                (comercio_id,),
            )
            bank_accounts = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT ip.*, pp.codigo AS proveedor_codigo, pp.nombre AS proveedor_nombre
                FROM integraciones_pago ip
                JOIN proveedores_pago pp ON pp.id = ip.proveedor_id
                WHERE ip.comercio_id = %s
                """,
                (comercio_id,),
            )
            integrations = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT ap.*, pp.codigo AS proveedor_codigo
                FROM autorizaciones_pago ap
                JOIN proveedores_pago pp ON pp.id = ap.proveedor_id
                WHERE ap.comercio_id = %s
                ORDER BY ap.id DESC
                """,
                (comercio_id,),
            )
            authorizations = [dict(r) for r in cur.fetchall()]

    pey_ready = bool(settings.has_pey_api_key and settings.has_webhook_secret)
    primary_bank = next((b for b in bank_accounts if b.get("es_principal")), None) or (
        bank_accounts[0] if bank_accounts else None
    )
    has_real_pey_bank_id = bool(primary_bank and primary_bank.get("proveedor_cuenta_id"))
    bank_is_active = bool(primary_bank and primary_bank.get("estado") == "activa" and has_real_pey_bank_id)
    active_pey = next(
        (i for i in integrations if i.get("proveedor_codigo") == "PEY" and i.get("estado") == "activo"),
        None,
    )
    merchant_codi_ready = bool(pey_ready and bank_is_active and active_pey)
    return {
        "pey_platform_ready": pey_ready,
        "pey_base_url": settings.pey_base_url,
        "pey_webhook_configured": settings.has_webhook_secret,
        "codi_enabled": merchant_codi_ready,
        "merchant_pey_linked": bool(active_pey),
        "has_bank_account": bool(primary_bank),
        "has_verified_pey_bank": has_real_pey_bank_id,
        "primary_bank_account": primary_bank,
        "pey_live_bank": pey_live_bank,
        "pey_sync_error": pey_sync_error,
        "proveedores": providers,
        "metodos_pago": methods,
        "cuentas_bancarias": bank_accounts,
        "integraciones": integrations,
        "autorizaciones": authorizations,
    }


@router.put("/business/payment-setup/bank-account")
async def save_bank_account(
    payload: BankAccountRequest,
    request: Request,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _require_comercio_id(current)
    try:
        clabe = validate_mexican_clabe(payload.clabe)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc

    # Tomar tipo_persona y RFC de payload o de datos_fiscales del comercio
    tipo_persona = payload.tipo_persona
    tax_id = payload.rfc.strip().upper() if payload.rfc and payload.rfc.strip() else None
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT tipo_persona, rfc FROM datos_fiscales WHERE comercio_id = %s LIMIT 1",
                (comercio_id,),
            )
            fiscal = cur.fetchone()
            if fiscal:
                if not tipo_persona:
                    tipo_persona = fiscal.get("tipo_persona")
                if not tax_id and fiscal.get("rfc"):
                    tax_id = str(fiscal["rfc"]).strip().upper()

    entity = "BUSINESS" if tipo_persona == "moral" else "PERSON"
    payment_service = request.app.state.payment_service

    # Registrar y validar la CLABE REALMENTE ante Pey (`POST https://api.pey.mx/bank-account`)
    try:
        pey_bank = await payment_service.pey_client.register_bank_account(
            alias=payload.banco.strip(),
            name=payload.titular.strip(),
            clabe=clabe,
            entity=entity,
            tax_id=tax_id,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    except PeyConfigError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    except PeyAPIError as exc:
        upstream_code = exc.status_code if exc.status_code in (400, 401, 403, 404, 422, 429) else 502
        raise HTTPException(
            status_code=upstream_code,
            detail=str(exc),
        ) from exc

    # Consultar inmediatamente `GET /bank-account/:id` para ver si Pey la activó al instante (ej. cuenta oficial de pruebas)
    live_codi_status = pey_bank.codi_status
    live_error_message: str | None = None
    try:
        live_detail = await payment_service.pey_client.get_bank_account(pey_bank.bank_account_id)
        if isinstance(live_detail, dict) and live_detail.get("codiStatus"):
            live_codi_status = str(live_detail["codiStatus"]).upper()
            live_error_message = live_detail.get("errorMessage")
    except (PeyAPIError, PeyConfigError):
        pass

    cuenta_estado, int_estado = _map_pey_codi_status(live_codi_status)
    masked = f"**** **** **** **{clabe[-4:]}"

    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE cuentas_bancarias SET es_principal = FALSE WHERE comercio_id = %s AND es_principal = TRUE",
                (comercio_id,),
            )
            cur.execute(
                """
                INSERT INTO cuentas_bancarias (
                    comercio_id, banco, titular, cuenta_enmascarada,
                    proveedor_cuenta_id, estado, es_principal
                ) VALUES (%s, %s, %s, %s, %s, %s, TRUE)
                RETURNING id, banco, titular, cuenta_enmascarada, proveedor_cuenta_id,
                          estado, es_principal, creado_en, actualizado_en
                """,
                (
                    comercio_id,
                    payload.banco.strip(),
                    payload.titular.strip(),
                    masked,
                    pey_bank.bank_account_id,
                    cuenta_estado,
                ),
            )
            account = dict(cur.fetchone())

            # Si ya había integración PEY, actualizar su vínculo y estado real
            cur.execute(
                """
                UPDATE integraciones_pago ip
                SET cuenta_bancaria_id = %s,
                    estado = %s,
                    fecha_activacion = CASE WHEN %s = 'activo' THEN COALESCE(ip.fecha_activacion, NOW()) ELSE NULL END,
                    actualizado_en = NOW()
                FROM proveedores_pago pp
                WHERE ip.proveedor_id = pp.id AND pp.codigo = 'PEY' AND ip.comercio_id = %s
                """,
                (account["id"], int_estado, int_estado, comercio_id),
            )
        conn.commit()
    return {
        "cuenta_bancaria": account,
        "pey_bank_account": {
            "id": pey_bank.bank_account_id,
            "codiStatus": live_codi_status,
            "errorMessage": live_error_message,
        },
    }


@router.post("/business/payment-setup/authorize")
async def authorize_pey(
    payload: AuthorizePeyRequest,
    request: Request,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _require_comercio_id(current)
    settings = request.app.state.settings
    payment_service = request.app.state.payment_service
    pey_ready = bool(settings.has_pey_api_key and settings.has_webhook_secret)

    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, proveedor_cuenta_id, estado
                FROM cuentas_bancarias
                WHERE comercio_id = %s AND es_principal = TRUE
                LIMIT 1
                """,
                (comercio_id,),
            )
            bank_row = cur.fetchone()

    if payload.aceptado and (not bank_row or not bank_row.get("proveedor_cuenta_id")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Primero registra y valida tu cuenta bancaria (CLABE de 18 dígitos) ante Pey "
                "para obtener un identificador real de cuenta antes de autorizar."
            ),
        )

    bank_id = int(bank_row["id"]) if bank_row else None
    bank_estado = str(bank_row["estado"]) if bank_row else "pendiente"
    pey_codi_status: str | None = None

    # Reconsultar estado real en Pey antes de definir el estado de integración
    if (
        bank_row
        and bank_row.get("proveedor_cuenta_id")
        and bank_row["proveedor_cuenta_id"] != "demo_pey_platform"
        and settings.has_pey_api_key
    ):
        try:
            live = await payment_service.pey_client.get_bank_account(str(bank_row["proveedor_cuenta_id"]))
            if isinstance(live, dict) and live.get("codiStatus"):
                pey_codi_status = str(live["codiStatus"]).upper()
                bank_estado, _ = _map_pey_codi_status(pey_codi_status)
        except (PeyAPIError, PeyConfigError):
            pass

    if not payload.aceptado or not pey_ready or bank_id is None:
        estado_integracion = "pendiente"
    elif bank_estado == "activa":
        estado_integracion = "activo"
    elif bank_estado == "rechazada":
        estado_integracion = "rechazado"
    else:
        estado_integracion = "validando"

    with db.connection() as conn:
        with conn.cursor() as cur:
            if bank_id is not None and pey_codi_status is not None:
                cur.execute(
                    "UPDATE cuentas_bancarias SET estado = %s, actualizado_en = NOW() WHERE id = %s",
                    (bank_estado, bank_id),
                )

            cur.execute("SELECT id FROM proveedores_pago WHERE codigo = 'PEY' LIMIT 1")
            prov = cur.fetchone()
            if not prov:
                raise HTTPException(status_code=500, detail="Proveedor PEY no registrado en catálogo.")
            provider_id = int(prov["id"])

            cur.execute(
                """
                INSERT INTO autorizaciones_pago (
                    comercio_id, proveedor_id, version_terminos, aceptado, aceptado_en, evidencia
                ) VALUES (%s, %s, %s, %s, CASE WHEN %s THEN NOW() ELSE NULL END, %s)
                ON CONFLICT (comercio_id, proveedor_id, version_terminos) DO UPDATE SET
                    aceptado = EXCLUDED.aceptado,
                    aceptado_en = EXCLUDED.aceptado_en,
                    evidencia = EXCLUDED.evidencia
                RETURNING *
                """,
                (
                    comercio_id,
                    provider_id,
                    payload.version_terminos,
                    payload.aceptado,
                    payload.aceptado,
                    payload.evidencia or "Autorizado desde la web app Ambulante",
                ),
            )
            auth_row = dict(cur.fetchone())

            cur.execute(
                """
                INSERT INTO integraciones_pago (
                    comercio_id, proveedor_id, cuenta_bancaria_id, modalidad_integracion,
                    identificador_comercio, referencia_credencial, webhook_configurado,
                    estado, fecha_autorizacion, fecha_activacion
                ) VALUES (
                    %s, %s, %s, 'plataforma', %s, 'env:PEY_API_KEY', %s, %s,
                    NOW(), CASE WHEN %s = 'activo' THEN NOW() ELSE NULL END
                )
                ON CONFLICT (comercio_id, proveedor_id) DO UPDATE SET
                    cuenta_bancaria_id = COALESCE(EXCLUDED.cuenta_bancaria_id, integraciones_pago.cuenta_bancaria_id),
                    identificador_comercio = COALESCE(EXCLUDED.identificador_comercio, integraciones_pago.identificador_comercio),
                    webhook_configurado = EXCLUDED.webhook_configurado,
                    estado = EXCLUDED.estado,
                    fecha_autorizacion = NOW(),
                    fecha_activacion = CASE
                        WHEN EXCLUDED.estado = 'activo' THEN COALESCE(integraciones_pago.fecha_activacion, NOW())
                        ELSE NULL
                    END,
                    actualizado_en = NOW()
                RETURNING *
                """,
                (
                    comercio_id,
                    provider_id,
                    bank_id,
                    payload.identificador_comercio or (str(bank_row["proveedor_cuenta_id"]) if bank_row else None),
                    settings.has_webhook_secret,
                    estado_integracion,
                    estado_integracion,
                ),
            )
            integration = dict(cur.fetchone())
        conn.commit()
    return {
        "autorizacion": auth_row,
        "integracion": integration,
        "pey_codi_status": pey_codi_status,
    }


@router.get("/notifications")
def list_notifications(
    unread_only: bool = False,
    limit: int = 50,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> list[dict[str, Any]]:
    comercio_id = _require_comercio_id(current)
    with db.connection() as conn:
        with conn.cursor() as cur:
            if unread_only:
                cur.execute(
                    """
                    SELECT * FROM notificaciones
                    WHERE comercio_id = %s AND leida_en IS NULL
                    ORDER BY creada_en DESC
                    LIMIT %s
                    """,
                    (comercio_id, min(limit, 100)),
                )
            else:
                cur.execute(
                    """
                    SELECT * FROM notificaciones
                    WHERE comercio_id = %s
                    ORDER BY creada_en DESC
                    LIMIT %s
                    """,
                    (comercio_id, min(limit, 100)),
                )
            return [dict(r) for r in cur.fetchall()]


@router.patch("/notifications/{notification_id}/read")
def mark_notification_read(
    notification_id: int,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _require_comercio_id(current)
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE notificaciones
                SET leida_en = COALESCE(leida_en, NOW())
                WHERE id = %s AND comercio_id = %s
                RETURNING *
                """,
                (notification_id, comercio_id),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Notificación no encontrada.")
        conn.commit()
    return dict(row)


@router.post("/notifications/read-all")
def mark_all_notifications_read(
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _require_comercio_id(current)
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE notificaciones SET leida_en = NOW() WHERE comercio_id = %s AND leida_en IS NULL",
                (comercio_id,),
            )
            updated = cur.rowcount
        conn.commit()
    return {"ok": True, "marked_read": updated}
