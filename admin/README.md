# Amboolante Admin (panel personal)

Versión privada de Amboolante para administrar **un** negocio propio. Usa el mismo sistema
visual que la app pública (`frontend/`: tokens, tipografías, cenefa talavera, sello), pero:

- **Sin registro, sin servidor y sin Pey.** Todos los datos viven en `localStorage` de tu navegador.
- **PIN opcional** para que nadie más vea tus números (Ajustes → PIN de acceso).
- **Respaldo** exportable / importable en JSON y exportación de ventas a CSV.

## Módulos

| Vista | Qué hace |
| --- | --- |
| Resumen | Vendido, gastos y utilidad del día; ventas de 7 días; utilidad del mes; más vendidos; por resurtir; fiado por cobrar. |
| Vender | Punto de venta: productos por categoría, ticket, descuento, cambio, método (efectivo, transferencia, tarjeta, CoDi, fiado). Descuenta inventario. |
| Ventas | Historial filtrable, detalle de ticket, cancelación (devuelve inventario) y CSV. |
| Inventario | Catálogo con costo, precio, margen y mínimo; entradas, salidas y conteos; bitácora de movimientos. |
| Gastos | Gastos por categoría y utilidad del periodo (ventas − costo − gastos). |
| Clientes y fiado | Saldos, abonos y estado de cuenta por cliente. |
| Ajustes | Datos del negocio, PIN, respaldo, datos de ejemplo y borrado. |

## Usarlo

```bash
cd admin && python -m http.server 8090   # http://127.0.0.1:8090/
```

Es estático: puedes desplegar la carpeta `admin/` como proyecto aparte en Vercel (Root Directory = `admin`).
Al ser datos locales, cada navegador/dispositivo tiene su propia copia: usa Exportar/Importar respaldo para moverlos.
El PIN es una cerradura de conveniencia en el dispositivo, no cifra los datos.
