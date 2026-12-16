"""Endpoints de categorías, catálogo de productos e inventario (Vistas 10-16)."""

from __future__ import annotations

from decimal import Decimal
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from psycopg.errors import UniqueViolation
from pydantic import BaseModel, Field

from app.security import get_current_user, get_db

router = APIRouter(prefix="/api", tags=["Catálogo e Inventario"])


@router.get("/giros")
def list_giros(db=Depends(get_db)) -> list[dict[str, Any]]:
    with db.connection() as conn:
        return conn.execute(
            """SELECT g.id_giro, g.nombre, g.es_otro, c.nombre AS categoria
               FROM giros_negocio g JOIN categorias_giro c USING (id_categoria)
               WHERE g.activo AND c.activo
               ORDER BY g.es_otro, c.nombre, g.nombre"""
        ).fetchall()


class CategoryRequest(BaseModel):
    nombre: str = Field(min_length=1, max_length=100)
    marca: str | None = Field(default=None, max_length=100)
    descripcion: str | None = Field(default=None, max_length=500)


class StatusToggleRequest(BaseModel):
    activo: bool


class ProductCreateRequest(BaseModel):
    nombre: str = Field(min_length=1, max_length=160)
    precio_venta: Decimal = Field(ge=Decimal("0.00"))
    categoria_id: int | None = None
    codigo: str | None = Field(default=None, max_length=60)
    descripcion: str | None = Field(default=None, max_length=1000)
    imagen_url: str | None = Field(default=None, max_length=1000)
    controla_inventario: bool = True
    existencia: Decimal = Field(default=Decimal("0"), ge=Decimal("0"))
    existencia_minima: Decimal = Field(default=Decimal("0"), ge=Decimal("0"))
    unidad_medida: str = Field(default="pieza", min_length=1, max_length=30)


class ProductUpdateRequest(BaseModel):
    nombre: str | None = Field(default=None, min_length=1, max_length=160)
    precio_venta: Decimal | None = Field(default=None, ge=Decimal("0.00"))
    categoria_id: int | None = None
    codigo: str | None = Field(default=None, max_length=60)
    descripcion: str | None = Field(default=None, max_length=1000)
    imagen_url: str | None = Field(default=None, max_length=1000)
    controla_inventario: bool | None = None
    existencia_minima: Decimal | None = Field(default=None, ge=Decimal("0"))
    unidad_medida: str | None = Field(default=None, min_length=1, max_length=30)
    activo: bool | None = None


class InventoryMovementRequest(BaseModel):
    tipo_movimiento: Literal["entrada", "salida", "ajuste"]
    cantidad: Decimal = Field(ge=Decimal("0"))
    motivo: str | None = Field(default=None, max_length=250)


def _cid(current: dict[str, Any]) -> int:
    cid = current.get("comercio_id")
    if not cid:
        raise HTTPException(status_code=404, detail="Comercio no encontrado.")
    return int(cid)


# --- Categorías (Vista 14) ---

@router.get("/categories")
def list_categories(
    include_inactive: bool = True,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> list[dict[str, Any]]:
    comercio_id = _cid(current)
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT c.*,
                       COUNT(p.id) FILTER (WHERE p.eliminado_en IS NULL) AS total_productos
                FROM categorias c
                LEFT JOIN productos p ON p.categoria_id = c.id AND p.comercio_id = c.comercio_id
                WHERE c.comercio_id = %s
                  AND (%s OR c.activa = TRUE)
                GROUP BY c.id
                ORDER BY c.activa DESC, c.nombre ASC
                """,
                (comercio_id, include_inactive),
            )
            return [dict(r) for r in cur.fetchall()]


@router.post("/categories", status_code=status.HTTP_201_CREATED)
def create_category(
    payload: CategoryRequest,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _cid(current)
    with db.connection() as conn:
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO categorias (comercio_id, nombre, marca, descripcion, activa)
                    VALUES (%s, %s, %s, %s, TRUE)
                    RETURNING *
                    """,
                    (
                        comercio_id,
                        payload.nombre.strip(),
                        payload.marca.strip() if payload.marca else None,
                        payload.descripcion.strip() if payload.descripcion else None,
                    ),
                )
                row = dict(cur.fetchone())
            conn.commit()
        except UniqueViolation as exc:
            conn.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Ya existe una categoría con ese nombre en tu comercio.",
            ) from exc
    return row


@router.put("/categories/{category_id}")
def update_category(
    category_id: int,
    payload: CategoryRequest,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _cid(current)
    with db.connection() as conn:
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE categorias
                    SET nombre = %s, marca = %s, descripcion = %s
                    WHERE id = %s AND comercio_id = %s
                    RETURNING *
                    """,
                    (
                        payload.nombre.strip(),
                        payload.marca.strip() if payload.marca else None,
                        payload.descripcion.strip() if payload.descripcion else None,
                        category_id,
                        comercio_id,
                    ),
                )
                row = cur.fetchone()
                if not row:
                    raise HTTPException(status_code=404, detail="Categoría no encontrada.")
            conn.commit()
        except UniqueViolation as exc:
            conn.rollback()
            raise HTTPException(status_code=409, detail="Ya existe otra categoría con ese nombre.") from exc
    return dict(row)


@router.patch("/categories/{category_id}/status")
def toggle_category_status(
    category_id: int,
    payload: StatusToggleRequest,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _cid(current)
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE categorias SET activa = %s
                WHERE id = %s AND comercio_id = %s
                RETURNING *
                """,
                (payload.activo, category_id, comercio_id),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Categoría no encontrada.")
        conn.commit()
    return dict(row)


# --- Productos (Vistas 10, 11, 12, 13) ---

@router.get("/products")
def list_products(
    search: str | None = Query(default=None),
    category_id: int | None = Query(default=None),
    activo: bool | None = Query(default=None),
    low_stock: bool = Query(default=False),
    controla_inventario: bool | None = Query(default=None),
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> list[dict[str, Any]]:
    comercio_id = _cid(current)
    clauses = ["p.comercio_id = %s", "p.eliminado_en IS NULL"]
    params: list[Any] = [comercio_id]

    if search and search.strip():
        like = f"%{search.strip()}%"
        clauses.append("(p.nombre ILIKE %s OR COALESCE(p.codigo, '') ILIKE %s OR COALESCE(p.descripcion, '') ILIKE %s)")
        params.extend([like, like, like])
    if category_id is not None:
        clauses.append("p.categoria_id = %s")
        params.append(category_id)
    if activo is not None:
        clauses.append("p.activo = %s")
        params.append(activo)
    if controla_inventario is not None:
        clauses.append("p.controla_inventario = %s")
        params.append(controla_inventario)
    if low_stock:
        clauses.append("p.controla_inventario = TRUE AND p.existencia <= p.existencia_minima")

    sql = f"""
        SELECT p.*,
               c.nombre AS categoria_nombre,
               (p.controla_inventario = TRUE AND p.existencia <= p.existencia_minima) AS stock_bajo
        FROM productos p
        LEFT JOIN categorias c ON c.id = p.categoria_id AND c.comercio_id = p.comercio_id
        WHERE {' AND '.join(clauses)}
        ORDER BY p.activo DESC, p.nombre ASC
    """
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            return [dict(r) for r in cur.fetchall()]


@router.get("/products/{product_id}")
def get_product(
    product_id: int,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _cid(current)
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT p.*, c.nombre AS categoria_nombre,
                       (p.controla_inventario = TRUE AND p.existencia <= p.existencia_minima) AS stock_bajo
                FROM productos p
                LEFT JOIN categorias c ON c.id = p.categoria_id AND c.comercio_id = p.comercio_id
                WHERE p.id = %s AND p.comercio_id = %s AND p.eliminado_en IS NULL
                """,
                (product_id, comercio_id),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Producto no encontrado.")
            return dict(row)


@router.post("/products", status_code=status.HTTP_201_CREATED)
def create_product(
    payload: ProductCreateRequest,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _cid(current)
    # Respetar CHECK (controla_inventario OR existencia = 0)
    existencia = payload.existencia if payload.controla_inventario else Decimal("0")
    existencia_minima = payload.existencia_minima if payload.controla_inventario else Decimal("0")
    codigo = payload.codigo.strip() if payload.codigo and payload.codigo.strip() else None

    with db.connection() as conn:
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO productos (
                        comercio_id, categoria_id, codigo, nombre, descripcion, imagen_url,
                        precio_venta, controla_inventario, existencia, existencia_minima, unidad_medida
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    RETURNING *
                    """,
                    (
                        comercio_id,
                        payload.categoria_id,
                        codigo,
                        payload.nombre.strip(),
                        payload.descripcion.strip() if payload.descripcion else None,
                        payload.imagen_url.strip() if payload.imagen_url else None,
                        payload.precio_venta,
                        payload.controla_inventario,
                        existencia,
                        existencia_minima,
                        payload.unidad_medida.strip(),
                    ),
                )
                product = dict(cur.fetchone())

                if payload.controla_inventario and existencia > 0:
                    cur.execute(
                        """
                        INSERT INTO movimientos_inventario (
                            comercio_id, producto_id, tipo_movimiento, cantidad,
                            existencia_anterior, existencia_nueva, motivo
                        ) VALUES (%s, %s, 'entrada', %s, 0, %s, 'Existencia inicial al registrar producto')
                        """,
                        (comercio_id, product["id"], existencia, existencia),
                    )
            conn.commit()
        except UniqueViolation as exc:
            conn.rollback()
            raise HTTPException(
                status_code=409,
                detail="Ya existe un producto con ese código/SKU en tu comercio.",
            ) from exc
    return product


@router.put("/products/{product_id}")
def update_product(
    product_id: int,
    payload: ProductUpdateRequest,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _cid(current)
    with db.connection() as conn:
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT * FROM productos WHERE id = %s AND comercio_id = %s AND eliminado_en IS NULL FOR UPDATE",
                    (product_id, comercio_id),
                )
                existing = cur.fetchone()
                if not existing:
                    raise HTTPException(status_code=404, detail="Producto no encontrado.")

                new_controla = (
                    payload.controla_inventario
                    if payload.controla_inventario is not None
                    else existing["controla_inventario"]
                )
                # Si desactiva control de inventario, existencia debe ser 0 por constraint SQL
                new_existencia = existing["existencia"] if new_controla else Decimal("0")
                new_min = (
                    payload.existencia_minima
                    if payload.existencia_minima is not None
                    else (existing["existencia_minima"] if new_controla else Decimal("0"))
                )
                codigo = (
                    (payload.codigo.strip() or None)
                    if payload.codigo is not None
                    else existing["codigo"]
                )

                cur.execute(
                    """
                    UPDATE productos
                    SET nombre = %s,
                        precio_venta = %s,
                        categoria_id = %s,
                        codigo = %s,
                        descripcion = %s,
                        imagen_url = %s,
                        controla_inventario = %s,
                        existencia = %s,
                        existencia_minima = %s,
                        unidad_medida = %s,
                        activo = %s,
                        actualizado_en = NOW()
                    WHERE id = %s AND comercio_id = %s
                    RETURNING *
                    """,
                    (
                        payload.nombre.strip() if payload.nombre is not None else existing["nombre"],
                        payload.precio_venta if payload.precio_venta is not None else existing["precio_venta"],
                        payload.categoria_id if "categoria_id" in payload.model_fields_set else existing["categoria_id"],
                        codigo,
                        payload.descripcion if payload.descripcion is not None else existing["descripcion"],
                        payload.imagen_url if payload.imagen_url is not None else existing["imagen_url"],
                        new_controla,
                        new_existencia,
                        new_min,
                        payload.unidad_medida.strip() if payload.unidad_medida is not None else existing["unidad_medida"],
                        payload.activo if payload.activo is not None else existing["activo"],
                        product_id,
                        comercio_id,
                    ),
                )
                updated = dict(cur.fetchone())
            conn.commit()
        except UniqueViolation as exc:
            conn.rollback()
            raise HTTPException(status_code=409, detail="Ya existe otro producto con ese código/SKU.") from exc
    return updated


@router.patch("/products/{product_id}/status")
def toggle_product_status(
    product_id: int,
    payload: StatusToggleRequest,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _cid(current)
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE productos SET activo = %s, actualizado_en = NOW()
                WHERE id = %s AND comercio_id = %s AND eliminado_en IS NULL
                RETURNING *
                """,
                (payload.activo, product_id, comercio_id),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Producto no encontrado.")
        conn.commit()
    return dict(row)


@router.delete("/products/{product_id}")
def delete_product(
    product_id: int,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _cid(current)
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE productos
                SET activo = FALSE, eliminado_en = NOW(), actualizado_en = NOW()
                WHERE id = %s AND comercio_id = %s AND eliminado_en IS NULL
                RETURNING id
                """,
                (product_id, comercio_id),
            )
            if not cur.fetchone():
                raise HTTPException(status_code=404, detail="Producto no encontrado.")
        conn.commit()
    return {"ok": True, "deleted_product_id": product_id}


# --- Movimientos e Historial de Inventario (Vistas 15, 16) ---

@router.post("/products/{product_id}/movements", status_code=status.HTTP_201_CREATED)
def record_inventory_movement(
    product_id: int,
    payload: InventoryMovementRequest,
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    """Registra entrada, salida o ajuste (para 'ajuste', `cantidad` representa la existencia final deseada)."""
    comercio_id = _cid(current)
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, nombre, controla_inventario, existencia
                FROM productos
                WHERE id = %s AND comercio_id = %s AND eliminado_en IS NULL
                FOR UPDATE
                """,
                (product_id, comercio_id),
            )
            prod = cur.fetchone()
            if not prod:
                raise HTTPException(status_code=404, detail="Producto no encontrado.")
            if not prod["controla_inventario"]:
                raise HTTPException(
                    status_code=400,
                    detail="Este producto no tiene activado el control de existencias.",
                )

            prev = Decimal(str(prod["existencia"]))
            if payload.tipo_movimiento == "entrada":
                if payload.cantidad <= 0:
                    raise HTTPException(status_code=422, detail="La cantidad de entrada debe ser mayor a 0.")
                qty = payload.cantidad
                new_stock = prev + qty
            elif payload.tipo_movimiento == "salida":
                if payload.cantidad <= 0:
                    raise HTTPException(status_code=422, detail="La cantidad de salida debe ser mayor a 0.")
                if payload.cantidad > prev:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Stock insuficiente: disponible {prev}, solicitado {payload.cantidad}.",
                    )
                qty = payload.cantidad
                new_stock = prev - qty
            else:  # ajuste -> payload.cantidad es la existencia final deseada
                new_stock = payload.cantidad
                diff = abs(new_stock - prev)
                if diff == 0:
                    raise HTTPException(
                        status_code=400,
                        detail="La nueva existencia es igual a la actual; no hay cambio que registrar.",
                    )
                qty = diff

            cur.execute(
                "UPDATE productos SET existencia = %s, actualizado_en = NOW() WHERE id = %s",
                (new_stock, product_id),
            )
            cur.execute(
                """
                INSERT INTO movimientos_inventario (
                    comercio_id, producto_id, tipo_movimiento, cantidad,
                    existencia_anterior, existencia_nueva, motivo
                ) VALUES (%s, %s, %s, %s, %s, %s, %s)
                RETURNING *
                """,
                (
                    comercio_id,
                    product_id,
                    payload.tipo_movimiento,
                    qty,
                    prev,
                    new_stock,
                    payload.motivo or f"Movimiento manual ({payload.tipo_movimiento})",
                ),
            )
            mov = dict(cur.fetchone())
        conn.commit()
    return {"movement": mov, "existencia_actual": str(new_stock)}


@router.get("/inventory/movements")
def list_inventory_movements(
    product_id: int | None = Query(default=None),
    tipo_movimiento: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> list[dict[str, Any]]:
    comercio_id = _cid(current)
    clauses = ["m.comercio_id = %s"]
    params: list[Any] = [comercio_id]
    if product_id is not None:
        clauses.append("m.producto_id = %s")
        params.append(product_id)
    if tipo_movimiento:
        clauses.append("m.tipo_movimiento = %s")
        params.append(tipo_movimiento)
    params.append(limit)

    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"""
                SELECT m.*, p.nombre AS producto_nombre, p.codigo AS producto_codigo, p.unidad_medida
                FROM movimientos_inventario m
                JOIN productos p ON p.id = m.producto_id AND p.comercio_id = m.comercio_id
                WHERE {' AND '.join(clauses)}
                ORDER BY m.creado_en DESC
                LIMIT %s
                """,
                params,
            )
            return [dict(r) for r in cur.fetchall()]


@router.get("/inventory/summary")
def inventory_summary(
    current: dict[str, Any] = Depends(get_current_user),
    db=Depends(get_db),
) -> dict[str, Any]:
    comercio_id = _cid(current)
    with db.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    COUNT(*) FILTER (WHERE eliminado_en IS NULL AND activo = TRUE) AS productos_activos,
                    COUNT(*) FILTER (WHERE eliminado_en IS NULL AND controla_inventario = TRUE) AS con_control_inventario,
                    COALESCE(SUM(existencia) FILTER (WHERE eliminado_en IS NULL AND controla_inventario = TRUE), 0) AS total_unidades,
                    COALESCE(SUM(existencia * precio_venta) FILTER (WHERE eliminado_en IS NULL AND controla_inventario = TRUE), 0) AS valor_inventario,
                    COUNT(*) FILTER (WHERE eliminado_en IS NULL AND activo = TRUE AND controla_inventario = TRUE AND existencia <= existencia_minima) AS por_surtir
                FROM productos
                WHERE comercio_id = %s
                """,
                (comercio_id,),
            )
            summary = dict(cur.fetchone())
    return summary
