# Instrucciones para el Agente de Emi — Integración y Despliegue en Vercel (`Ambulante`)

> **Lee este documento completo antes de tocar cualquier archivo.**  
> Aquí tienes todo el contexto actualizado de producción, el contrato exacto de la API en Railway y las reglas para integrar las pantallas de Emi sin romper el despliegue automático en Vercel.

---

## 1. Infraestructura ya desplegada en producción (NO crear proyectos nuevos)

Todo el backend, la base de datos y el pipeline de Vercel **ya están funcionando en vivo**:

- **Frontend en Vercel (auto-deploy desde rama `main`, Root Directory = `frontend/`):**  
  `https://ambulante-frontend.vercel.app/`
- **Backend FastAPI en Railway (47 rutas REST + CoDi + SSE):**  
  `https://api-production-9af50de6.up.railway.app`
- **Documentación interactiva Swagger:**  
  `https://api-production-9af50de6.up.railway.app/docs`
- **Base de datos PostgreSQL v2.0 (23 tablas en esquema `ambulante`):**  
  Ya desplegada y conectada en Railway desde [BD/ambulante_postgresql.sql](./BD/ambulante_postgresql.sql).
- **Cuenta demo sembrada en PostgreSQL para pruebas y jurado:**
  - **Correo:** `maria.demo@ambulante.test`
  - **Contraseña:** `Ambulante2026!`
  - **Comercio:** *Antojitos La Esquina* (con categoría, 4 productos y movimientos de ejemplo)

### Sobre el despliegue en Vercel (Emi NO necesita contraseñas ni claves)
- Vercel ya está enlazado al repositorio `https://github.com/isaaccapitanachi/Ambulante` sirviendo la carpeta `frontend/` con el preset **`Other`** (HTML5 + CSS3 + ES Modules nativos, sin compiladores ni `package.json`).
- Para desplegar tus cambios en Vercel solo debes:
  1. Trabajar en una rama nueva creada desde `origin/main`.
  2. Hacer `git push` de tu rama a GitHub y abrir un **Pull Request hacia `main`**.
  3. En cuanto Isaac revise y fusione tu PR en `main`, Vercel actualiza `https://ambulante-frontend.vercel.app/` automáticamente en ~15 segundos.

---

## 2. Qué ya existe hoy en `main` (`frontend/`) vs. qué traes de Emi (`01`–`16`)

Emi avanzó localmente hasta la vista `16-movimientos-de-inventario`. Mientras tanto, en `main` ya se dejó montada la base oficial de `frontend/` conectada a PostgreSQL y las pantallas **`08` a `16` ya operan en vivo contra Railway**.

### Lo que ya vive en `main` dentro de `frontend/`:
- `frontend/index.html` — Shell SPA responsive (cenefa talavera, sidebar + barra móvil inferior + contenedores `#modal-root` y `#toast-root`).
- `frontend/vercel.json` — Configuración de cabeceras y despliegue estático en Vercel.
- `frontend/tokens.css` — Variables oficiales de color, tipografía y superficie (*Estampa de Mercado · Papel y Tinta*).
- `frontend/styles.css` — Hoja de estilos principal (adaptada a `tokens.css`, cero `box-shadow`, cero badges ovalados `999px`).
- `frontend/assets/*.svg` — Los 9 SVGs oficiales del proyecto.
- `frontend/js/config.js` — URL de producción (`https://api-production-9af50de6.up.railway.app`) y claves de `localStorage`.
- `frontend/js/api.js` — Cliente HTTP `fetch` nativo con manejo de Bearer token (`ambulante_auth_token`).
- `frontend/js/app.js` — Router por hash, verificación en vivo de `/health`, notificaciones y puerta de login demo.
- `frontend/js/views/cobros-pagos.js` — **Vistas `08`, `09` y `09b` conectadas a PostgreSQL** (Efectivo/CoDi/Pey, modales reales de datos fiscales, CLABE enmascarada, autorización Pey y prueba de conexión).
- `frontend/js/views/inventario.js` — **Vistas `10`, `11`, `11b`, `12`, `14a`, `14b`, `15` y `16` conectadas a PostgreSQL** (KPIs reales, búsqueda/filtros, alta/edición con y sin control de existencias, categorías, entrada/ajuste físico con vista previa y exportación real a CSV).
- `frontend/js/components/product-quick-modal.js` — **Vista `13` (modal reutilizable Detalle rápido del producto)**.
- `frontend/js/components/toast.js` — Sistema global de notificaciones toast.

### Cómo integrar el trabajo de Emi (`01`–`16`) sin perder nada ni duplicar trabajo
1. **Arranca desde `origin/main`** (nunca desde ramas anteriores ni borres `backend/`, `BD/`, `design/` o `deploy/`):
   ```bash
   git fetch origin
   git checkout -b feat/integracion-frontend origin/main
   ```
2. **Vistas `01` a `07d` (LO QUE FALTA EN `main` — Prioridad #1):**
   - Integra tus pantallas de:
     - `01`: Bienvenida
     - `02a` / `02b`: Registro de comerciante + Aviso de privacidad
     - `03`: Inicio de sesión
     - `04a` / `04b`: Recuperar acceso + confirmación
     - `05`: Perfil del comerciante (`Mi comercio`)
     - `06`: Datos fiscales
     - `07a` / `07b` / `07c` / `07d`: Asistente de vinculación Pey (requisitos, términos, autorización/CLABE, resultado)
   - Conéctalas todas al backend real de Railway usando `frontend/js/api.js` (contrato completo en la Sección 3).
   - Reemplaza `renderAuthGate()` de `frontend/js/app.js` para que si no hay sesión (`!getAuthToken()`), arranque en `#bienvenida` / `#login` / `#registro`, y al autenticarse redirija a `#inventario` o `#cobros-pagos`.
3. **Vistas `08` a `16` (Cobros y pagos + Inventario):**
   - **Recomendación:** **conserva `cobros-pagos.js` (`08`–`09b`), `inventario.js` (`10`–`16`) y `product-quick-modal.js` (`13`) que ya están en `main`**, porque ya están probados contra PostgreSQL en Railway, exportan CSV, calculan KPIs reales y se conectan directo con el descuento automático de stock cuando cae un pago CoDi.
   - Si decides usar tus propias vistas visuales para `08`–`16`, es **obligatorio** que:
     1. Sus datos vengan 100% de la API en Railway (cero arrays mock o `localStorage` como base de datos).
     2. Mantengas exportado/disponible el modal reutilizable de **Vista `13` (Detalle rápido)** para el módulo **Vender** (`17`–`23`).

---

## 3. Contrato exacto de la API en Railway (`https://api-production-9af50de6.up.railway.app`)

Todas las rutas protegidas requieren cabecera:
`Authorization: Bearer <token>` (guardado en `localStorage` bajo la llave **`ambulante_auth_token`** usando `setAuthToken()` / `apiRequest()` de `frontend/js/api.js`).

### A. Acceso y Seguridad (`01`–`04`, `31`)
| Vista | Método y ruta | Body JSON requerido / respuesta clave |
|---|---|---|
| Registro | `POST /api/auth/register` | `{ nombre, apellido_paterno, apellido_materno?, correo, telefono?, password (min 6), nombre_comercial, giro?, descripcion? }` → `201` `{ token, expires_at, user, business, active_shift, unread_notifications }` |
| Login | `POST /api/auth/login` | `{ correo, password, dispositivo? }` → `200` `{ token, expires_at, user, business, active_shift, unread_notifications }` |
| Sesión actual | `GET /api/auth/me` | `200` `{ user, business, active_shift, unread_notifications }` |
| Cerrar sesión | `POST /api/auth/logout` | `200` `{ ok: true }` |
| Olvidé contraseña | `POST /api/auth/forgot-password` | `{ correo }` → `200` `{ ok: true, message, demo_recovery_token? }` *(devuelve `demo_recovery_token` para completar el flujo sin SMTP)* |
| Restablecer clave | `POST /api/auth/reset-password` | `{ token, new_password (min 6) }` → `200` `{ ok: true }` |
| Cambiar contraseña | `PUT /api/auth/change-password` | `{ current_password, new_password, revoke_other_sessions? }` → `200` `{ ok: true }` |
| Sesiones activas | `GET /api/auth/sessions` y `DELETE /api/auth/sessions/{session_id}` | Lista y revoca sesiones activas |

### B. Perfil, Datos Fiscales, Horarios y Vinculación Pey (`05`–`09`, `27`, `32`)
| Vista | Método y ruta | Detalle |
|---|---|---|
| Perfil (`05`) | `GET /api/business/profile` | Devuelve `{ user, business }` |
| Editar perfil (`05`) | `PUT /api/business/profile` | Campos opcionales: `{ nombre, apellido_paterno, apellido_materno, telefono_usuario, nombre_comercial, descripcion, giro, telefono_comercio, correo_contacto, logotipo_url }` |
| Datos fiscales (`06`) | `GET /api/business/fiscal` · `PUT /api/business/fiscal` | `{ tipo_persona: "fisica" \| "moral", nombre_legal, rfc?, codigo_postal?, regimen_fiscal? }` |
| Horarios (`27`) | `GET /api/business/schedule` · `PUT /api/business/schedule` | `{ horarios: [{ dia_semana (0-6), hora_apertura ("HH:MM"), hora_cierre ("HH:MM"), cerrado }] }` |
| Estado Pagos / Pey (`07`, `08`, `09`) | `GET /api/business/payment-setup` | Devuelve `pey_platform_ready`, `codi_enabled`, `proveedores`, `metodos_pago`, `cuentas_bancarias`, `integraciones`, `autorizaciones` |
| Cuenta bancaria (`07c`) | `PUT /api/business/payment-setup/bank-account` | `{ banco, titular, clabe (18 dígitos numéricos), proveedor_cuenta_id? }` *(enmascara la CLABE antes de guardar)* |
| Autorizar Pey (`07b–07d`) | `POST /api/business/payment-setup/authorize` | `{ version_terminos?, aceptado: true, identificador_comercio?, evidencia? }` |
| Notificaciones (`32`) | `GET /api/notifications` · `PATCH /api/notifications/{id}/read` · `POST /api/notifications/read-all` | Lista y marca leídas las notificaciones del comercio |

### C. Catálogo e Inventario (`10`–`16`) — *Ya conectados en `frontend/js/views/inventario.js`*
- `GET /api/inventory/summary`
- `GET /api/categories`, `POST /api/categories`, `PUT /api/categories/{id}`, `PATCH /api/categories/{id}/status`
- `GET /api/products` (`search`, `category_id`, `activo`, `low_stock`, `controla_inventario`), `GET /api/products/{id}`, `POST /api/products`, `PUT /api/products/{id}`, `PATCH /api/products/{id}/status`, `DELETE /api/products/{id}`
- `POST /api/products/{id}/movements` (`tipo_movimiento: "entrada" | "salida" | "ajuste"`, `cantidad`, `motivo?` — en `ajuste`, `cantidad` es la **existencia final contada**)
- `GET /api/inventory/movements` (`product_id`, `tipo_movimiento`, `limit`)

### D. Siguiente bloque (si continúan con Ventas, Cobro CoDi y Corte de caja: `17`–`30`)
- **Jornadas / Turno:** `GET /api/shifts/current`, `POST /api/shifts/open`, `GET /api/shifts/preview-close`, `POST /api/shifts/close`, `GET /api/shifts/history`, `GET /api/shifts/cortes/{corte_id}`
- **Crear venta (Efectivo / CoDi / Mixto):** `POST /api/sales`
  ```json
  {
    "items": [{ "producto_id": 1, "cantidad": 2 }],
    "payments": [
      { "metodo": "EFECTIVO", "monto": "20.00" },
      { "metodo": "CODI", "monto": "30.00" }
    ],
    "codi_concept": "Venta Antojitos"
  }
  ```
  - Si incluye `"CODI"`, devuelve `codi_payment` (con `qr_image_data_url`, `qr_string`, `expires_at`, `payment_id`) y `sse_url` (`/api/payments/{payment_id}/events`).
  - **Escuchar confirmación real en tiempo real:** `new EventSource(`${API_BASE}/api/payments/${payment_id}/events`)` escuchando el evento `status` (`status === "paid"` o `"expired"`). Al llegar el webhook verificado de Pey al servidor, PostgreSQL marca la venta `pagada` y **descuenta automáticamente el inventario**.
- **Historial / Reportes:** `GET /api/sales`, `GET /api/sales/{id}`, `POST /api/sales/{id}/cancel`, `GET /api/transactions`, `GET /api/reports/daily`, `GET /api/health`

---

## 4. Reglas no negociables (para pasar la rúbrica y evitar conflictos)

1. **Stack estricto:** HTML5 + CSS3 + JavaScript nativo (ES Modules). Prohibido agregar `package.json`, React, Vite o bundlers.
2. **NO modificar ni eliminar:**
   - `frontend/vercel.json`, `frontend/tokens.css`, `frontend/assets/*`, `frontend/js/config.js`
   - `backend/`, `BD/`, `design/`, `deploy/`
3. **Aislamiento de CSS y rutas:**
   - Pon tus estilos nuevos en un archivo aparte (ej. `frontend/css/auth-onboarding.css`) y cárgalo en `frontend/index.html`, sin sobrescribir `frontend/styles.css`.
   - Mantén el mismo diseño editorial (*Estampa de Mercado* en `tokens.css`): **cero `box-shadow`** y **cero badges ovalados `border-radius: 999px`**.
4. **Regla de negocio v2.0:** El propietario del puesto es el **único** usuario operativo. **No** incluyas pantallas ni campos de «Tu equipo», empleados o «¿Quién vende?». CoDi es el método de pago y Pey el proveedor.
5. **Regla CoDi:** Prohibido agregar botones falsos de «Simular pago» o marcar cobros CoDi como pagados manualmente desde el frontend.
6. **Prueba local antes de hacer push:**
   ```bash
   cd frontend
   python3 -m http.server 5173
   ```
   Abre `http://localhost:5173`, verifica registro/login, vinculación y navegación hacia `Inventario` y `Cobros y pagos` con `0` errores en consola, y revisa vista móvil (`390px`) sin desbordamiento horizontal.

---

## 5. Cómo entregar para que salga en `https://ambulante-frontend.vercel.app/`

```bash
git status
git add frontend/
git commit -m "feat(frontend): integrate vistas 01-07d with live Railway PostgreSQL API"
git push -u origin feat/integracion-frontend
```
Después abre un **Pull Request hacia `main`** en `https://github.com/isaaccapitanachi/Ambulante`. Cuando Isaac lo apruebe y fusione, Vercel publicará todo junto automáticamente en **`https://ambulante-frontend.vercel.app/`**.
