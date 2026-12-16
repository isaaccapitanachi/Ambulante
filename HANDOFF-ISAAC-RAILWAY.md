# AMBOOLANTE | Despliegue del registro en Railway

Documento para el agente de Isaac · 15 de diciembre de 2026

## Objetivo

Desplegar en el servicio de producción existente el backend que incorpora el catálogo de giros comerciales. Verificar el registro desde Vercel hasta PostgreSQL y conservar los datos históricos. Trabaja con los permisos que Isaac te haya concedido. Si solo tienes acceso de lectura, entrega un diagnóstico y pide la autorización específica que falte.

- Repositorio [isaaccapitanachi/Ambulante](https://github.com/isaaccapitanachi/Ambulante), rama `main`.
- Commit de referencia [93f7b66](https://github.com/isaaccapitanachi/Ambulante/commit/93f7b66015664519d15b3740213921d7fa301484). Se admite una versión posterior que lo incluya.
- [Registro público](https://amboolante.vercel.app/#registro) · [Salud](https://api-production-9af50de6.up.railway.app/health) · [Catálogo](https://api-production-9af50de6.up.railway.app/api/giros) · [Swagger](https://api-production-9af50de6.up.railway.app/docs).

En la última revisión Vercel había publicado el frontend y Railway respondía con PostgreSQL conectado y Pey configurado. El catálogo devolvía HTTP 404 y el registro únicamente aceptaba el atributo anterior `giro`. Comprueba de nuevo el estado antes de actuar. El frontend usa `frontend/giros-legacy.json` si recibe un 404, así que ver opciones en pantalla por sí solo no confirma el despliegue.

## 1. Revisar el estado y decidir si hace falta desplegar

Desde la raíz del repositorio:

```sh
git status --short --branch
git fetch origin
git log -1 --oneline origin/main
git merge-base --is-ancestor 93f7b66015664519d15b3740213921d7fa301484 origin/main
```

El último comando debe terminar con código 0. Si falla, investiga antes de publicar. Conserva los cambios locales de Isaac. No hagas push, force push ni restablezcas su árbol de trabajo.

Consulta los tres endpoints públicos de la sección 4. Si la versión desplegada ya contiene la actualización y las verificaciones pasan, omite el despliegue y valida el flujo funcional.

## 2. Preparar Railway

1. Identifica el proyecto, entorno de producción y servicio API que atiende el dominio indicado. No crees otro proyecto, servicio ni base de datos.
2. Registra el último despliegue estable y confirma que existe un respaldo recuperable y reciente de PostgreSQL antes de iniciar la migración.
3. Comprueba que `DATABASE_URL` apunta a la base existente y que el rol puede crear tablas en el esquema `ambulante` y alterar `ambulante.comercios`. Verifica que se conservan las variables de Pey y que CORS permite `https://amboolante.vercel.app`.
4. No imprimas ni compartas secretos, tokens, datos bancarios o archivos `.env`. No cambies credenciales, la URL del webhook, el dominio ni la configuración de cobros.
5. Revisa [la migración](https://github.com/isaaccapitanachi/Ambulante/blob/93f7b66/backend/app/sql/001_giros.sql) y `backend/app/db.py`. Anota los conteos previos para comparar después.

```sql
SELECT count(*) AS comercios, count(giro) AS con_giro,
       count(*) FILTER (WHERE length(btrim(giro)) > 100) AS textos_largos
FROM ambulante.comercios;

SELECT to_regclass('ambulante.categorias_giro') AS categorias,
       to_regclass('ambulante.giros_negocio') AS giros;
```

## 3. Desplegar el backend

Si el servicio está conectado a GitHub, confirma el repositorio, la rama `main`, el directorio raíz `/backend`, el Dockerfile de ese directorio y el healthcheck `/health`. Usa **Deploy Latest Commit** desde la paleta de comandos de Railway. Comprueba el SHA desplegado. **Redeploy** sobre una versión anterior vuelve a publicar el código anterior. Consulta [Railway Deployment Actions](https://docs.railway.com/deployments/deployment-actions).

Si el equipo despliega por CLI, usa una copia limpia y actualizada de `origin/main`. Desde `backend/` ejecuta `railway status`. Solo si confirma el proyecto, entorno y servicio correctos, ejecuta `railway up` y comprueba los registros de compilación y arranque. Usa una sola vía de despliegue.

El Dockerfile incluye `app/sql/001_giros.sql`. Al arrancar, el backend aplica la migración si falta `ambulante.giros_negocio`. La migración crea las dos tablas, incorpora `id_giro` y `otro_giro` en `comercios` y carga el catálogo sin duplicar entradas ni reactivar opciones deshabilitadas. Mantiene el campo anterior `giro`. Los textos históricos sin coincidencia de más de 100 caracteres quedan íntegros en ese campo y pueden conservar la referencia nula.

**No ejecutes el esquema completo `BD/ambulante_postgresql.sql` sobre producción.** Si la migración automática falla o existe una instalación parcial, revisa el error, el esquema y los permisos. Solo si el estado es compatible, existe respaldo y tienes autorización, aplica la migración incremental desde la raíz en una única transacción. Usa una conexión segura a la base correcta y evita exponer la URL en el historial. Con las variables estándar de conexión de PostgreSQL ya configuradas para esa base:

```sh
psql -X -v ON_ERROR_STOP=1 -1 -f backend/app/sql/001_giros.sql
```

Si falla, detente y comunica el error sin secretos. No borres tablas, columnas ni registros para forzar el arranque.

## 4. Verificar el despliegue

### API pública

- `GET /health` debe responder 200 con `status=ok`, `database_backend=postgresql`, `database_connected=true`, `pey_api_key_configured=true` y `pey_webhook_secret_configured=true`.
- `GET /api/giros` debe responder 200 sin autenticación. Cada opción incluye `id_giro`, `nombre`, `categoria` y `es_otro`. El catálogo inicial contiene 61 opciones en 9 categorías, incluida una opción «Otro (especificar)». Solo se exponen categorías y giros activos.
- En [OpenAPI](https://api-production-9af50de6.up.railway.app/openapi.json), comprueba que `RegisterRequest` incluye `id_giro` y `otro_giro`. El servidor exige un ID activo al registrar. No asumas que los IDs coinciden entre bases.

### PostgreSQL

```sql
SELECT count(DISTINCT c.id_categoria) AS categorias_activas,
       count(*) AS giros_activos,
       count(*) FILTER (WHERE g.es_otro) AS otros_activos
FROM ambulante.giros_negocio g
JOIN ambulante.categorias_giro c USING (id_categoria)
WHERE c.activo AND g.activo;

SELECT column_name, data_type, character_maximum_length
FROM information_schema.columns
WHERE table_schema = 'ambulante' AND table_name = 'comercios'
  AND column_name IN ('giro', 'id_giro', 'otro_giro');

SELECT count(*) AS comercios, count(giro) AS con_giro,
       count(*) FILTER (WHERE length(btrim(giro)) > 100) AS textos_largos
FROM ambulante.comercios;
```

Se esperan 9, 61 y 1 respectivamente en un catálogo inicial sin desactivaciones. Comprueba que `otro_giro` admite 100 caracteres y que no disminuyeron los conteos históricos. Investiga diferencias antes de modificar datos.

### Registro y regresiones

- [ ] Abrir una sesión privada en el registro público. En Red, comprobar que `/api/giros` devuelve 200 y que no se usa `giros-legacy.json`. Recargar si la pestaña estaba abierta antes del despliegue.
- [ ] Probar en móvil y escritorio. Buscar «cafe», «ropa» y una categoría. Revisar navegación por teclado y selección táctil.
- [ ] Buscar un término sin coincidencias, seleccionar «Otro», comprobar la precarga y cambiar a una opción normal. El texto personalizado debe limpiarse.
- [ ] Comprobar que se rechazan giros vacíos, IDs inactivos, «Otro» sin descripción y textos de más de 100 caracteres. Verificar correo, celular, contraseñas y términos.
- [ ] En un entorno de pruebas o con cuentas de prueba autorizadas, registrar un giro normal y otro personalizado. Esperar HTTP 201 y confirmación de cuenta. En el primero `otro_giro` debe ser NULL. En el segundo debe guardarse el texto recortado. Verificar también inicio de sesión y edición del perfil.
- [ ] Revisar acceso demo, inventario, ventas, historial y corte de caja sin afectar comercios reales. Las pruebas de cobros, vinculaciones bancarias o movimientos reales requieren autorización específica de Isaac. No simular confirmaciones de pago.

## 5. Pruebas automatizadas y recuperación

La validación local previa tuvo 26 pruebas del backend aprobadas y 19 módulos JavaScript con sintaxis válida. Para repetirla, utiliza una base PostgreSQL **desechable y aislada**. `TEST_PG_URL` debe apuntar exclusivamente a esa base, ya que las pruebas crean registros. Verifica también que `DATABASE_URL` no apunta a producción. Sin `TEST_PG_URL` se omiten las pruebas de integración de giros.

```sh
python dev.py validar
cd backend
uv run --frozen python -m pytest -q
```

Si la nueva versión falla, conserva los logs sin secretos, identifica la causa y, si está autorizado, vuelve al despliegue estable de la API. El rollback de la aplicación no revierte PostgreSQL. Conserva los cambios aditivos y evita restaurar un respaldo sobre datos nuevos sin un plan aprobado.

## 6. Entrega a Isaac

Informa el SHA activo, el estado de Railway, el resultado de los tres endpoints, los conteos del catálogo y la conservación de los datos. Indica qué pruebas ejecutaste, cuáles quedaron pendientes y cualquier bloqueo. Distingue entre despliegue verificado y pruebas de cobro real. No declares que todo está validado si quedan pruebas pendientes.
