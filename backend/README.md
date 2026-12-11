# Backend de Cobros CoDi — Ambulante

Servicio FastAPI encargado de generar cobros CoDi mediante la API de producción de **pey** (`https://api.pey.mx`) y confirmar ventas **exclusivamente** cuando llega un webhook con firma **Standard Webhooks** verificada.

## Arquitectura del módulo

```text
backend/
├── app/
│   ├── config.py   # Variables de entorno (.env)
│   ├── pey.py      # Cliente HTTP de pey (/codi/qr, /transaction, /bank-account) + verificación HMAC-SHA256 Standard Webhooks
│   ├── models.py   # Esquemas Pydantic (cobros, items, validaciones CoDi)
│   ├── store.py    # Contrato PaymentStore (para conectar la BD definitiva) + SQLite temporal + InMemory
│   ├── service.py  # Ciclo de vida del cobro, idempotencia de webhooks, expiración, bus SSE y hook on_payment_confirmed
│   └── main.py     # Endpoints REST + SSE + receptor de webhooks
└── tests/          # Suite pytest (firma, anti-replay, idempotencia, expiración, flujo E2E)
```

## Cómo levantar el servidor localmente

```zsh
cd backend
cp .env.example .env
# Rellena PEY_API_KEY y PEY_WEBHOOK_SECRET en .env cuando los tengas
uv sync
uv run uvicorn app.main:app --reload --port 8000
```

Documentación interactiva automática (Swagger): `http://localhost:8000/docs`

Ejecutar pruebas automatizadas:

```zsh
cd backend
uv run pytest -v
```

## Cómo obtener tus credenciales de pey (producción)

1. Entra al portal de **pey** (`https://pey.build/portal`).
2. Crea una **API Key** y guárdala en `.env` como `PEY_API_KEY`.
3. Registra la cuenta bancaria (CLABE) que recibirá los cobros y confirma que su estado CoDi sea `ACTIVE` en Banxico (también puedes consultarlo en `GET /api/pey/bank-accounts/{bank_account_id}`).
4. Expón este backend en una URL pública HTTPS (en despliegue o con un túnel como Cloudflare Tunnel / ngrok) y registra tu webhook en el portal de pey apuntando a:
   ```text
   https://<tu-dominio>/api/webhooks/pey
   ```
5. Copia el **Webhook Secret** (`whsec_...`) y guárdalo en `.env` como `PEY_WEBHOOK_SECRET`.
6. Haz una prueba real de **\$0.01 MXN** creando un cobro desde `POST /api/payments/codi` y escaneando el QR desde una app bancaria.

> **Seguridad:** `.env` está en `.gitignore`. Nunca subas `PEY_API_KEY` ni `PEY_WEBHOOK_SECRET` a Git, y nunca desactives la verificación de firma del webhook.

---

## Contrato para el integrante de Frontend

### 1. Generar un cobro CoDi QR
`POST /api/payments/codi`

Puedes enviar solo el monto **o** el arreglo de `items` (el backend calcula el total exacto):

```json
{
  "concept": "2 tacos + agua",
  "expiration_seconds": 600,
  "items": [
    { "product_id": "p1", "name": "Taco pastor", "quantity": 2, "unit_price": "18.50" },
    { "product_id": "p2", "name": "Agua horchata", "quantity": 1, "unit_price": "20.00" }
  ]
}
```

Respuesta (`201 Created`):
- `payment_id`: ID interno del cobro
- `codi_qr_id`: ID del QR asignado por pey/Banxico
- `amount`: monto exacto en MXN
- `status`: `"pending"`
- `qr_image_data_url`: listo para `<img src={data.qr_image_data_url} />`
- `qr_string`: cadena CoDi cruda por si prefieren renderizar el QR en cliente
- `expires_at`: fecha ISO-8601 de vencimiento

### 2. Escuchar confirmación en tiempo real (sin recargar)
- **Opción A (SSE, recomendada):** `GET /api/payments/{payment_id}/events`
  ```js
  const es = new EventSource(`${API_URL}/api/payments/${paymentId}/events`);
  es.addEventListener("status", (e) => {
    const payment = JSON.parse(e.data);
    if (payment.status === "paid") {
      // Mostrar confirmación "Pagada" y actualizar vista
      es.close();
    }
  });
  ```
- **Opción B (Polling):** `GET /api/payments/{payment_id}` cada 2 segundos hasta que `status` sea `"paid"` o `"expired"`.

### 3. Listar cobros / ventas pagadas
`GET /api/payments?status=paid`

---

## Contrato para el integrante de Base de Datos

Hay **dos puntos limpios de integración** sin tocar `pey.py`:

1. **Reemplazar el almacenamiento temporal SQLite:** implementar el protocolo `PaymentStore` definido en `app/store.py` (conectado a Postgres/Supabase/ORM del equipo) y pasarlo a `create_app(store=mi_store)`.
2. **Registrar la venta y descontar inventario solo cuando se confirme el pago:** pasar un callback `on_payment_confirmed` a `create_app(on_payment_confirmed=[registrar_venta_y_descontar_stock])`.
   - Este callback se ejecuta **únicamente** después de verificar la firma Standard Webhooks y validar idempotencia (nunca se dispara dos veces por webhooks duplicados, ni cuando un QR expira sin pagarse).
   - Recibe un `PaymentRecord` completo con `payment_id`, `sale_id`, `codi_qr_id`, `transaction_id`, `amount`, `paid_at` y `items`.
