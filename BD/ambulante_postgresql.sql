-- ================================================================
-- AMBULANTE | BASE DE DATOS PostgreSQL | VERSION 2.0
-- Aplicacion web para comerciantes independientes.
-- Backend previsto: Python.
--
-- INSTRUCCIONES:
-- 1. Crear una base de datos vacia llamada ambulante_db (o el nombre que prefieras).
-- 2. Abrir esta base en pgAdmin o conectarse desde psql.
-- 3. Ejecutar TODO este archivo una sola vez.
--
-- Incluye:
-- - Estructura completa y comentarios por tabla/campo.
-- - Datos ficticios de demostracion al final del archivo.
-- - Sin usuarios, contrasenas, claves API ni cuentas bancarias reales.
--
-- NOTAS IMPORTANTES DE MODELADO:
-- - Cada comercio tiene un propietario principal; no se incluyen empleados.
-- - Los clientes finales son opcionales y no necesitan cuenta en Ambulante.
-- - CoDi se modela como metodo/riel de pago; Pey se registra como proveedor
--   de integracion fintech. La relacion operativa exacta dependera del API
--   y contrato que proporcione Pey.
-- - No se almacenan secretos de proveedores en esta base. Se guarda una
--   referencia a un gestor de secretos (vault/secret manager).
-- - Las imagenes se almacenan fuera de PostgreSQL; aqui se guarda su URL/clave.
-- ================================================================

BEGIN;

CREATE SCHEMA IF NOT EXISTS ambulante;
SET search_path TO ambulante, public;

-- ================================================================
-- 1. USUARIOS Y COMERCIOS
-- ================================================================

-- Cuenta de acceso del propietario del comercio.
CREATE TABLE usuarios (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre              VARCHAR(100) NOT NULL,
    apellido_paterno    VARCHAR(100) NOT NULL,
    apellido_materno    VARCHAR(100),
    correo              VARCHAR(254) NOT NULL UNIQUE,
    telefono            VARCHAR(20),
    password_hash       TEXT NOT NULL, -- Hash seguro; nunca guardar contrasena en texto plano.
    estado              VARCHAR(20) NOT NULL DEFAULT 'activo'
                        CHECK (estado IN ('activo','pendiente','suspendido')),
    correo_verificado_en TIMESTAMPTZ,
    creado_en           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Negocio perteneciente al propietario. En esta version es uno por propietario.
CREATE TABLE comercios (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    propietario_id      BIGINT NOT NULL UNIQUE REFERENCES usuarios(id),
    nombre_comercial    VARCHAR(160) NOT NULL,
    descripcion         TEXT,
    giro                VARCHAR(120),
    telefono            VARCHAR(20),
    correo_contacto     VARCHAR(254),
    logotipo_url        TEXT, -- URL o clave del archivo en almacenamiento externo.
    estado              VARCHAR(20) NOT NULL DEFAULT 'activo'
                        CHECK (estado IN ('activo','pendiente','suspendido','inactivo')),
    creado_en           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_comercios_propietario ON comercios(propietario_id);

-- Datos fiscales del comercio. Se capturan cuando sean requeridos por el proveedor.
CREATE TABLE datos_fiscales (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comercio_id         BIGINT NOT NULL UNIQUE REFERENCES comercios(id) ON DELETE CASCADE,
    tipo_persona        VARCHAR(10) NOT NULL CHECK (tipo_persona IN ('fisica','moral')),
    nombre_legal        VARCHAR(200) NOT NULL,
    rfc                 VARCHAR(13),
    codigo_postal       VARCHAR(10),
    regimen_fiscal      VARCHAR(100),
    creado_en           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Horarios semanales del comercio (0 a 6, segun convencion del backend).
CREATE TABLE horarios_comercio (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comercio_id         BIGINT NOT NULL REFERENCES comercios(id) ON DELETE CASCADE,
    dia_semana          SMALLINT NOT NULL CHECK (dia_semana BETWEEN 0 AND 6),
    hora_apertura       TIME,
    hora_cierre         TIME,
    cerrado             BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (comercio_id, dia_semana),
    CHECK (cerrado OR (hora_apertura IS NOT NULL AND hora_cierre IS NOT NULL))
);

-- Sesiones activas. Guardar hash del token, nunca el token original.
-- Puede utilizarse si la autenticacion del backend administra sesiones persistentes.
CREATE TABLE sesiones_usuario (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    usuario_id          BIGINT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    token_hash          TEXT NOT NULL UNIQUE,
    dispositivo         VARCHAR(200),
    direccion_ip        INET,
    user_agent          TEXT,
    expira_en           TIMESTAMPTZ NOT NULL,
    revocada_en         TIMESTAMPTZ,
    creada_en           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_sesiones_usuario ON sesiones_usuario(usuario_id);
CREATE INDEX idx_sesiones_expiracion ON sesiones_usuario(expira_en);

-- Tokens de recuperacion. Solo se almacena el hash del token enviado por correo.
CREATE TABLE tokens_recuperacion (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    usuario_id          BIGINT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    token_hash          TEXT NOT NULL UNIQUE,
    expira_en           TIMESTAMPTZ NOT NULL,
    utilizado_en        TIMESTAMPTZ,
    creado_en           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_tokens_recuperacion_usuario ON tokens_recuperacion(usuario_id);

-- Notificaciones visibles dentro de la aplicacion.
CREATE TABLE notificaciones (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comercio_id         BIGINT NOT NULL REFERENCES comercios(id) ON DELETE CASCADE,
    usuario_id          BIGINT REFERENCES usuarios(id) ON DELETE CASCADE,
    tipo                VARCHAR(50) NOT NULL,
    titulo              VARCHAR(160) NOT NULL,
    mensaje             TEXT NOT NULL,
    datos               JSONB NOT NULL DEFAULT '{}'::JSONB,
    leida_en            TIMESTAMPTZ,
    creada_en           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_notificaciones_comercio_fecha ON notificaciones(comercio_id, creada_en DESC);
CREATE INDEX idx_notificaciones_no_leidas ON notificaciones(comercio_id) WHERE leida_en IS NULL;

-- ================================================================
-- 2. CONFIGURACION DE COBROS E INTEGRACIONES
-- ================================================================

-- Empresas/plataformas con las que se integra el sistema.
-- Pey se registra como proveedor. CoDi es el metodo/riel de pago, no una cuenta de usuario.
CREATE TABLE proveedores_pago (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    codigo              VARCHAR(40) NOT NULL UNIQUE,
    nombre              VARCHAR(100) NOT NULL,
    activo              BOOLEAN NOT NULL DEFAULT TRUE
);

-- Cuenta bancaria asociada al comercio, si el proceso de integracion la requiere.
-- clabe_cifrada debe contener informacion cifrada por el backend; preferir tokenizacion.
CREATE TABLE cuentas_bancarias (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comercio_id         BIGINT NOT NULL REFERENCES comercios(id) ON DELETE CASCADE,
    banco               VARCHAR(120),
    titular             VARCHAR(200) NOT NULL,
    clabe_cifrada       TEXT,
    cuenta_enmascarada  VARCHAR(30),
    proveedor_cuenta_id VARCHAR(150),
    estado              VARCHAR(20) NOT NULL DEFAULT 'pendiente'
                        CHECK (estado IN ('pendiente','validando','activa','rechazada','inactiva')),
    es_principal        BOOLEAN NOT NULL DEFAULT FALSE,
    creado_en           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_cuentas_bancarias_comercio ON cuentas_bancarias(comercio_id);
CREATE UNIQUE INDEX uq_cuenta_bancaria_principal
    ON cuentas_bancarias(comercio_id) WHERE es_principal = TRUE;

-- Configuracion de la conexion de un comercio con un proveedor.
CREATE TABLE integraciones_pago (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comercio_id             BIGINT NOT NULL REFERENCES comercios(id) ON DELETE CASCADE,
    proveedor_id            BIGINT NOT NULL REFERENCES proveedores_pago(id),
    cuenta_bancaria_id      BIGINT REFERENCES cuentas_bancarias(id),
    modalidad_integracion   VARCHAR(30) NOT NULL DEFAULT 'plataforma'
                            CHECK (modalidad_integracion IN ('plataforma','credenciales_comercio','sandbox')),
    identificador_comercio  VARCHAR(180),
    referencia_credencial   TEXT, -- Referencia a vault/secret manager; no guardar API keys.
    webhook_configurado     BOOLEAN NOT NULL DEFAULT FALSE,
    estado                  VARCHAR(20) NOT NULL DEFAULT 'pendiente'
                            CHECK (estado IN ('pendiente','validando','activo','rechazado','suspendido','desconectado')),
    fecha_autorizacion      TIMESTAMPTZ,
    fecha_activacion        TIMESTAMPTZ,
    creado_en               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (comercio_id, proveedor_id),
    UNIQUE (id, comercio_id)
);

-- Evidencia de aceptacion de terminos por proveedor y version.
CREATE TABLE autorizaciones_pago (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comercio_id         BIGINT NOT NULL REFERENCES comercios(id) ON DELETE CASCADE,
    proveedor_id        BIGINT NOT NULL REFERENCES proveedores_pago(id),
    version_terminos    VARCHAR(40) NOT NULL,
    aceptado            BOOLEAN NOT NULL,
    aceptado_en         TIMESTAMPTZ,
    evidencia           TEXT,
    UNIQUE (comercio_id, proveedor_id, version_terminos),
    CHECK (NOT aceptado OR aceptado_en IS NOT NULL)
);

-- ================================================================
-- 3. CATALOGO E INVENTARIO
-- ================================================================

CREATE TABLE categorias (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comercio_id         BIGINT NOT NULL REFERENCES comercios(id) ON DELETE CASCADE,
    nombre              VARCHAR(100) NOT NULL,
    marca               VARCHAR(100),
    descripcion         TEXT,
    activa              BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (comercio_id, nombre),
    UNIQUE (id, comercio_id)
);

-- El inventario se controla por producto en esta primera version.
-- Si controla_inventario = FALSE, existencia debe permanecer en cero y no bloquea ventas.
-- Una pieza unica se registra con controla_inventario = TRUE y existencia = 1.
CREATE TABLE productos (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comercio_id         BIGINT NOT NULL REFERENCES comercios(id) ON DELETE CASCADE,
    categoria_id        BIGINT,
    codigo              VARCHAR(60),
    nombre              VARCHAR(160) NOT NULL,
    descripcion         TEXT,
    imagen_url          TEXT, -- URL/clave en almacenamiento externo; no guardar la imagen como texto.
    precio_venta        NUMERIC(12,2) NOT NULL CHECK (precio_venta >= 0),
    controla_inventario BOOLEAN NOT NULL DEFAULT TRUE,
    existencia          NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (existencia >= 0),
    existencia_minima   NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (existencia_minima >= 0),
    unidad_medida       VARCHAR(30) NOT NULL DEFAULT 'pieza',
    activo              BOOLEAN NOT NULL DEFAULT TRUE,
    eliminado_en        TIMESTAMPTZ,
    creado_en           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (categoria_id, comercio_id) REFERENCES categorias(id, comercio_id),
    UNIQUE (comercio_id, codigo),
    UNIQUE (id, comercio_id),
    CHECK (controla_inventario OR existencia = 0)
);
CREATE INDEX idx_productos_comercio_activo ON productos(comercio_id, activo);
CREATE INDEX idx_productos_categoria ON productos(categoria_id);

-- Bitacora de cada entrada, salida, ajuste, venta o cancelacion de inventario.
CREATE TABLE movimientos_inventario (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comercio_id         BIGINT NOT NULL REFERENCES comercios(id),
    producto_id         BIGINT NOT NULL,
    tipo_movimiento     VARCHAR(20) NOT NULL
                        CHECK (tipo_movimiento IN ('entrada','salida','ajuste','venta','cancelacion')),
    cantidad            NUMERIC(12,3) NOT NULL CHECK (cantidad > 0),
    existencia_anterior NUMERIC(12,3) NOT NULL CHECK (existencia_anterior >= 0),
    existencia_nueva    NUMERIC(12,3) NOT NULL CHECK (existencia_nueva >= 0),
    motivo              VARCHAR(250),
    referencia_tipo     VARCHAR(30),
    referencia_id       BIGINT,
    creado_en           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (producto_id, comercio_id) REFERENCES productos(id, comercio_id),
    CHECK (
        (tipo_movimiento = 'entrada' AND existencia_nueva = existencia_anterior + cantidad)
        OR (tipo_movimiento IN ('salida','venta','cancelacion') AND
            (existencia_nueva = existencia_anterior - cantidad OR
             (tipo_movimiento = 'cancelacion' AND existencia_nueva = existencia_anterior + cantidad)))
        OR (tipo_movimiento = 'ajuste')
    )
);
CREATE INDEX idx_movimientos_producto_fecha ON movimientos_inventario(producto_id, creado_en DESC);
CREATE INDEX idx_movimientos_comercio_fecha ON movimientos_inventario(comercio_id, creado_en DESC);

-- ================================================================
-- 4. CLIENTES OPCIONALES, JORNADAS Y VENTAS
-- ================================================================

-- Registro opcional de clientes frecuentes del comerciante.
-- No representa una cuenta de acceso del comprador a Ambulante.
CREATE TABLE clientes (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comercio_id         BIGINT NOT NULL REFERENCES comercios(id) ON DELETE CASCADE,
    nombre              VARCHAR(160),
    telefono            VARCHAR(20),
    correo              VARCHAR(254),
    notas               TEXT,
    creado_en           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (comercio_id, telefono),
    UNIQUE (id, comercio_id)
);

CREATE TABLE jornadas_comercio (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comercio_id         BIGINT NOT NULL REFERENCES comercios(id),
    abierta_en          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    cerrada_en          TIMESTAMPTZ,
    estado              VARCHAR(15) NOT NULL DEFAULT 'abierta'
                        CHECK (estado IN ('abierta','cerrada')),
    efectivo_inicial    NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (efectivo_inicial >= 0),
    notas               TEXT,
    UNIQUE (id, comercio_id),
    CHECK ((estado = 'abierta' AND cerrada_en IS NULL) OR
           (estado = 'cerrada' AND cerrada_en IS NOT NULL))
);
CREATE UNIQUE INDEX uq_jornada_abierta_comercio
    ON jornadas_comercio(comercio_id) WHERE estado = 'abierta';

CREATE TABLE ventas (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comercio_id         BIGINT NOT NULL REFERENCES comercios(id),
    jornada_id          BIGINT,
    cliente_id          BIGINT,
    folio               VARCHAR(40) NOT NULL,
    estado              VARCHAR(20) NOT NULL DEFAULT 'pendiente'
                        CHECK (estado IN ('pendiente','pagada','cancelada','expirada','reembolsada')),
    subtotal            NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
    descuento           NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (descuento >= 0),
    total               NUMERIC(12,2) NOT NULL CHECK (total >= 0),
    notas               TEXT,
    creada_en           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    pagada_en           TIMESTAMPTZ,
    cancelada_en        TIMESTAMPTZ,
    FOREIGN KEY (jornada_id, comercio_id) REFERENCES jornadas_comercio(id, comercio_id),
    FOREIGN KEY (cliente_id, comercio_id) REFERENCES clientes(id, comercio_id),
    UNIQUE (comercio_id, folio),
    UNIQUE (id, comercio_id),
    CHECK (total = subtotal - descuento),
    CHECK (estado <> 'pagada' OR pagada_en IS NOT NULL)
);
CREATE INDEX idx_ventas_comercio_fecha ON ventas(comercio_id, creada_en DESC);
CREATE INDEX idx_ventas_jornada ON ventas(jornada_id);

-- Copia historica de nombre, codigo y precio al momento de la venta.
CREATE TABLE detalle_venta (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    venta_id            BIGINT NOT NULL,
    comercio_id         BIGINT NOT NULL,
    producto_id         BIGINT,
    codigo_producto     VARCHAR(60),
    nombre_producto     VARCHAR(160) NOT NULL,
    cantidad            NUMERIC(12,3) NOT NULL CHECK (cantidad > 0),
    precio_unitario     NUMERIC(12,2) NOT NULL CHECK (precio_unitario >= 0),
    descuento           NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (descuento >= 0),
    importe             NUMERIC(12,2) NOT NULL CHECK (importe >= 0),
    FOREIGN KEY (venta_id, comercio_id) REFERENCES ventas(id, comercio_id) ON DELETE CASCADE,
    FOREIGN KEY (producto_id, comercio_id) REFERENCES productos(id, comercio_id),
    CHECK (importe = cantidad * precio_unitario - descuento)
);
CREATE INDEX idx_detalle_venta_venta ON detalle_venta(venta_id);

-- ================================================================
-- 5. METODOS DE PAGO, PAGOS Y TRANSACCIONES
-- ================================================================

-- Metodos visibles para cobrar. CoDi es un metodo/riel de pago.
-- Pey se conserva como proveedor fintech en proveedores_pago.
CREATE TABLE metodos_pago (
    id                          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    codigo                      VARCHAR(30) NOT NULL UNIQUE,
    nombre                      VARCHAR(60) NOT NULL,
    requiere_confirmacion_externa BOOLEAN NOT NULL DEFAULT FALSE,
    activo                      BOOLEAN NOT NULL DEFAULT TRUE
);

-- Un pago representa una parte del total; una venta puede tener varios pagos.
CREATE TABLE pagos (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comercio_id         BIGINT NOT NULL,
    venta_id            BIGINT NOT NULL,
    metodo_pago_id      BIGINT NOT NULL REFERENCES metodos_pago(id),
    monto               NUMERIC(12,2) NOT NULL CHECK (monto > 0),
    estado              VARCHAR(20) NOT NULL DEFAULT 'pendiente'
                        CHECK (estado IN ('pendiente','confirmado','rechazado','cancelado','reembolsado')),
    confirmado_en       TIMESTAMPTZ,
    referencia          VARCHAR(180),
    creado_en           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (venta_id, comercio_id) REFERENCES ventas(id, comercio_id),
    CHECK (estado <> 'confirmado' OR confirmado_en IS NOT NULL),
    UNIQUE (id, comercio_id)
);
CREATE INDEX idx_pagos_venta ON pagos(venta_id);
CREATE INDEX idx_pagos_comercio_estado ON pagos(comercio_id, estado);

-- Datos de cada intento/operacion con un proveedor externo.
CREATE TABLE transacciones_pago (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pago_id                 BIGINT NOT NULL REFERENCES pagos(id),
    proveedor_id            BIGINT REFERENCES proveedores_pago(id),
    integracion_id          BIGINT REFERENCES integraciones_pago(id),
    referencia_proveedor    VARCHAR(180),
    referencia_externa      VARCHAR(180),
    estado                  VARCHAR(20) NOT NULL DEFAULT 'pendiente'
                            CHECK (estado IN ('pendiente','confirmada','rechazada','expirada','cancelada','reembolsada')),
    importe                 NUMERIC(12,2) NOT NULL CHECK (importe > 0),
    qr_payload              TEXT,
    qr_url                  TEXT,
    expira_en               TIMESTAMPTZ,
    confirmada_en           TIMESTAMPTZ,
    respuesta_proveedor     JSONB,
    creado_en               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (estado <> 'confirmada' OR confirmada_en IS NOT NULL)
);
CREATE INDEX idx_transacciones_referencia ON transacciones_pago(referencia_proveedor);
CREATE INDEX idx_transacciones_estado_expira ON transacciones_pago(estado, expira_en);

-- Webhooks recibidos. El backend debe validar la firma antes de procesarlos.
CREATE TABLE notificaciones_webhook (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proveedor_id        BIGINT NOT NULL REFERENCES proveedores_pago(id),
    transaccion_id      BIGINT REFERENCES transacciones_pago(id),
    identificador_evento VARCHAR(180),
    tipo_evento         VARCHAR(100),
    payload             JSONB NOT NULL,
    firma_validada      BOOLEAN NOT NULL DEFAULT FALSE,
    procesado           BOOLEAN NOT NULL DEFAULT FALSE,
    recibido_en         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    procesado_en        TIMESTAMPTZ,
    UNIQUE (proveedor_id, identificador_evento)
);

-- ================================================================
-- 6. CORTES DE CAJA
-- ================================================================

CREATE TABLE cortes_caja (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    comercio_id         BIGINT NOT NULL REFERENCES comercios(id),
    jornada_id          BIGINT NOT NULL UNIQUE REFERENCES jornadas_comercio(id),
    total_ventas        NUMERIC(12,2) NOT NULL DEFAULT 0,
    total_efectivo      NUMERIC(12,2) NOT NULL DEFAULT 0,
    total_digital       NUMERIC(12,2) NOT NULL DEFAULT 0,
    efectivo_esperado   NUMERIC(12,2) NOT NULL DEFAULT 0,
    efectivo_contado    NUMERIC(12,2),
    diferencia          NUMERIC(12,2),
    realizado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    notas               TEXT
);

CREATE TABLE detalle_corte_caja (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    corte_id            BIGINT NOT NULL REFERENCES cortes_caja(id) ON DELETE CASCADE,
    metodo_pago_id      BIGINT NOT NULL REFERENCES metodos_pago(id),
    total_confirmado    NUMERIC(12,2) NOT NULL DEFAULT 0,
    cantidad_pagos      INTEGER NOT NULL DEFAULT 0 CHECK (cantidad_pagos >= 0),
    UNIQUE (corte_id, metodo_pago_id)
);

-- ================================================================
-- 7. CATALOGOS INICIALES NECESARIOS PARA OPERAR
-- ================================================================

INSERT INTO proveedores_pago (codigo, nombre, activo)
VALUES ('PEY', 'Pey', TRUE);

INSERT INTO metodos_pago (codigo, nombre, requiere_confirmacion_externa, activo)
VALUES
    ('EFECTIVO', 'Efectivo', FALSE, TRUE),
    ('CODI', 'CoDi', TRUE, TRUE),
    ('OTRO_DIGITAL', 'Otro pago digital', TRUE, FALSE);

COMMIT;

-- ================================================================
-- 8. DATOS FICTICIOS DE PRUEBA
-- ================================================================
-- Estos registros son DEMOSTRATIVOS, no son comercios ni clientes reales.
-- El hash de contrasena es un marcador: reemplazarlo desde el backend
-- por un hash real antes de permitir iniciar sesion con este usuario.
-- El ejemplo de CoDi queda pendiente; no simula una confirmacion bancaria.
-- ================================================================

BEGIN;
SET search_path TO ambulante, public;

INSERT INTO usuarios (
    nombre, apellido_paterno, apellido_materno, correo, telefono, password_hash
) VALUES (
    'Maria', 'Lopez', 'Hernandez', 'maria.demo@ambulante.test', '4420000000',
    'REEMPLAZAR_POR_HASH_BCRYPT_O_ARGON2_GENERADO_POR_BACKEND'
);

INSERT INTO comercios (
    propietario_id, nombre_comercial, descripcion, giro, telefono, correo_contacto, logotipo_url
)
SELECT id, 'Antojitos La Esquina', 'Puesto de antojitos para pruebas',
       'Alimentos preparados', '4420000000', 'maria.demo@ambulante.test', NULL
FROM usuarios WHERE correo = 'maria.demo@ambulante.test';

INSERT INTO datos_fiscales (comercio_id, tipo_persona, nombre_legal, rfc, codigo_postal)
SELECT id, 'fisica', 'Maria Lopez Hernandez', 'LOHM900101AB1', '76000'
FROM comercios WHERE nombre_comercial = 'Antojitos La Esquina';

INSERT INTO horarios_comercio (comercio_id, dia_semana, hora_apertura, hora_cierre, cerrado)
SELECT c.id, d, '09:00', '18:00', FALSE
FROM comercios c CROSS JOIN generate_series(1,6) AS d
WHERE c.nombre_comercial = 'Antojitos La Esquina';

INSERT INTO categorias (comercio_id, nombre, marca, descripcion)
SELECT id, 'Antojitos', 'Casera', 'Alimentos preparados'
FROM comercios WHERE nombre_comercial = 'Antojitos La Esquina';

-- Productos de demostracion: dos con inventario y uno sin control de existencias.
INSERT INTO productos (
    comercio_id, categoria_id, codigo, nombre, descripcion, imagen_url,
    precio_venta, controla_inventario, existencia, existencia_minima, unidad_medida
)
SELECT c.id, cat.id, p.codigo, p.nombre, p.descripcion, NULL,
       p.precio, p.controla, p.existencia, p.minimo, 'pieza'
FROM comercios c
JOIN categorias cat ON cat.comercio_id = c.id AND cat.nombre = 'Antojitos'
CROSS JOIN (VALUES
    ('ANT-001','Quesadilla','Quesadilla de maiz',25.00,TRUE,20.000,5.000),
    ('ANT-002','Gordita','Gordita de maiz',22.00,TRUE,15.000,4.000),
    ('ANT-003','Agua fresca','Vaso de agua fresca',18.00,FALSE,0.000,0.000),
    ('ANT-004','Pieza unica de muestra','Producto con una sola pieza disponible',75.00,TRUE,1.000,0.000)
) AS p(codigo,nombre,descripcion,precio,controla,existencia,minimo)
WHERE c.nombre_comercial = 'Antojitos La Esquina';

-- Registrar la existencia inicial de los productos que controlan inventario.
INSERT INTO movimientos_inventario (
    comercio_id, producto_id, tipo_movimiento, cantidad,
    existencia_anterior, existencia_nueva, motivo
)
SELECT p.comercio_id, p.id, 'entrada', p.existencia, 0, p.existencia,
       'Existencia inicial de demostracion'
FROM productos p
JOIN comercios c ON c.id = p.comercio_id
WHERE c.nombre_comercial = 'Antojitos La Esquina'
  AND p.controla_inventario = TRUE
  AND p.existencia > 0;

INSERT INTO clientes (comercio_id, nombre, telefono, correo)
SELECT id, 'Cliente frecuente de prueba', '4420000001', 'cliente.demo@ambulante.test'
FROM comercios WHERE nombre_comercial = 'Antojitos La Esquina';

INSERT INTO jornadas_comercio (comercio_id, efectivo_inicial, notas)
SELECT id, 300.00, 'Jornada de demostracion abierta'
FROM comercios WHERE nombre_comercial = 'Antojitos La Esquina';

-- Venta pagada en efectivo.
INSERT INTO ventas (
    comercio_id, jornada_id, cliente_id, folio, estado,
    subtotal, descuento, total, pagada_en
)
SELECT c.id, j.id, cl.id, 'VTA-DEMO-001', 'pagada',
       50.00, 0.00, 50.00, NOW()
FROM comercios c
JOIN jornadas_comercio j ON j.comercio_id = c.id
LEFT JOIN clientes cl ON cl.comercio_id = c.id AND cl.telefono = '4420000001'
WHERE c.nombre_comercial = 'Antojitos La Esquina';

INSERT INTO detalle_venta (
    venta_id, comercio_id, producto_id, codigo_producto, nombre_producto,
    cantidad, precio_unitario, descuento, importe
)
SELECT v.id, v.comercio_id, p.id, p.codigo, p.nombre,
       2, 25.00, 0.00, 50.00
FROM ventas v
JOIN productos p ON p.comercio_id = v.comercio_id AND p.codigo = 'ANT-001'
WHERE v.folio = 'VTA-DEMO-001';

INSERT INTO pagos (
    comercio_id, venta_id, metodo_pago_id, monto, estado, confirmado_en, referencia
)
SELECT v.comercio_id, v.id, mp.id, 50.00, 'confirmado', NOW(), 'PAGO-DEMO-EFECTIVO'
FROM ventas v
JOIN metodos_pago mp ON mp.codigo = 'EFECTIVO'
WHERE v.folio = 'VTA-DEMO-001';

-- Movimiento de salida por la venta de dos quesadillas.
INSERT INTO movimientos_inventario (
    comercio_id, producto_id, tipo_movimiento, cantidad,
    existencia_anterior, existencia_nueva, motivo, referencia_tipo, referencia_id
)
SELECT p.comercio_id, p.id, 'venta', 2, 20, 18,
       'Venta de demostracion VTA-DEMO-001', 'venta', v.id
FROM productos p
JOIN ventas v ON v.comercio_id = p.comercio_id AND v.folio = 'VTA-DEMO-001'
WHERE p.codigo = 'ANT-001';

UPDATE productos p
SET existencia = 18, actualizado_en = NOW()
FROM comercios c
WHERE p.comercio_id = c.id
  AND c.nombre_comercial = 'Antojitos La Esquina'
  AND p.codigo = 'ANT-001';

-- Venta pendiente con CoDi: no se considera pagada hasta recibir confirmacion valida.
INSERT INTO ventas (comercio_id, jornada_id, folio, estado, subtotal, descuento, total)
SELECT c.id, j.id, 'VTA-DEMO-002', 'pendiente', 22.00, 0.00, 22.00
FROM comercios c
JOIN jornadas_comercio j ON j.comercio_id = c.id
WHERE c.nombre_comercial = 'Antojitos La Esquina';

INSERT INTO detalle_venta (
    venta_id, comercio_id, producto_id, codigo_producto, nombre_producto,
    cantidad, precio_unitario, descuento, importe
)
SELECT v.id, v.comercio_id, p.id, p.codigo, p.nombre,
       1, 22.00, 0.00, 22.00
FROM ventas v
JOIN productos p ON p.comercio_id = v.comercio_id AND p.codigo = 'ANT-002'
WHERE v.folio = 'VTA-DEMO-002';

INSERT INTO pagos (comercio_id, venta_id, metodo_pago_id, monto, estado, referencia)
SELECT v.id, v.comercio_id, mp.id, 22.00, 'pendiente', 'CODI-DEMO-PENDIENTE'
FROM ventas v
JOIN metodos_pago mp ON mp.codigo = 'CODI'
WHERE v.folio = 'VTA-DEMO-002';

COMMIT;

-- ================================================================
-- FIN DEL SCRIPT AMBULANTE v2.0
-- ================================================================
