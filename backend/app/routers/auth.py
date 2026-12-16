"""Endpoints de autenticación, registro, sesiones y recuperación de contraseña (Vistas 01-04, 31)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any
from unicodedata import category

from fastapi import APIRouter, Depends, HTTPException, Request, status
from psycopg.errors import UniqueViolation
from pydantic import BaseModel, Field, field_validator

from app.security import (
    generate_token,
    get_current_user,
    get_db,
    hash_password,
    hash_token,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["Autenticación"])


class RegisterRequest(BaseModel):
    nombre: str = Field(min_length=1, max_length=100)
    apellido_paterno: str = Field(min_length=1, max_length=100)
    apellido_materno: str | None = Field(default=None, max_length=100)
    correo: str = Field(min_length=5, max_length=254)
    telefono: str | None = Field(default=None, max_length=20)
    password: str = Field(min_length=8, max_length=128)
    nombre_comercial: str = Field(min_length=1, max_length=160)
    id_giro: int | None = Field(default=None, strict=True)
    otro_giro: str | None = None
    descripcion: str | None = Field(default=None, max_length=500)

    @field_validator("password")
    @classmethod
    def validate_password(cls, value: str) -> str:
        categories = {category(char) for char in value}
        if not {"Lu", "Ll", "Nd"} <= categories or not any(
            code.startswith(("P", "S")) for code in categories
        ):
            raise ValueError("Incluye una mayúscula, una minúscula, un número y un símbolo.")
        return value


class LoginRequest(BaseModel):
    correo: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)
    dispositivo: str | None = Field(default=None, max_length=200)


class ForgotPasswordRequest(BaseModel):
    correo: str = Field(min_length=5, max_length=254)


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=4, max_length=200)
    new_password: str = Field(min_length=6, max_length=128)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=6, max_length=128)
    revoke_other_sessions: bool = False


def _create_session(cur: Any, user_id: int, request: Request, dispositivo: str | None = None) -> tuple[str, datetime]:
    raw_token = generate_token(32)
    digest = hash_token(raw_token)
    expires_at = datetime.now(timezone.utc) + timedelta(days=7)
    client_ip = request.client.host if request.client else None
    user_agent = request.headers.get("user-agent")
    cur.execute(
        """
        INSERT INTO sesiones_usuario (usuario_id, token_hash, dispositivo, direccion_ip, user_agent, expira_en)
        VALUES (%s, %s, %s, %s, %s, %s)
        """,
        (user_id, digest, dispositivo or "Navegador web", client_ip, user_agent, expires_at),
    )
    return raw_token, expires_at


def _load_account_bundle(cur: Any, user_id: int) -> dict[str, Any]:
    cur.execute(
        """
        SELECT id, nombre, apellido_paterno, apellido_materno, correo, telefono,
               estado, correo_verificado_en, creado_en
        FROM usuarios
        WHERE id = %s
        """,
        (user_id,),
    )
    user = dict(cur.fetchone())

    cur.execute(
        """
        SELECT id, propietario_id, nombre_comercial, descripcion, giro, id_giro, otro_giro,
               telefono, correo_contacto, logotipo_url, estado, creado_en
        FROM comercios
        WHERE propietario_id = %s
        """,
        (user_id,),
    )
    biz_row = cur.fetchone()
    business = dict(biz_row) if biz_row else None

    active_shift = None
    unread_notifications = 0
    if business:
        cur.execute(
            """
            SELECT id, abierta_en, estado, efectivo_inicial, notas
            FROM jornadas_comercio
            WHERE comercio_id = %s AND estado = 'abierta'
            LIMIT 1
            """,
            (business["id"],),
        )
        shift_row = cur.fetchone()
        active_shift = dict(shift_row) if shift_row else None

        cur.execute(
            "SELECT COUNT(*) AS cnt FROM notificaciones WHERE comercio_id = %s AND leida_en IS NULL",
            (business["id"],),
        )
        unread_notifications = int(cur.fetchone()["cnt"])

    return {
        "user": user,
        "business": business,
        "active_shift": active_shift,
        "unread_notifications": unread_notifications,
    }


def resolve_giro(cur, payload: RegisterRequest) -> tuple[str, str | None]:
    error = "Selecciona el giro de tu negocio"
    if not payload.id_giro or not 0 < payload.id_giro <= 2147483647:
        raise HTTPException(422, error)
    cur.execute(
        """SELECT g.nombre, g.es_otro FROM giros_negocio g
           JOIN categorias_giro c USING (id_categoria)
           WHERE g.id_giro = %s AND g.activo AND c.activo FOR SHARE""",
        (payload.id_giro,),
    )
    giro = cur.fetchone()
    if not giro:
        raise HTTPException(422, error)
    if not giro["es_otro"]:
        return giro["nombre"], None
    custom = (payload.otro_giro or "").strip()
    if not custom:
        raise HTTPException(422, "Especifica el giro de tu negocio")
    if len(custom) > 100:
        raise HTTPException(422, "El giro del negocio no puede superar los 100 caracteres")
    return custom, custom


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, request: Request, db=Depends(get_db)) -> dict[str, Any]:
    email = payload.correo.strip().lower()

    with db.connection() as conn:
        try:
            with conn.cursor() as cur:
                giro, otro_giro = resolve_giro(cur, payload)
                pw_hash = hash_password(payload.password)
                cur.execute(
                    """
                    INSERT INTO usuarios (
                        nombre, apellido_paterno, apellido_materno, correo, telefono,
                        password_hash, estado, correo_verificado_en
                    ) VALUES (%s, %s, %s, %s, %s, %s, 'activo', NOW())
                    RETURNING id
                    """,
                    (
                        payload.nombre.strip(),
                        payload.apellido_paterno.strip(),
                        payload.apellido_materno.strip() if payload.apellido_materno else None,
                        email,
                        payload.telefono.strip() if payload.telefono else None,
                        pw_hash,
                    ),
                )
                user_id = int(cur.fetchone()["id"])

                cur.execute(
                    """
                    INSERT INTO comercios (
                        propietario_id, nombre_comercial, descripcion, giro,
                        id_giro, otro_giro, telefono, correo_contacto, estado
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 'activo')
                    RETURNING id
                    """,
                    (
                        user_id,
                        payload.nombre_comercial.strip(),
                        payload.descripcion.strip() if payload.descripcion else None,
                        giro,
                        payload.id_giro,
                        otro_giro,
                        payload.telefono.strip() if payload.telefono else None,
                        email,
                    ),
                )
                comercio_id = int(cur.fetchone()["id"])

                # Horario inicial sugerido Lunes-Sábado 09:00-18:00
                cur.execute(
                    """
                    INSERT INTO horarios_comercio (comercio_id, dia_semana, hora_apertura, hora_cierre, cerrado)
                    SELECT %s, d, '09:00'::TIME, '18:00'::TIME, FALSE
                    FROM generate_series(1, 6) AS d
                    """,
                    (comercio_id,),
                )
                # Categoría inicial
                cur.execute(
                    """
                    INSERT INTO categorias (comercio_id, nombre, descripcion)
                    VALUES (%s, 'General', 'Productos principales del negocio')
                    """,
                    (comercio_id,),
                )
                # Notificación de bienvenida persistida en el buzón del comercio
                cur.execute(
                    """
                    INSERT INTO notificaciones (comercio_id, usuario_id, tipo, titulo, mensaje)
                    VALUES (%s, %s, 'sistema', %s, %s)
                    """,
                    (
                        comercio_id,
                        user_id,
                        "¡Cuenta y puesto creados con éxito!",
                        (
                            f"Bienvenido a Ambulante. Tu puesto «{payload.nombre_comercial.strip()}» ya está activo. "
                            "Puedes cobrar en efectivo desde ahora o vincular tu cuenta bancaria (CLABE) y Pey "
                            "en «Cobros y pagos» para activar códigos QR CoDi al 0% de comisión."
                        ),
                    ),
                )

                token, expires_at = _create_session(cur, user_id, request)
                bundle = _load_account_bundle(cur, user_id)
            conn.commit()
        except UniqueViolation as exc:
            conn.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Ya existe una cuenta registrada con ese correo electrónico.",
            ) from exc

    return {
        "token": token,
        "expires_at": expires_at,
        "confirmation": {
            "account_active": True,
            "email_sent": False,
            "message": (
                "Tu cuenta y puesto fueron creados y activados correctamente. "
                "Para generar QR CoDi vincula primero tu CLABE y autoriza Pey."
            ),
        },
        **bundle,
    }


@router.post("/login")
def login(payload: LoginRequest, request: Request, db=Depends(get_db)) -> dict[str, Any]:
    email = payload.correo.strip().lower()
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, password_hash, estado FROM usuarios WHERE LOWER(correo) = %s",
                (email,),
            )
            user_row = cur.fetchone()
            if not user_row or not verify_password(payload.password, user_row["password_hash"]):
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Correo o contraseña incorrectos.",
                )
            if user_row["estado"] != "activo":
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"La cuenta se encuentra en estado '{user_row['estado']}'.",
                )

            token, expires_at = _create_session(cur, int(user_row["id"]), request, payload.dispositivo)
            bundle = _load_account_bundle(cur, int(user_row["id"]))
        conn.commit()

    return {"token": token, "expires_at": expires_at, **bundle}


@router.post("/logout")
def logout(current: dict[str, Any] = Depends(get_current_user), db=Depends(get_db)) -> dict[str, Any]:
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE sesiones_usuario SET revocada_en = NOW() WHERE id = %s",
                (current["session_id"],),
            )
        conn.commit()
    return {"ok": True, "message": "Sesión cerrada correctamente."}


@router.get("/me")
def me(current: dict[str, Any] = Depends(get_current_user), db=Depends(get_db)) -> dict[str, Any]:
    with db.connection() as conn:
        with conn.cursor() as cur:
            return _load_account_bundle(cur, int(current["user_id"]))


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, db=Depends(get_db)) -> dict[str, Any]:
    email = payload.correo.strip().lower()
    recovery_code: str | None = None

    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM usuarios WHERE LOWER(correo) = %s", (email,))
            row = cur.fetchone()
            if row:
                recovery_code = generate_token(12)
                expires_at = datetime.now(timezone.utc) + timedelta(minutes=30)
                cur.execute(
                    """
                    INSERT INTO tokens_recuperacion (usuario_id, token_hash, expira_en)
                    VALUES (%s, %s, %s)
                    """,
                    (int(row["id"]), hash_token(recovery_code), expires_at),
                )
        conn.commit()

    response: dict[str, Any] = {
        "ok": True,
        "message": "Si el correo está registrado, se generó un código de recuperación válido por 30 minutos.",
    }
    # En entorno sin servidor SMTP (hackatón) devolvemos el código para poder completar el flujo en UI
    if recovery_code is not None:
        response["demo_recovery_token"] = recovery_code
    return response


@router.post("/reset-password")
def reset_password(payload: ResetPasswordRequest, db=Depends(get_db)) -> dict[str, Any]:
    token_digest = hash_token(payload.token.strip())
    new_hash = hash_password(payload.new_password)

    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, usuario_id
                FROM tokens_recuperacion
                WHERE token_hash = %s
                  AND utilizado_en IS NULL
                  AND expira_en > NOW()
                FOR UPDATE
                """,
                (token_digest,),
            )
            tok = cur.fetchone()
            if not tok:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="El código de recuperación es inválido o ya expiró.",
                )

            cur.execute(
                "UPDATE usuarios SET password_hash = %s, actualizado_en = NOW() WHERE id = %s",
                (new_hash, tok["usuario_id"]),
            )
            cur.execute(
                "UPDATE tokens_recuperacion SET utilizado_en = NOW() WHERE id = %s",
                (tok["id"],),
            )
            cur.execute(
                "UPDATE sesiones_usuario SET revocada_en = NOW() WHERE usuario_id = %s AND revocada_en IS NULL",
                (tok["usuario_id"],),
            )
        conn.commit()

    return {"ok": True, "message": "Contraseña actualizada. Ya puedes iniciar sesión."}


@router.put("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT password_hash FROM usuarios WHERE id = %s", (current["user_id"],))
            row = cur.fetchone()
            if not row or not verify_password(payload.current_password, row["password_hash"]):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="La contraseña actual no coincide.",
                )
            cur.execute(
                "UPDATE usuarios SET password_hash = %s, actualizado_en = NOW() WHERE id = %s",
                (hash_password(payload.new_password), current["user_id"]),
            )
            if payload.revoke_other_sessions:
                cur.execute(
                    """
                    UPDATE sesiones_usuario
                    SET revocada_en = NOW()
                    WHERE usuario_id = %s AND id <> %s AND revocada_en IS NULL
                    """,
                    (current["user_id"], current["session_id"]),
                )
        conn.commit()

    return {"ok": True, "message": "Contraseña cambiada correctamente."}


@router.get("/sessions")
def list_sessions(current: dict[str, Any] = Depends(get_current_user), db=Depends(get_db)) -> list[dict[str, Any]]:
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, dispositivo, direccion_ip::TEXT AS direccion_ip,
                       user_agent, expira_en, revocada_en, creada_en,
                       (id = %s) AS es_actual
                FROM sesiones_usuario
                WHERE usuario_id = %s AND revocada_en IS NULL AND expira_en > NOW()
                ORDER BY creada_en DESC
                """,
                (current["session_id"], current["user_id"]),
            )
            return [dict(r) for r in cur.fetchall()]


@router.delete("/sessions/{session_id}")
def revoke_session(
    session_id: int,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE sesiones_usuario
                SET revocada_en = NOW()
                WHERE id = %s AND usuario_id = %s AND revocada_en IS NULL
                RETURNING id
                """,
                (session_id, current["user_id"]),
            )
            if not cur.fetchone():
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Sesión no encontrada.")
        conn.commit()
    return {"ok": True, "revoked_session_id": session_id}
