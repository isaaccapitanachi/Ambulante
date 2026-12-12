-- ============================================================
-- AMBULANTE | Base de datos PostgreSQL
-- MVP: punto de venta presencial para comerciantes y emprendedores
-- Moneda base: MXN
--
-- Alcance basado en Ambulante-Brand-Board.pdf:
--   1) Vender: productos, cantidades y total
--   2) Cobro: CoDi / SPEI y proveedor PEY
--   3) Ventas: corte diario, historial y alertas de inventario
--
-- IMPORTANTE:
-- - PEY se modela como proveedor de pago configurable. El documento
--   de diseño no especifica su API, campos ni flujo técnico.
-- - No se almacenan datos bancarios sensibles ni credenciales.
-- - La confirmación real de pagos debe provenir del proveedor/webhook
--   validado en el backend, nunca únicamente de la pantalla del móvil.
-- ============================================================

-- Ejecutar conectado a una base de datos PostgreSQL existente.
-- CREATE DATABASE ambulante_db;
-- Después conectarse a ambulante_db y ejecutar este archivo.

BEGIN;

CREATE SCHEMA IF NOT EXISTS ambulante;
SET search_path TO ambulante, public;

-- ---------- Tipos ----------
CREATE TYPE estado_venta AS ENUM (
    'pendiente', 'pagada', 'cancelada', 'reembolsada'
);

CREATE TYPE metodo_pago AS ENUM (
    'codi', 'pey', 'efectivo', 'transferencia', 'otro'
);

CREATE TYPE estado_pago AS ENUM (
    'pendiente', 'pagado', 'expirado', 'rechazado',
    'cancelado', 'reembolsado'
);

CREATE TYPE tipo_movimiento_inventario AS ENUM (
    'entrada', 'salida', 'ajuste', 'devolucion'
);

CREATE TYPE estado_caja AS ENUM ('abierta', 'cerrada');

-- ---------- Comercios ----------
-- Permite que la solución soporte varios comerciantes (multi-tenant).
CREATE TABLE comercio (
    comercio_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre_comercial VARCHAR(120) NOT NULL,
    nombre_propietario VARCHAR(160),
    telefono VARCHAR(25),
    correo VARCHAR(160),
    moneda CHAR(3) NOT NULL DEFAULT 'MXN',
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Usuarios que operan el punto de venta.
CREATE TABLE usuario (
    usuario_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comercio_id BIGINT NOT NULL REFERENCES comercio(comercio_id),
    nombre VARCHAR(160) NOT NULL,
    correo VARCHAR(160),
    telefono VARCHAR(25),
    password_hash TEXT NOT NULL,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_usuario_correo_comercio UNIQUE (comercio_id, correo)
);

-- ---------- Catálogo e inventario ----------
CREATE TABLE categoria_producto (
    categoria_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comercio_id BIGINT NOT NULL REFERENCES comercio(comercio_id),
    nombre VARCHAR(80) NOT NULL,
    descripcion TEXT,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT uq_categoria_nombre UNIQUE (comercio_id, nombre),
    CONSTRAINT uq_categoria_comercio UNIQUE (categoria_id, comercio_id)
);

CREATE TABLE producto (
    producto_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comercio_id BIGINT NOT NULL REFERENCES comercio(comercio_id),
    categoria_id BIGINT,
    codigo VARCHAR(40),
    nombre VARCHAR(140) NOT NULL,
    descripcion TEXT,
    precio_venta NUMERIC(12,2) NOT NULL,
    costo_unitario NUMERIC(12,2),
    existencia NUMERIC(12,3) NOT NULL DEFAULT 0,
    unidad_medida VARCHAR(20) NOT NULL DEFAULT 'pieza',
    controla_inventario BOOLEAN NOT NULL DEFAULT TRUE,
    existencia_minima NUMERIC(12,3) NOT NULL DEFAULT 0,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_producto_categoria
        FOREIGN KEY (categoria_id, comercio_id)
        REFERENCES categoria_producto(categoria_id, comercio_id),
    CONSTRAINT uq_producto_codigo_comercio UNIQUE (comercio_id, codigo),
    CONSTRAINT ck_producto_precio CHECK (precio_venta >= 0),
    CONSTRAINT ck_producto_costo CHECK (costo_unitario IS NULL OR costo_unitario >= 0),
    CONSTRAINT ck_producto_existencia CHECK (existencia >= 0),
    CONSTRAINT ck_producto_minimo CHECK (existencia_minima >= 0)
);

-- Bitácora de entradas, salidas, ajustes y devoluciones.
CREATE TABLE movimiento_inventario (
    movimiento_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comercio_id BIGINT NOT NULL REFERENCES comercio(comercio_id),
    producto_id BIGINT NOT NULL,
    tipo tipo_movimiento_inventario NOT NULL,
    cantidad NUMERIC(12,3) NOT NULL,
    existencia_anterior NUMERIC(12,3),
    existencia_posterior NUMERIC(12,3),
    motivo VARCHAR(200),
    referencia VARCHAR(100),
    usuario_id BIGINT REFERENCES usuario(usuario_id),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_movimiento_producto
        FOREIGN KEY (producto_id, comercio_id)
        REFERENCES producto(producto_id, comercio_id),
    CONSTRAINT ck_movimiento_cantidad CHECK (cantidad > 0)
);

-- ---------- Caja ----------
CREATE TABLE caja (
    caja_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comercio_id BIGINT NOT NULL REFERENCES comercio(comercio_id),
    usuario_apertura_id BIGINT NOT NULL REFERENCES usuario(usuario_id),
    usuario_cierre_id BIGINT REFERENCES usuario(usuario_id),
    abierta_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    cerrada_en TIMESTAMPTZ,
    efectivo_inicial NUMERIC(12,2) NOT NULL DEFAULT 0,
    efectivo_final_declarado NUMERIC(12,2),
    estado estado_caja NOT NULL DEFAULT 'abierta',
    observaciones TEXT,
    CONSTRAINT ck_caja_efectivo_inicial CHECK (efectivo_inicial >= 0),
    CONSTRAINT ck_caja_efectivo_final CHECK (
        efectivo_final_declarado IS NULL OR efectivo_final_declarado >= 0
    ),
    CONSTRAINT ck_caja_fechas CHECK (
        (estado = 'abierta' AND cerrada_en IS NULL)
        OR (estado = 'cerrada' AND cerrada_en IS NOT NULL)
    )
);

-- ---------- Ventas ----------
CREATE TABLE venta (
    venta_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comercio_id BIGINT NOT NULL REFERENCES comercio(comercio_id),
    caja_id BIGINT REFERENCES caja(caja_id),
    usuario_id BIGINT NOT NULL REFERENCES usuario(usuario_id),
    folio VARCHAR(30) NOT NULL,
    estado estado_venta NOT NULL DEFAULT 'pendiente',
    subtotal NUMERIC(12,2) NOT NULL DEFAULT 0,
    descuento NUMERIC(12,2) NOT NULL DEFAULT 0,
    total NUMERIC(12,2) NOT NULL DEFAULT 0,
    notas TEXT,
    creada_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    pagada_en TIMESTAMPTZ,
    cancelada_en TIMESTAMPTZ,
    CONSTRAINT uq_venta_folio_comercio UNIQUE (comercio_id, folio),
    CONSTRAINT uq_venta_comercio UNIQUE (venta_id, comercio_id),
    CONSTRAINT ck_venta_importes CHECK (
        subtotal >= 0 AND descuento >= 0 AND total >= 0
        AND descuento <= subtotal
    )
);

CREATE TABLE detalle_venta (
    detalle_venta_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    venta_id BIGINT NOT NULL,
    comercio_id BIGINT NOT NULL,
    producto_id BIGINT NOT NULL,
    nombre_producto VARCHAR(140) NOT NULL,
    cantidad NUMERIC(12,3) NOT NULL,
    precio_unitario NUMERIC(12,2) NOT NULL,
    descuento NUMERIC(12,2) NOT NULL DEFAULT 0,
    importe NUMERIC(12,2) NOT NULL,
    CONSTRAINT fk_detalle_venta
        FOREIGN KEY (venta_id, comercio_id)
        REFERENCES venta(venta_id, comercio_id) ON DELETE CASCADE,
    CONSTRAINT fk_detalle_producto
        FOREIGN KEY (producto_id, comercio_id)
        REFERENCES producto(producto_id, comercio_id),
    CONSTRAINT ck_detalle_cantidad CHECK (cantidad > 0),
    CONSTRAINT ck_detalle_precio CHECK (precio_unitario >= 0),
    CONSTRAINT ck_detalle_descuento CHECK (descuento >= 0),
    CONSTRAINT ck_detalle_importe CHECK (importe >= 0)
);

-- ---------- Pagos: CoDi, PEY y otros métodos ----------
-- Una venta puede tener varios pagos (pago dividido o reintento).
CREATE TABLE pago (
    pago_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    venta_id BIGINT NOT NULL,
    comercio_id BIGINT NOT NULL,
    metodo metodo_pago NOT NULL,
    proveedor VARCHAR(60), -- Ej. CoDi o nombre/identificador del proveedor PEY
    estado estado_pago NOT NULL DEFAULT 'pendiente',
    importe NUMERIC(12,2) NOT NULL,
    moneda CHAR(3) NOT NULL DEFAULT 'MXN',
    referencia_interna VARCHAR(80) NOT NULL,
    referencia_proveedor VARCHAR(160),
    identificador_transaccion VARCHAR(160),
    url_qr TEXT,
    contenido_qr TEXT,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expira_en TIMESTAMPTZ,
    confirmado_en TIMESTAMPTZ,
    comision NUMERIC(12,2) NOT NULL DEFAULT 0,
    respuesta_proveedor JSONB,
    CONSTRAINT fk_pago_venta
        FOREIGN KEY (venta_id, comercio_id)
        REFERENCES venta(venta_id, comercio_id),
    CONSTRAINT uq_pago_referencia UNIQUE (comercio_id, referencia_interna),
    CONSTRAINT ck_pago_importe CHECK (importe > 0),
    CONSTRAINT ck_pago_comision CHECK (comision >= 0),
    CONSTRAINT ck_pago_confirmacion CHECK (
        estado <> 'pagado' OR confirmado_en IS NOT NULL
    )
);

-- Eventos recibidos de webhooks. La clave única ayuda a evitar
-- procesar dos veces la misma notificación del proveedor.
CREATE TABLE evento_pago (
    evento_pago_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pago_id BIGINT NOT NULL REFERENCES pago(pago_id),
    proveedor VARCHAR(60) NOT NULL,
    id_evento_proveedor VARCHAR(180) NOT NULL,
    tipo_evento VARCHAR(100) NOT NULL,
    payload JSONB NOT NULL,
    recibido_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    procesado BOOLEAN NOT NULL DEFAULT FALSE,
    procesado_en TIMESTAMPTZ,
    CONSTRAINT uq_evento_proveedor UNIQUE (proveedor, id_evento_proveedor)
);

-- ---------- Movimientos de caja ----------
CREATE TABLE movimiento_caja (
    movimiento_caja_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    caja_id BIGINT NOT NULL REFERENCES caja(caja_id),
    tipo VARCHAR(20) NOT NULL,
    concepto VARCHAR(160) NOT NULL,
    importe NUMERIC(12,2) NOT NULL,
    venta_id BIGINT REFERENCES venta(venta_id),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_movimiento_caja_tipo CHECK (tipo IN ('entrada', 'salida')),
    CONSTRAINT ck_movimiento_caja_importe CHECK (importe > 0)
);

-- ---------- Índices ----------
CREATE INDEX idx_producto_comercio_activo
    ON producto(comercio_id, activo);
CREATE INDEX idx_producto_alerta_stock
    ON producto(comercio_id, existencia, existencia_minima)
    WHERE controla_inventario = TRUE AND activo = TRUE;
CREATE INDEX idx_venta_comercio_fecha
    ON venta(comercio_id, creada_en DESC);
CREATE INDEX idx_venta_estado
    ON venta(comercio_id, estado);
CREATE INDEX idx_detalle_venta_venta
    ON detalle_venta(venta_id);
CREATE INDEX idx_pago_venta_estado
    ON pago(venta_id, estado);
CREATE INDEX idx_pago_transaccion
    ON pago(identificador_transaccion);
CREATE INDEX idx_evento_pago_pendiente
    ON evento_pago(recibido_en)
    WHERE procesado = FALSE;
CREATE INDEX idx_movimiento_inventario_producto_fecha
    ON movimiento_inventario(producto_id, creado_en DESC);

-- ---------- Vistas para el MVP ----------
-- Resumen de ventas confirmadas por día y comercio.
CREATE VIEW vw_ventas_diarias AS
SELECT
    comercio_id,
    (pagada_en AT TIME ZONE 'America/Mexico_City')::date AS fecha,
    COUNT(*) AS cantidad_ventas,
    SUM(total) AS total_vendido
FROM venta
WHERE estado = 'pagada' AND pagada_en IS NOT NULL
GROUP BY comercio_id, (pagada_en AT TIME ZONE 'America/Mexico_City')::date;

-- Cobros recibidos por método, sin contar pagos pendientes/expirados.
CREATE VIEW vw_cobros_diarios AS
SELECT
    v.comercio_id,
    (p.confirmado_en AT TIME ZONE 'America/Mexico_City')::date AS fecha,
    p.metodo,
    COUNT(*) AS cantidad_cobros,
    SUM(p.importe) AS importe_cobrado,
    SUM(p.comision) AS comisiones
FROM pago p
JOIN venta v ON v.venta_id = p.venta_id
WHERE p.estado = 'pagado' AND p.confirmado_en IS NOT NULL
GROUP BY
    v.comercio_id,
    (p.confirmado_en AT TIME ZONE 'America/Mexico_City')::date,
    p.metodo;

-- Productos que alcanzaron o están por debajo del mínimo configurado.
CREATE VIEW vw_alertas_inventario AS
SELECT
    comercio_id, producto_id, codigo, nombre,
    existencia, existencia_minima, unidad_medida
FROM producto
WHERE activo = TRUE
  AND controla_inventario = TRUE
  AND existencia <= existencia_minima;

-- ---------- Datos de demostración ----------
INSERT INTO comercio (nombre_comercial, nombre_propietario, moneda)
VALUES ('Ambulante Demo', 'Comerciante de prueba', 'MXN');

INSERT INTO usuario (comercio_id, nombre, correo, password_hash)
SELECT comercio_id, 'Administrador Demo', 'admin@ambulante.demo',
       'REEMPLAZAR_POR_HASH_SEGURO'
FROM comercio
WHERE nombre_comercial = 'Ambulante Demo';

INSERT INTO categoria_producto (comercio_id, nombre)
SELECT comercio_id, 'Alimentos'
FROM comercio
WHERE nombre_comercial = 'Ambulante Demo';

INSERT INTO producto
    (comercio_id, categoria_id, codigo, nombre, precio_venta,
     existencia, unidad_medida, existencia_minima)
SELECT c.comercio_id, cat.categoria_id, datos.codigo, datos.nombre,
       datos.precio, datos.existencia, datos.unidad, datos.minimo
FROM comercio c
JOIN categoria_producto cat
  ON cat.comercio_id = c.comercio_id AND cat.nombre = 'Alimentos'
CROSS JOIN (VALUES
    ('P001', 'Taco al pastor', 18.50::NUMERIC, 28::NUMERIC, 'pieza', 5::NUMERIC),
    ('P002', 'Agua de horchata', 20.00::NUMERIC, 2::NUMERIC, 'pieza', 3::NUMERIC),
    ('P003', 'Gringa queso', 35.00::NUMERIC, 14::NUMERIC, 'pieza', 4::NUMERIC),
    ('P004', 'Elote preparado', 30.00::NUMERIC, 11::NUMERIC, 'pieza', 3::NUMERIC),
    ('P005', 'Quesadilla', 25.00::NUMERIC, 19::NUMERIC, 'pieza', 4::NUMERIC),
    ('P006', 'Prueba CoDi', 0.01::NUMERIC, 99::NUMERIC, 'pieza', 5::NUMERIC)
) AS datos(codigo, nombre, precio, existencia, unidad, minimo)
WHERE c.nombre_comercial = 'Ambulante Demo';

COMMIT;

-- ============================================================
-- NOTAS DE IMPLEMENTACIÓN
-- ============================================================
-- 1. Para registrar una venta:
--    insertar venta, insertar sus detalle_venta y calcular subtotal,
--    descuento y total dentro de UNA transacción.
--
-- 2. Para iniciar un cobro:
--    insertar pago con estado 'pendiente', método 'codi' o 'pey',
--    referencia_interna única y guardar los datos QR devueltos por
--    el proveedor. No marcarlo como pagado desde el cliente móvil.
--
-- 3. Para confirmar un cobro:
--    validar firma/autenticidad del webhook, registrar evento_pago
--    (idempotente), actualizar pago a 'pagado' y guardar confirmado_en.
--    Recalcular el estado de la venta considerando todos sus pagos.
--
-- 4. Inventario:
--    al confirmar la venta como pagada, descontar las cantidades de
--    detalle_venta y registrar cada movimiento en movimiento_inventario
--    dentro de la misma transacción. Evitar descontar dos veces si el
--    webhook se recibe repetido.
--
-- 5. Seguridad:
--    password_hash debe contener un hash generado con un algoritmo
--    seguro (por ejemplo Argon2id o bcrypt), nunca una contraseña plana.
--    Las credenciales/API keys de CoDi o PEY deben guardarse en un
--    gestor de secretos o configuración segura del backend, no aquí.
--
-- 6. La vista usa la zona horaria de Ciudad de México para agrupar el
--    corte diario. Si el comercio opera en otra zona, conviene guardar
--    su zona horaria en la tabla comercio y parametrizar el reporte.
