# Amboolante Admin (panel personal)

Versión privada de Amboolante para administrar **una pollería de pollo crudo con abarrotes**. Usa el mismo sistema
visual que la app pública (`frontend/`: tokens, tipografías, cenefa talavera, sello), pero:

- **Sin registro, sin servidor y sin Pey.** Todos los datos viven en `localStorage` de tu navegador.
- **PIN opcional** para que nadie más vea tus números (Ajustes → PIN de acceso).
- **Respaldo** exportable / importable en JSON y exportación de ventas a CSV.

## Pensado para pollería

- **Venta por kilo con báscula:** al tocar un producto por kilo se pide el peso (atajos de 250 g, ½ kg, 1 kg…)
  o **por pesos** («deme $100 de pechuga» → 0.8 kg). Los abarrotes se venden por pieza.
- **Código de barras o clave** por producto: en Vender, escanea con un lector USB/Bluetooth (o escribe la clave)
  y presiona Enter para agregarlo al ticket. Si es por kilo, se abre la báscula.
- **Surtido** del pollo (diario) y de abarrotes (mayoreo) como entrada de inventario y gasto en «Compra de mercancía». Esa compra
  no se resta dos veces: la utilidad usa el costo por kilo de lo vendido y el pago al proveedor se muestra como dato.
- **Merma** como salida de inventario y **conteo/pesaje** al cierre para cuadrar existencias.
- **Fiado** para fondas y taquerías que compran a cuenta.
- Datos de ejemplo: «Pollería La Granja» (pollo entero, pechuga, pierna y muslo, alas, milanesa, menudencias, huevo, aceite, arroz, frijol, sopa, puré, consomé, sal, refresco y agua).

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

## Instalar como app (PWA)

La carpeta incluye `manifest.webmanifest`, íconos y `sw.js`, así que se instala desde el navegador y abre sin internet.

1. Despliega `admin/` con HTTPS (Vercel: nuevo proyecto con Root Directory = `admin`).
2. Comparte el enlace con cada empleado:
   - **Android (Chrome):** menú ⋮ → *Instalar app* / *Agregar a la pantalla principal*.
   - **iPhone (Safari):** botón Compartir → *Agregar a inicio*.
   - **Computadora (Chrome/Edge):** ícono de instalar en la barra de direcciones.
3. En cada despliegue, sube `VERSION` en `sw.js` para que los celulares tomen los cambios.

**Importante:** hoy los datos viven en cada dispositivo. Para que todos los empleados vean las mismas
ventas e inventario hace falta conectar el panel a un servidor compartido.
