"""Capa de conexión PostgreSQL (psycopg3 + pool) y bootstrap del esquema ambulante."""

from __future__ import annotations

from contextlib import contextmanager
from pathlib import Path
import time
from typing import Iterator

import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from app.security import hash_password

DEMO_USER_EMAIL = "maria.demo@ambulante.test"
DEMO_USER_PASSWORD = "Ambulante2026!"
_PLACEHOLDER_HASH = "REEMPLAZAR_POR_HASH_BCRYPT_O_ARGON2_GENERADO_POR_BACKEND"


def _find_schema_sql() -> Path | None:
    here = Path(__file__).resolve()
    candidates = [
        here.parent / "sql" / "ambulante_postgresql.sql",
        here.parent.parent.parent / "BD" / "ambulante_postgresql.sql",
        here.parent.parent / "BD" / "ambulante_postgresql.sql",
    ]
    for path in candidates:
        if path.is_file():
            return path
    return None


class Database:
    """Administrador de pool de conexiones PostgreSQL con search_path=ambulante,public."""

    def __init__(self, database_url: str, *, min_size: int = 1, max_size: int = 8) -> None:
        self.database_url = database_url
        self._pool = ConnectionPool(
            conninfo=database_url,
            min_size=min_size,
            max_size=max_size,
            kwargs={
                "row_factory": dict_row,
                "options": "-c search_path=ambulante,public",
            },
            open=True,
        )

    def close(self) -> None:
        self._pool.close()

    @contextmanager
    def connection(self) -> Iterator[psycopg.Connection]:
        with self._pool.connection() as conn:
            yield conn

    def ping(self) -> bool:
        try:
            with self.connection() as conn:
                with conn.cursor() as cur:
                    cur.execute("SELECT 1 AS ok")
                    row = cur.fetchone()
                    return bool(row and row["ok"] == 1)
        except Exception:
            return False

    def ensure_initialized(self) -> None:
        """Aplica el esquema SQL si la BD está vacía y reemplaza el hash marcador del usuario demo."""
        last_exc: Exception | None = None
        for attempt in range(8):
            try:
                self._run_init_once()
                return
            except Exception as exc:
                last_exc = exc
                if attempt < 7:
                    time.sleep(1.5)
        if last_exc is not None:
            raise last_exc

    def _run_init_once(self) -> None:
        schema_path = _find_schema_sql()
        with self.connection() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT to_regclass('ambulante.usuarios') AS tbl")
                exists = cur.fetchone()["tbl"]

            if not exists and schema_path is not None:
                sql_text = schema_path.read_text(encoding="utf-8")
                with psycopg.connect(self.database_url, autocommit=True) as raw_conn:
                    with raw_conn.cursor() as cur:
                        cur.execute(sql_text)
                        while cur.nextset():
                            pass

        # Si el esquema ya existía pero faltaba el seed demo (ej. por rollback previo), sembrarlo limpio
        with self.connection() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT id FROM usuarios WHERE correo = %s", (DEMO_USER_EMAIL,))
                demo_exists = cur.fetchone()

        if not demo_exists and schema_path is not None:
            sql_text = schema_path.read_text(encoding="utf-8")
            marker = "-- 8. DATOS FICTICIOS DE PRUEBA"
            idx = sql_text.find(marker)
            if idx != -1:
                seed_sql = sql_text[idx:]
                with psycopg.connect(self.database_url, autocommit=True) as raw_conn:
                    with raw_conn.cursor() as cur:
                        cur.execute(seed_sql)
                        while cur.nextset():
                            pass

        with self.connection() as conn:
            if not conn.execute("SELECT to_regclass('ambulante.giros_negocio') AS tbl").fetchone()["tbl"]:
                migration = Path(__file__).parent / "sql" / "001_giros.sql"
                conn.execute(migration.read_text(encoding="utf-8"))

        # Reemplazar el hash marcador del usuario demo para permitir inicio de sesión en pruebas/jurado
        with self.connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE usuarios
                    SET password_hash = %s,
                        correo_verificado_en = COALESCE(correo_verificado_en, NOW()),
                        actualizado_en = NOW()
                    WHERE correo = %s AND password_hash = %s
                    """,
                    (hash_password(DEMO_USER_PASSWORD), DEMO_USER_EMAIL, _PLACEHOLDER_HASH),
                )

                # Asegurar que SOLO la cuenta demo tenga vinculación Pey + cuenta bancaria demo lista
                # para que los jueces puedan probar CoDi sin bloquearse, mientras que cuentas nuevas
                # reales sí deben registrar su propia CLABE y autorizar Pey antes de emitir QRs CoDi.
                cur.execute(
                    """
                    SELECT c.id AS comercio_id
                    FROM comercios c
                    JOIN usuarios u ON u.id = c.propietario_id
                    WHERE u.correo = %s
                    LIMIT 1
                    """,
                    (DEMO_USER_EMAIL,),
                )
                demo_biz = cur.fetchone()
                if demo_biz:
                    demo_cid = int(demo_biz["comercio_id"])
                    cur.execute(
                        "SELECT id FROM cuentas_bancarias WHERE comercio_id = %s AND es_principal = TRUE LIMIT 1",
                        (demo_cid,),
                    )
                    demo_bank = cur.fetchone()
                    if not demo_bank:
                        cur.execute(
                            """
                            INSERT INTO cuentas_bancarias (
                                comercio_id, banco, titular, cuenta_enmascarada,
                                proveedor_cuenta_id, estado, es_principal
                            ) VALUES (
                                %s, 'Cuenta Plataforma Pey (Demo)', 'María López Hernández (Demo)',
                                '**** **** **** **0000', 'demo_pey_platform', 'activa', TRUE
                            )
                            RETURNING id
                            """,
                            (demo_cid,),
                        )
                        demo_bank_id = int(cur.fetchone()["id"])
                    else:
                        demo_bank_id = int(demo_bank["id"])

                    cur.execute("SELECT id FROM proveedores_pago WHERE codigo = 'PEY' LIMIT 1")
                    pey_prov = cur.fetchone()
                    if pey_prov:
                        cur.execute(
                            """
                            INSERT INTO integraciones_pago (
                                comercio_id, proveedor_id, cuenta_bancaria_id, modalidad_integracion,
                                identificador_comercio, referencia_credencial, webhook_configurado,
                                estado, fecha_autorizacion, fecha_activacion
                            ) VALUES (
                                %s, %s, %s, 'plataforma', 'pey_demo_antojitos', 'env:PEY_API_KEY',
                                TRUE, 'activo', NOW(), NOW()
                            )
                            ON CONFLICT (comercio_id, proveedor_id) DO NOTHING
                            """,
                            (demo_cid, int(pey_prov["id"]), demo_bank_id),
                        )
            conn.commit()
