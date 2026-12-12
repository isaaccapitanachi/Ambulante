# Contexto del Proyecto — Ambulante (Para Equipo QRiosos y sus Agentes de IA)

> **Cómo usar este archivo:** Pásalo como contexto inicial a tu agente de IA (Antigravity, Claude Code, Cursor, Codex, etc.) antes de empezar a programar tu módulo. Contiene la idea cerrada, el estado real del código al día de hoy, las reglas técnicas innegociables y los contratos exactos para conectarte con el backend de cobros CoDi que ya está funcionando en producción.

**Última actualización:** Sábado 12 de diciembre de 2026  
**Repositorio público:** `https://github.com/isaaccapitanachi/Ambulante`  
**Rama con avance actual:** `feat/codi-payments`  
**Cierre oficial del Hackatón México 2026:** Martes 15 de diciembre de 2026, 23:59 hora CDMX *(meta del equipo: subir entrega completa el lunes 14)*.

---

## 1. Qué es Ambulante (idea cerrada, no reabrir)

**Ambulante** es una **web app mobile-first** para vendedores ambulantes y comercio informal en México:

1. El vendedor da de alta sus productos con **nombre, precio y existencias**.
2. Al vender, selecciona los productos y la app calcula el total exacto.
3. Al confirmar, el backend genera un **código QR de cobro CoDi real** usando la **API de producción de pey** (`https://api.pey.mx/codi/qr`).
4. El cliente escanea el QR con su app bancaria y autoriza el pago vía SPEI: **sin comisiones** (a diferencia de terminales como Clip o Mercado Pago) y al instante directo a la cuenta del vendedor.
5. **pey** notifica el pago mediante **webhook firmado (Standard Webhooks)**.
6. **Únicamente cuando el webhook verificado confirma el pago**, la venta se marca **Pagada** en tiempo real, entra al **registro de ventas del día** y **descuenta el inventario automáticamente**.

### Por qué este enfoque gana la rúbrica
- **Uso de CoDi + API de pey (30%)** + **Impacto y relevancia (25%)** = **55% de la calificación**.
- **Ejecución técnica (15%)**, **Experiencia y diseño (15%)**, **Originalidad (15%)**.
- Diferencial real: cero comisiones + registro automático de ventas e inventario para negocios que hoy solo manejan efectivo.

---

## 2. Estado actual del proyecto (en qué vamos)

### Ya está hecho y verificado
Isaac construyó y probó el núcleo de cobros CoDi en `backend/` **y** el sistema completo de identidad visual en `design/`:

- **Integración real con `https://api.pey.mx` (`backend/app/pey.py`):**
  - Generación de QR CoDi (`POST /codi/qr`) con `amount`, `concept` (≤40 chars), `expiration` (≥360 s), `numRef` (1–7 dígitos), `generateImage=true` y `metadata`.
  - Helpers adicionales para consultar transacciones (`/transaction/{id}`, `/transaction/codi/qr/{id}`) y estado de cuenta bancaria (`/bank-account/{id}`).
- **Verificación estricta de webhooks (`backend/app/pey.py`):**
  - Implementa **Standard Webhooks**: lee el cuerpo crudo, decodifica `PEY_WEBHOOK_SECRET` en base64 (con o sin prefijo `whsec_`), verifica HMAC-SHA256 sobre `{webhook-id}.{webhook-timestamp}.{raw_body}` en tiempo constante, rechaza timestamps con >5 minutos de diferencia (anti-replay) y responde **HTTP 401** si la firma falla.
- **Ciclo de vida del cobro e idempotencia (`backend/app/service.py` y `backend/app/store.py`):**
  - Estados: `pending`, `paid`, `expired`, `failed`.
  - Deduplicación de webhooks duplicados (por `webhook-id` y transición atómica del cobro).
  - Validación de que el monto reportado por el webhook coincida con el monto del cobro.
  - Expiración automática de QRs vencidos (un QR expirado nunca registra venta).
  - **Stream SSE en tiempo real** (`/api/payments/{payment_id}/events`) para que el frontend marque **Pagada** sin recargar la pantalla.
  - **Almacenamiento temporal SQLite** (`SQLitePaymentStore`) detrás de una interfaz limpia (`PaymentStore`) lista para conectar la base de datos definitiva.
- **Prueba real en producción completada con éxito:**
  - Ya se probó de extremo a extremo contra la API real de pey con un cobro real de **$0.01 MXN**: se generó el QR real de Banxico, se escaneó y pagó desde una app bancaria, llegó el webhook real de pey (`POST /api/webhooks/pey -> 200 OK`), pasó la verificación criptográfica y el cobro cambió automáticamente de `pending` a **`paid`** con `transaction_id`, `webhook_id` y `paid_at`.
- **Pruebas automatizadas:** 20 tests en `pytest` pasando (firma válida/inválida/alterada, anti-replay, flujo completo, webhooks duplicados, monto distinto, expiración, validaciones y SSE).
- **Identidad visual, assets y prototipo UI listos (`design/`):**
  - Sistema visual completo («Estampa de Mercado · FinTech de Papel y Tinta») inspirado en gráfica popular mexicana, optimizado para lectura bajo el sol en celular.
  - 5 versiones vectoriales del logo en SVG (`primary`, `stacked`, `arched`, `wordmark`, `isotipo`) + sello `PAGADO`, cenefa talavera, estrella y textura de papel en `design/assets/`.
  - Tokens CSS listos para importar (`design/tokens.css`), manual visual (`design/BRAND-GUIDELINES.md`) y prototipo móvil interactivo (`design/brand-board.html`).

### Qué falta por construir (Sábado 12 – Domingo 13)
1. **Base de datos definitiva + módulo de productos, inventario y ventas:**
   - Tablas y endpoints CRUD de productos (nombre, precio, stock).
   - Conectar `PaymentStore` y el hook `on_payment_confirmed` para que, al confirmarse un cobro por webhook, se registre la venta definitiva y se descuenten las existencias de cada producto vendido.
   - Endpoint de corte / ventas del día (lista de ventas pagadas + total vendido del día).
2. **Frontend móvil del vendedor (`frontend/`):**
   - Catálogo de productos (alta y edición rápida).
   - Pantalla de venta (seleccionar productos, ver total, generar QR CoDi, mostrar el QR en pantalla con estado en vivo vía SSE/polling hasta que pase a **Pagada** o **Expirado**).
   - Panel de registro: ventas del día, total vendido y existencias actuales.
3. **Integración y despliegue público en producción:**
   - Unir las ramas en `main`, desplegar backend (HTTPS permanente para el webhook de pey) y frontend público (sin invitación ni login bloqueante para el jurado, o con credenciales de prueba claras).
   - Actualizar la URL del webhook en `https://pey.build/portal` apuntando al dominio público definitivo.
4. **Pruebas de casos borde + video demo (≤3 min) + entrega en el portal:**
   - Probar en producción ($0.01 MXN) el flujo completo con frontend + BD + descuento de stock + QR expirado.
   - Grabar video demo abriendo con un cobro real en los primeros 30 segundos.
   - Subir entrega completa el **lunes 14** (editable hasta el martes 15 a las 23:59 CDMX).

---

## 3. Reglas técnicas innegociables (para todos los agentes de IA)

1. **Nunca marcar una venta como pagada manualmente:** El frontend **no** debe tener un botón "Marcar como pagada" ni un endpoint que marque `paid` sin webhook. Solo `POST /api/webhooks/pey` verificado puede pasar un cobro a `paid` y descontar inventario.
2. **Nunca desactivar la verificación de firma del webhook:** Mantener intacta la verificación Standard Webhooks en `backend/app/pey.py` (debe responder `401` ante firma inválida o timestamp vencido).
3. **Nunca subir secretos ni datos locales a Git:** El repositorio es **público**. Jamás hacer commit de `.env`, `PEY_API_KEY`, `PEY_WEBHOOK_SECRET`, contraseñas de BD ni archivos `.db`. Usar siempre variables de entorno y `.env.example`.
4. **Alcance estricto del MVP (qué NO construir):**
   - No hacer app nativa (es web app que corre en el navegador del celular).
   - No construir facturación CFDI, reportes/analíticas complejas ni multi-vendedor con roles/permisos elaborados.
5. **Flujo de trabajo en Git:**
   - Cada área trabaja en su propia rama (por ejemplo `feat/database`, `feat/frontend`, `feat/deploy`) saliendo de `feat/codi-payments` o `main` según se integren, para evitar conflictos.
   - Estructura esperada del repositorio:
     ```text
     Ambulante/
     ├── backend/              # FastAPI + integración pey + modelos/BD
     ├── design/               # Identidad visual, tokens.css, assets SVG y brand-board.html
     ├── frontend/             # Web app móvil del vendedor (por construir)
     └── CONTEXTO-EQUIPO.md    # Este documento de contexto
     ```

---

## 4. Contrato exacto para el módulo de Base de Datos

El backend de cobros ya está desacoplado en `backend/app/store.py` y `backend/app/service.py` para que puedas conectar la base de datos definitiva (Postgres / Supabase / Neon / SQLAlchemy / SQLite compartido) **sin modificar `backend/app/pey.py`**.

### Puntos de integración ya listos
1. **Interfaz `PaymentStore` (`backend/app/store.py`):**
   Implementa estos métodos contra tu BD (puedes usar `SQLitePaymentStore` como referencia exacta):
   - `save_payment(payment: PaymentRecord) -> PaymentRecord`
   - `get_payment(payment_id: str) -> PaymentRecord | None`
   - `get_payment_by_codi_qr_id(codi_qr_id: str) -> PaymentRecord | None`
   - `list_payments(status: PaymentStatus | None = None, limit: int = 100) -> list[PaymentRecord]`
   - `mark_payment_expired(payment_id: str) -> PaymentRecord | None`
   - `confirm_payment(payment_id: str, *, transaction_id: str, webhook_id: str, paid_at: datetime) -> tuple[PaymentRecord | None, bool]`  
     *(Importante: debe ser atómica e idempotente; el booleano `newly_confirmed` solo debe ser `True` la primera vez que pasa a `paid`.)*
   - `has_processed_webhook(webhook_id: str) -> bool`
   - `record_processed_webhook(*, webhook_id, event_type, codi_qr_id, transaction_id, raw_payload) -> bool`

2. **Hook `on_payment_confirmed` (`backend/app/main.py` y `backend/app/service.py`):**
   Al construir la app con `create_app(store=mi_store, on_payment_confirmed=[registrar_venta_y_descontar_stock])`:
   - El hook se ejecuta **solo una vez** cuando un webhook verificado confirma el pago.
   - Recibe un `PaymentRecord` con:
     - `payment_id`, `sale_id`, `codi_qr_id`, `transaction_id`, `amount`, `paid_at`
     - `items`: lista de `SaleItem(product_id, name, quantity, unit_price)` para descontar el inventario de cada producto vendido.

3. **Entidades y endpoints sugeridos para completar el backend:**
   - **Productos:** `id`, `name`, `price` (MXN), `stock` (entero ≥ 0), `active`, `created_at`, `updated_at`.
     - `GET /api/products`
     - `POST /api/products`
     - `PATCH /api/products/{product_id}` (editar precio, nombre o existencias)
     - `DELETE /api/products/{product_id}` (o desactivar)
   - **Ventas del día / resumen:**
     - `GET /api/sales/today` → ventas confirmadas del día (hora CDMX `America/Mexico_City`), conteo de ventas y `total_sold`.
   - *(Opcional recomendable)* Al crear un cobro con `items`, validar que haya stock suficiente antes de generar el QR, y descontar el stock **solo** dentro de `on_payment_confirmed` cuando llegue el pago confirmado.

---

## 5. Contrato exacto para el módulo de Frontend

El backend actual (`backend/app/main.py`) ya expone estos endpoints listos para consumir (con CORS habilitado y Swagger interactivo en `/docs`):

### Endpoints de cobros CoDi ya disponibles
| Método | Ruta | Qué hace |
|---|---|---|
| `GET` | `/health` | Verifica estado del servidor y si las credenciales de pey están cargadas |
| `POST` | `/api/payments/codi` | Crea un cobro CoDi real en pey y devuelve el QR listo para mostrar |
| `GET` | `/api/payments/{payment_id}` | Consulta el estado actual (`pending`, `paid`, `expired`) |
| `GET` | `/api/payments/{payment_id}/events` | **SSE en tiempo real**: emite `event: status` al instante cuando llega el webhook |
| `GET` | `/api/payments?status=paid` | Lista los cobros (se puede filtrar por `paid`, `pending`, `expired`) |

### Ejemplo: Crear cobro CoDi (`POST /api/payments/codi`)
Se puede enviar `items` (recomendado: el backend calcula automáticamente el total exacto y valida que no supere el límite CoDi de $8,000 MXN) o solo `amount`:

```json
{
  "concept": "2 tacos pastor + agua",
  "expiration_seconds": 600,
  "items": [
    { "product_id": "p1", "name": "Taco pastor", "quantity": 2, "unit_price": "18.50" },
    { "product_id": "p2", "name": "Agua horchata", "quantity": 1, "unit_price": "20.00" }
  ]
}
```

Respuesta (`201 Created`):
```json
{
  "payment_id": "pay_...",
  "sale_id": "sale_...",
  "codi_qr_id": "35623ba68b",
  "num_ref": "6963392",
  "amount": "57.00",
  "currency": "MXN",
  "concept": "2 tacos pastor + agua",
  "status": "pending",
  "qr_string": "{...}",
  "qr_image": "<png base64>",
  "qr_image_data_url": "data:image/png;base64,...",
  "items": [...],
  "created_at": "2026-12-11T23:29:14Z",
  "expires_at": "2026-12-11T23:39:14Z",
  "paid_at": null
}
```

> **Tip UI:** Puedes mostrar el QR directamente con `<img src={payment.qr_image_data_url} alt="QR CoDi" />`.

### Escuchar confirmación en tiempo real (sin recargar)
```js
const es = new EventSource(`${API_BASE_URL}/api/payments/${payment.payment_id}/events`);
es.addEventListener("status", (event) => {
  const updated = JSON.parse(event.data);
  if (updated.status === "paid") {
    // Mostrar pantalla de éxito "Venta pagada" + actualizar ventas e inventario
    es.close();
  } else if (updated.status === "expired") {
    // Mostrar "QR expirado, no se registró la venta" + botón para generar uno nuevo
    es.close();
  }
});
```
*(Si por algún proxy prefieres respaldo, también puedes hacer polling a `GET /api/payments/{payment_id}` cada 2 segundos.)*

### Pantallas clave del MVP (mobile-first)
1. **Vender (pantalla principal):** catálogo con tarjetas tipo etiqueta para sumar/restar productos al carrito, total visible y botón principal **"Cobrar $XX.XX con CoDi"**.
2. **Modal/vista de cobro CoDi:** monto grande, QR sobre **fondo `#FFFFFF` puro** (`.qr-quiet-zone`), cuenta regresiva usando `expires_at`, fila punteada «ESPERANDO PAGO» y transición automática sin recargar mostrando el sello `design/assets/sello-pagado.svg` al recibir `paid` por SSE.
3. **Productos / Inventario:** alta y edición rápida de nombre, precio y existencias (incluyendo un producto de prueba de $0.01 MXN para el jurado y la demo).
4. **Ventas del día:** tarjeta resumen verde nopal con total vendido hoy + `$0.00 comisión` + lista de ventas confirmadas y alertas de stock bajo.

---

## 6. Identidad Visual, Design Guidelines y Prototipo (`design/`)

Antes de escribir CSS o componentes de frontend, **lee `design/BRAND-GUIDELINES.md` y abre `design/brand-board.html`** para ver exactamente cómo luce toda la app:

### Qué incluye `design/`
- **`design/brand-board.html`** — Tablero visual y **prototipo interactivo de las 3 pantallas móviles (375px)**. Para verlo localmente en tu navegador (los SVG requieren servir por HTTP, no abrir con `file://`):
  ```bash
  cd Ambulante/design
  python3 -m http.server 8765
  # Abrir http://localhost:8765/brand-board.html
  ```
- **`design/BRAND-GUIDELINES.md`** — Manual completo con paleta, tipografía (`Fraunces`, `DM Sans`, `IBM Plex Mono`), anatomía de pantallas y tono de voz.
- **`design/tokens.css`** — Variables CSS y clases reutilizables (`.bg-papel`, `.card-etiqueta`, `.btn-cobrar`, `.ticket-codi`, `.qr-quiet-zone`, `.cenefa-talavera`, `.marca-subrayado`, `.alerta-marcador`, `.animate-stamp`) listas para importar directo en `frontend/`.
- **`design/assets/`** — Todos los SVGs vectoriales listos para usar:
  - `logo-ambulante-primary.svg` (horizontal para navbar/desktop)
  - `logo-ambulante-stacked.svg` (apilado centrado para portada/splash)
  - `logo-ambulante-arched.svg` (insignia arqueada para avatar/sticker)
  - `logo-ambulante-wordmark.svg` (solo wordmark para header móvil compacto)
  - `isotipo-ambulante.svg` (solo isotipo para favicon/PWA/barra móvil)
  - `sello-pagado.svg` (sello circular verde para confirmación de pago)
  - `cenefa-talavera.svg`, `icon-estrella-loteria.svg`, `texture-papel.svg`

### Reglas de diseño obligatorias para Frontend
1. **Cero sombras (`box-shadow: none`) y cero óvalos/píldoras (`border-radius: 999px`):** separar elementos únicamente mediante tonos de papel (`#F6F1E6`, `#FBF8F1`, `#EAE0CC`, `#FDF3EF`), filetes finos (`1px`–`1.5px`), dobles marcos editoriales, subrayados a tinta y líneas punteadas de recibo.
2. **Quiet-zone estricta del QR CoDi:** el código QR siempre va sobre **`#FFFFFF` puro** con ≥16px de margen blanco limpio alrededor (`.qr-quiet-zone`), sin texturas ni marcas encima.
3. **Objetivo táctil móvil:** botones e ítems de al menos `48×48px` pensados para usarse con una mano en la calle.

---

## 7. Cómo correr el backend en local

Requisitos: Python 3.11+ y `uv` (o `pip`).

```bash
git clone https://github.com/isaaccapitanachi/Ambulante.git
cd Ambulante
git checkout feat/codi-payments
cd backend
cp .env.example .env
uv sync
uv run pytest -v
uv run uvicorn app.main:app --reload --port 8000
```

- Documentación interactiva (Swagger): `http://localhost:8000/docs`
- Para desarrollar BD o correr tests automatizados **no necesitas credenciales de pey** (`pytest` corre todo aislado).
- Cuando necesites hacer una prueba real de cobro de $0.01 MXN contra pey en producción, coordina con **Isaac** (representante del equipo que administra las credenciales de pey en producción).

---

## 8. Calendario del equipo QRiosos

- **Sábado 12 dic:** Conectar BD + construir Frontend + desplegar demo pública con HTTPS y webhook permanente funcionando.
- **Domingo 13 dic:** Pruebas completas en producción ($0.01 MXN, QR expirado, webhook duplicado) + grabar video demo ≤3 min (abriendo con cobro en vivo en los primeros 30s).
- **Lunes 14 dic:** Subir la entrega completa al portal (`https://pey.build/portal`) y verificar que **todos los integrantes** estén registrados y vinculados al proyecto.
- **Martes 15 dic (23:59 CDMX):** Solo ajustes finales / buffer y cierre oficial.
