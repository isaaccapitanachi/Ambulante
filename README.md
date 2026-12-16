# Ambulante

Panel para que el dueño de un comercio gestione productos, ventas y cobros CoDi mediante Pey.
El frontend estático usa HTML, CSS y módulos JavaScript. La API usa FastAPI y PostgreSQL.

[Aplicación](https://amboolante.vercel.app/) · [API](https://api-production-9af50de6.up.railway.app/docs) · [Guía del equipo y cuenta demo](HANDOFF-EQUIPO.md) · [Backend local](backend/README.md)

## Desarrollo local

Desde la raíz del repositorio, con Python 3, Git y Node.js 22 o posterior para validar JavaScript:

| Comando | Función |
| --- | --- |
| `python dev.py iniciar` | Sirve solo `frontend/` en http://127.0.0.1:8080/. Detén el servidor con Ctrl+C. |
| `python dev.py validar` | Revisa la sintaxis de todos los módulos JavaScript sin instalar paquetes. |
| `python dev.py novedades` | Consulta origin y muestra los commits de main que faltan en tu rama. Conserva tus archivos. |
| `python dev.py actualizar` | Actualiza main solo si está limpia y puede avanzar sin crear un commit de fusión. |

Edita `frontend/`, guarda y recarga con Ctrl+F5. **La API predeterminada es producción**.
Los cambios de datos y cobros pueden ser reales. Para pruebas aisladas, configura el backend local
y cambia la URL de conexión de la aplicación antes de iniciar sesión.

## Trabajar en equipo

Para empezar una tarea nueva con el árbol limpio, sustituye `mi-tarea` por un nombre descriptivo.

```powershell
git switch main
python dev.py actualizar
git switch -c fix/mi-tarea
```

Si ya estás en una rama de trabajo, usa `python dev.py novedades`. Guarda tus cambios en un commit
antes de integrar los del equipo con `git merge origin/main` en tu rama. Si hay conflictos, resuélvelos
o vuelve al estado anterior con `git merge --abort`.

Antes de abrir un PR hacia main, ejecuta `python dev.py validar`, prueba las vistas en escritorio
y móvil y revisa `git status` y `git diff --cached`. Agrega solo archivos de la tarea.
Mantén secretos, bases locales y respaldos fuera de Git. La integración en main despliega el frontend.
