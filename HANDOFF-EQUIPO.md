# Ambulante — Handoff y Estado Actual del Proyecto (Para Agentes del Equipo)

> **Última actualización:** 15 de diciembre de 2026 (~20:55 CDMX)  
> **Entrega del hackatón:** 15 de diciembre de 2026, 23:59 CDMX  
> **Rama principal activa y desplegada:** `main` (último commit de integración de código: `f1108f5`)

---

## 1. URLs en Producción y Acceso a Servicios

| Servicio | URL | Estado verificado | Cómo se despliega |
|---|---|---|---|
| **Frontend (Vercel)** | `https://amboolante.vercel.app/` | **HTTP 200 (activo)** *(el enlace anterior `ambulante-frontend.vercel.app` redirige `307`)* | **Automático desde GitHub (`main`)**, Root Directory `frontend/`. **NO necesitan loguearse en Vercel** para publicar cambios: basta hacer PR/merge (o push coordinado) a `main` y Vercel actualiza en ~15 s. |
| **Backend API (Railway)** | `https://api-production-9af50de6.up.railway.app` | **HTTP 200 (5/5 checks PASS)** | FastAPI + PostgreSQL en Railway (cuenta de Isaac). Ya está estable y conectado a **Pey** (`api.pey.mx`) y PostgreSQL. **NO necesitan loguearse en Railway** para trabajar en frontend. Si modifican algo dentro de `backend/`, avisen a Isaac para redesplegar en Railway. |
| **Docs OpenAPI (Swagger)** | `https://api-production-9af50de6.up.railway.app/docs` | Activo | Referencia viva de todos los endpoints. |
| **Healthcheck API** | `https://api-production-9af50de6.up.railway.app/health` | `status=ok`, `api_key=True`, `webhook_secret=True`, `database=postgresql` | — |

### Credenciales Demo (para pruebas en la app)
- **Correo:** `maria.demo@ambulante.test`
- **Contraseña:** `Ambulante2026!`
- **Comercio demo:** `Antojitos La Esquina`

### Regla crítica de seguridad
- **NUNCA** subir ni pegar `.env`, `PEY_API_KEY`, `PEY_WEBHOOK_SECRET`, contraseñas de Railway/Vercel ni archivos `.db` en el repositorio.
- **NUNCA** modificar la URL del webhook configurada en el panel de Pey (apunta al backend en Railway y ya pasó prueba real de cobro CoDi con `$0.01 MXN` y confirmación HMAC + SSE).

---

## 2. Estado de Ramas en GitHub (`isaaccapitanachi/Ambulante`)

| Rama | Estado | Qué hacer con ella |
|---|---|---|
| **`main`** | **FUENTE DE VERDAD ÚNICA.** Contiene backend completo (FastAPI + PostgreSQL + CoDi/Pey), esquema `BD/ambulante_postgresql.sql` y **todas las Vistas `01`–`34`** del frontend unificadas. | **Trabajen SIEMPRE partiendo de `origin/main`** (creen ramas cortas como `fix/...` o `polish/...` y hagan PR hacia `main`, o coordinen por WhatsApp antes de hacer push directo). |
| `origin/feat/integracion-frontend` (`ba2a43f`) | Ya fusionada en `main` (`f1108f5`). | Histórica — no trabajar aquí. |
| `origin/feat/vistas-17-23-vender-codi` (`e5dc340`) | Ya fusionada en `main`. | Histórica — no trabajar aquí. |
| `origin/chore/deploy-setup` (`39cacc3`) | Ya fusionada en `main`. | Histórica — no trabajar aquí. |
| `origin/feat/codi-payments` (`ef9a856`) | Ya fusionada en `main`. | Histórica — no trabajar aquí. |
| `origin/feat/design-app-vendedor` (**PR #1 abierto**) | **OBSOLETA (prototipo viejo con empleados y tema rosa).** | **NO FUSIONAR NUNCA.** Cerrar PR #1 sin merge. |
| `origin/feat/bienvenida-registro` / `origin/feat/interfaz-cliente` | Prototipos anteriores. | Ignorar / no fusionar. |

---

## 3. Reglas Estrictas de Arquitectura y Diseño (NO ROMPER)

1. **Stack Frontend (`frontend/`):**
   - **HTML5 + CSS3 + JavaScript nativo (ES Modules)**.
   - **PROHIBIDO** agregar `package.json`, `node_modules`, React, Vite, Tailwind o bundlers. Vercel sirve `frontend/` como sitio estático directo (`frontend/vercel.json`).
   - El frontend apunta por defecto a Railway en `frontend/js/config.js` (`DEFAULT_API_BASE_URL = "https://api-production-9af50de6.up.railway.app"`).
2. **Identidad Visual ("Estampa de Mercado: Papel y Tinta"):**
   - Usar siempre variables de `frontend/tokens.css`.
   - **CERO `box-shadow`** en toda la interfaz (separación por bordes nítidos, líneas y contraste).
   - **CERO etiquetas ovaladas / pill badges (`border-radius: 999px`)**.
3. **Modelo de Negocio (v2.0 — Dueño Único):**
   - **NO existen empleados**, invitaciones de equipo ni selector de vendedor. Todo lo opera un único dueño de puesto/negocio.
   - **CoDi** es el riel de pagos del Banco de México (**0% comisión**); **Pey** es el proveedor tecnológico que genera los QRs y envía los webhooks.
4. **Cobros CoDi reales:**
   - **NUNCA** simular ni forzar el estado `paid` desde el frontend o backend. La confirmación ocurre únicamente vía webhook firmado por Pey + SSE (`/api/payments/{id}/events`).

---

## 4. Mapa de Archivos Clave

```text
BD/
  ambulante_postgresql.sql        # Esquema PostgreSQL v2.0 (23 tablas en schema ambulante + seed demo)
backend/
  app/
    main.py                       # App FastAPI + endpoints CoDi/Pey + webhooks + SSE + montaje de routers
    config.py                     # Settings desde .env / Railway vars
    db.py / postgres_store.py     # Persistencia PostgreSQL + fallback
    pey.py / service.py           # Cliente API Pey + verificación firma HMAC webhook
    security.py                   # JWT + hashing contraseñas
    routers/
      auth.py                     # Registro, login, recuperación, seguridad
      business.py                 # Perfil negocio, datos fiscales, vinculación Pey, horario, notificaciones
      catalog.py                  # Productos, categorías, movimientos de inventario
      sales.py                    # Turnos, ventas efectivo/CoDi/mixto, historial, recibos, gráficas, corte de caja
  tests/                          # Pytest (test_payments_api.py, test_pey_webhook_signature.py, test_security_and_db.py)
deploy/
  verify_deploy.py                # Script de verificación automática de producción (API + DB + CORS + Webhook 401)
  DEPLOY.md                       # Guía de despliegue Railway/Vercel
frontend/
  index.html                      # Shell SPA + hojas de estilo + entrada ./js/app.js
  tokens.css                      # Tokens oficiales de color y tipografía
  styles.css                      # Estilos globales del panel y vistas 08-16
  css/
    auth-onboarding.css           # Estilos vistas 01-07d (onboarding, login, registro, recuperación, Pey)
    vistas-17-23.css              # Estilos POS Vender, Carrito, Modal Checkout CoDi/Efectivo/Mixto
    vistas-24-34.css              # Estilos Historial, Ventas/Gráficas, Corte, Horario, Seguridad, Ayuda
  js/
    config.js                     # DEFAULT_API_BASE_URL (Railway) y credenciales demo
    api.js                        # Cliente fetch nativo + JWT
    app.js                        # Router por hash, estado global, polling de conexión, sidebar, logout
    components/
      checkout-modal.js           # Modal de cobro (Efectivo / CoDi QR en vivo + SSE / Mixto / Sello PAGADO)
      product-quick-modal.js      # Modal rápido de producto
      toast.js                    # Notificaciones toast
    views/
      bienvenida.js               # 01 Bienvenida
      registro.js                 # 02 Registro
      login.js                    # 03 Login (incluye botón demo)
      recuperar.js                # 04 Recuperar contraseña
      mi-comercio.js              # 05-06 Perfil, Datos Fiscales y Seguridad
      vinculacion-pey.js          # 07-07d Vinculación Pey
      cobros-pagos.js             # 08-09b Cobros y pagos CoDi/Pey
      inventario.js               # 10-16 Inventario, categorías, stock y movimientos
      vender.js                   # 17-23 POS Vender + Carrito + Turno
      ventas.js                   # Ventas, métricas, gráficas, corte de caja y horario
      historial.js                # Historial de ventas, recibos y transacciones
      utilidades.js               # Ayuda, notificaciones y estado de conexión
  assets/                         # SVGs oficiales (isotipo, logos, cenefa-talavera, sello-pagado, textura)
  vercel.json                     # cleanUrls + headers de caché/seguridad
```

---

## 5. Scripts y Comandos Útiles

### A) Arrancar el frontend en local (apunta automáticamente al backend en Railway)
```bash
git checkout main
git pull origin main
python3 -m http.server 8080 --directory frontend
# Abrir: http://localhost:8080/
```
*(No necesitan correr el backend localmente para probar o corregir el frontend porque `frontend/js/config.js` ya apunta a `https://api-production-9af50de6.up.railway.app`.)*

### B) Verificar salud de producción (Backend Railway + CORS contra Vercel)
```bash
uv run --project backend python deploy/verify_deploy.py \
  https://api-production-9af50de6.up.railway.app \
  --origin https://amboolante.vercel.app
```
Debe terminar con **`5/5 [PASS]`** y `Resultado: OK — despliegue listo.`

### C) Correr tests unitarios del backend (si tocan `backend/`)
```bash
uv run --project backend pytest backend/tests
```

### D) Comprobar que no haya errores de sintaxis JS antes de subir cambios
```bash
for f in frontend/js/*.js frontend/js/*/*.js; do node --check "$f" || exit 1; done
```

### E) Flujo recomendado de Git para trabajar en paralelo sin pisarse
```bash
git fetch origin
git checkout -b fix/<tu-tarea> origin/main
# ... hacer cambios y probar en http://localhost:8080/ ...
git status
git add frontend/...   # NUNCA agregar .env ni archivos .db
git commit -m "fix(frontend): descripcion breve"
git push -u origin fix/<tu-tarea>
# Abrir PR a main en GitHub (o avisar en el grupo antes de mergear).
# En ~15s tras el merge a main, Vercel actualiza https://amboolante.vercel.app/
```

---

## 6. Pendientes Conocidos y Lista de Pruebas Antes de Entregar (Prioridad Alta → Baja)

### Prioridad 1 — Bugs visuales detectados (rápidos de arreglar)
1. **Parpadeo breve del sidebar al abrir la app sin sesión (reportado en el grupo):**
   - **Causa:** En `frontend/index.html` (`<body class="bg-papel">`), el `.app-shell` y `.sidebar` ("Conectando… / Sin sesión") se pintan una fracción de segundo antes de que `js/app.js` cargue y agregue la clase `is-public-route` al `<body>` para `#bienvenida` / `#login` / `#registro`.
   - **Solución limpia:** Agregar un mini `<script>` síncrono al inicio de `<body>` (o en `<head>`) que revise si no hay token en `localStorage.getItem("ambulante_auth_token")` o si el hash es público (`#bienvenida`, `#login`, `#registro`, `#recuperar`, o vacío) y aplique `document.body.classList.add("is-public-route")` antes del primer pintado (o esconder `.app-shell` hasta que `app.js` quite una clase `is-booting`).
2. **Salto de línea en botón `← Inicio` en escritorio (`>= 960px`) en `#login` y `#registro`:**
   - **Archivo:** `frontend/css/auth-onboarding.css` (alrededor de las líneas `772–778`, dentro de `@media (min-width: 960px)`).
   - **Causa:** `.ob-auth-rail` tiene `width: 220px; align-items: flex-start;` pero hereda `flex-direction: row` en vez de `flex-direction: column; gap: 14px;`, haciendo que `← Inicio` se parta en dos líneas al lado de `AMBULANTE`.

### Prioridad 2 — Pruebas interactivas E2E en `https://amboolante.vercel.app/`
Probar de punta a punta en escritorio y móvil (`390px`), revisando consola (0 errores) y pestaña Network (0 respuestas 4xx/5xx inesperadas):
- [ ] **Onboarding y Auth:** `#bienvenida` → `#registro` (crear cuenta nueva de prueba) → `#login` (o botón demo `maria.demo@ambulante.test` / `Ambulante2026!`) → `#recuperar` → cerrar sesión con `#btn-auth-action`.
- [ ] **Mi comercio y Datos Fiscales:** guardar cambios en perfil, datos fiscales (`#datos-fiscales`), seguridad (`#seguridad`) y verificar que persistan al recargar (`F5`).
- [ ] **Vinculación Pey / Cobros y pagos:** navegar `#cobros-pagos` → `#vinculacion-pey`, revisar estado de conexión con Pey y lista de cobros.
- [ ] **Inventario:** crear un producto nuevo, editar precio/categoría, ajustar stock (entrada/salida) y comprobar que aparezca en el historial de movimientos y en el POS `#vender`.
- [ ] **Vender (POS) + Carrito + Turno:** abrir turno si está cerrado, sumar productos al carrito, probar monto libre, cobrar una venta en **Efectivo** y verificar cambio/ticket.
- [ ] **Cobro CoDi real (End-to-End):** generar un cobro CoDi de `$0.01 MXN` (o monto real pequeño), escanear/pagar desde app bancaria, verificar llegada automática del sello **`PAGADO`** sin recargar la página.
- [ ] **Ventas, Historial y Corte de caja:** verificar que las ventas nuevas aparezcan en `#historial` (con recibo descargable/visible), en las gráficas de `#ventas` y en el **Corte de caja**.

### Prioridad 3 — Limpieza final para jueces del hackatón
- [ ] Completar `README.md` en la raíz (hoy solo contiene `# Ambulante`) con: descripción del proyecto, arquitectura, capturas/URLs en vivo (`https://amboolante.vercel.app/` y API docs), credenciales demo y cómo correr localmente.
- [ ] Cerrar sin fusionar el **PR #1** (`feat/design-app-vendedor`) en GitHub.
- [ ] Opcional: eliminar archivos temporales que ya cumplieron su función (`feat-frontend de la app.patch`, `PARA-AGENTE-EMI.md`) y actualizar el default en `deploy/verify_deploy.py` a `https://amboolante.vercel.app`.
- [ ] **Al finalizar todo (Isaac en Railway):** cambiar `ALLOWED_ORIGINS` de `*` a `https://amboolante.vercel.app` (o incluir `http://localhost:8080` si quieren seguir probando en local).
