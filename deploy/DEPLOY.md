# Guía de Despliegue — Ambulante (Railway + Vercel)

Arquitectura de producción para Hackatón México 2026:
- **Backend (FastAPI + pey CoDi + SSE + SQLite temporal):** **Railway** (`backend/`)
- **Base de datos (siguiente fase):** **PostgreSQL en Railway** usando `BD/ambulante_postgresql.sql`
- **Frontend (Web App móvil):** **Vercel** (conectado directo a la URL HTTPS del backend en Railway)

---

## 1. Backend en Railway (`backend/`)

Archivos preparados:
- `backend/Dockerfile` — Python 3.12 + `uv 0.9.27` (`uv.lock`), `--workers 1` para mantener consistencia entre SQLite temporal y el bus SSE en memoria.
- `backend/.dockerignore` — excluye `.env`, `.venv`, `.db` y `tests/`.
- `backend/railway.toml` — build por `Dockerfile` y healthcheck automático en `GET /health`.

### Despliegue rápido desde CLI (primera vez)

```bash
# 1. Iniciar sesión en Railway (abre navegador)
railway login

# 2. Crear proyecto y servicio desde backend/
cd backend
railway init --name ambulante-backend

# 3. Subir variables de entorno desde backend/.env sin exponer secretos
cd ..
./deploy/sync_railway_env.sh

# 4. Generar dominio HTTPS público de Railway
cd backend
railway domain

# 5. Desplegar el backend
railway up -c
```

### Auto-despliegue opcional desde GitHub en Railway
En el dashboard de Railway → tu servicio → **Settings**:
- **Source Repo:** `isaaccapitanachi/Ambulante` (rama `main`)
- **Root Directory:** `backend`
- Railway detectará automáticamente `backend/railway.toml` y `backend/Dockerfile`.

### Variables requeridas en Railway

| Variable | Valor recomendado |
|---|---|
| `PEY_API_KEY` | Tu API Key de producción de pey (`https://pey.build/portal`) |
| `PEY_WEBHOOK_SECRET` | Secreto Standard Webhooks (`whsec_...`) de pey |
| `PEY_BASE_URL` | `https://api.pey.mx` |
| `ALLOWED_ORIGINS` | `*` durante integración; al cerrar demo: `https://<tu-app>.vercel.app` |
| `ALLOWED_ORIGIN_REGEX` | `^https://.*\.vercel\.app$` (permite previews de Vercel) |
| `PAYMENT_STORE_PATH` | `data/ambulante_payments.db` (o `/data/ambulante_payments.db` si montas un Volume en `/data`) |

---

## 2. Configurar Webhook en pey

Una vez generado tu dominio HTTPS en Railway (ej. `https://ambulante-backend-production.up.railway.app`):

1. Entra a `https://pey.build/portal` → configuración de webhooks de tu API Key.
2. Actualiza la URL del webhook a:
   ```text
   https://<TU-DOMINIO>.up.railway.app/api/webhooks/pey
   ```
3. Verifica que el `PEY_WEBHOOK_SECRET` en Railway coincida con el secreto activo en pey.

---

## 3. Verificación automática post-despliegue

```bash
# Validación sin crear cobros:
uv run --project backend python deploy/verify_deploy.py https://<TU-DOMINIO>.up.railway.app

# Validación completa creando un QR CoDi real de $0.01 MXN:
uv run --project backend python deploy/verify_deploy.py https://<TU-DOMINIO>.up.railway.app --create-test-qr
```

---

## 4. Frontend en Vercel (cuando el equipo termine la carpeta `frontend/`)

> **Importante para SSE:** El frontend debe apuntar directamente a la URL pública de Railway (`https://<TU-DOMINIO>.up.railway.app`) para `fetch` y `EventSource`, sin pasar el endpoint SSE `/api/payments/{id}/events` por rewrites de Vercel, evitando buffering o cortes de conexión.

1. Copiar `deploy/vercel.template.json` como `frontend/vercel.json` (si el proyecto es estático o Vite/HTML).
2. Configurar la URL del backend en la variable o archivo de config del frontend (`API_BASE_URL` / `VITE_API_URL` = `https://<TU-DOMINIO>.up.railway.app`).
3. Desplegar con Vercel:
   - **Desde GitHub:** importar `isaaccapitanachi/Ambulante` en Vercel con **Root Directory = `frontend`**.
   - **Desde CLI:** `cd frontend && npx vercel --prod`

---

## 5. Siguiente fase: conectar PostgreSQL en Railway

Cuando el equipo quiera pasar de SQLite temporal a PostgreSQL:
1. En el mismo proyecto de Railway: `railway add --database postgres` (inyecta `DATABASE_URL`).
2. Ejecutar el esquema `BD/ambulante_postgresql.sql` contra esa base.
3. Implementar `PostgresPaymentStore` siguiendo el protocolo `PaymentStore` en `backend/app/store.py` e inyectarlo en `create_app()`.
