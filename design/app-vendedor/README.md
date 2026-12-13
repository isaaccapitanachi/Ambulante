# App del vendedor · Identidad visual, lineamientos y prototipo

Diseño de la web app móvil del vendedor de **Ambulante** (equipo QRiosos). El código vive en `frontend/` (rama `feat/frontend`). Esta carpeta guarda las decisiones de diseño, el ícono, las capturas, un prototipo que se abre sin servidor y el video demo.

| Archivo | Qué es |
|---|---|
| `prototipo.html` | Prototipo completo en un solo archivo. Ábrelo en el navegador (doble clic o `python3 -m http.server`) y funciona en **modo demo**: cobros simulados y datos guardados solo en ese navegador. |
| `video/demo-completo.mp4` | Recorrido de 2½ min en pantalla de celular: bienvenida → registro → equipo → inventario → cobro con QR → empleada vendiendo → corte de caja. |
| `capturas/` | Pantallas clave en iPhone (390 px). |
| `icono/` | Ícono de la app (toldo de mercado): SVG, PNG 512, versión *maskable* para Android y las opciones que se evaluaron. |

---

## 1. Color: uno solo

Toda la app va en **rosa mexicano sobre blanco y negro**. No hay verde ni amarillo: los estados se distinguen con ícono, texto y forma (✓ / ⚠, borde punteado cuando algo no cuadra).

| Token | Valor | Uso |
|---|---|---|
| `--rosa` | `#d6006f` | Botones, acentos, íconos, KPI principal, "¡Pagada!" |
| `--rosa-osc` | `#9e0052` (claro) / `#ff7ab8` (oscuro) | Avisos y errores |
| `--rosa-cla` | `#ffc2df` | Detalles del logo y brillos |
| `--crema` | `#fdedf5` (claro) / `#2a1020` (oscuro) | Fondos suaves de tarjetas y avisos |
| Tinta | `#1d1433` | Texto principal |
| Fondo | `#ffffff` | Pantallas; el QR siempre sobre blanco puro |

Avatares e íconos de producto usan tonos del mismo rosa (`#d6006f`, `#b0005b`, `#e0338a`, `#8c0049`).

## 2. Tipografía

- **Alfa Slab One**: títulos, montos grandes, logotipo.
- **DM Sans** (400 a 800): todo lo demás. En la intro se usa en 800 con letra apretada.
- Monoespaciada del sistema para los ID de producto (`TAC-001`).

## 3. Ícono y logo

**Toldo de mercado**: toldo blanco con franjas rosa claro y una estrella de lotería abajo, sobre un cuadro rosa. Es el ícono de la app instalada (iPhone, Android y versión redonda), el favicon y el logo del encabezado. Se basa en el isotipo de toldo de `design/assets/isotipo-ambulante.svg`, en versión de un solo color.

## 4. Animaciones

Todas se apagan si el celular tiene activado "reducir movimiento".

| Momento | Animación | Inspiración |
|---|---|---|
| Elegir papel ("Soy vendedor / Soy cliente") | Pantalla oscura; las palabras del título entran una por una con desenfoque. | Plantilla *Black+* |
| Bienvenida | "Bienvenido, **vendedor.**" con brillo rosa, cinta que se desliza (Cobra con CoDi ✦ 0% comisión…), celular flotando con QR que pasa a "¡Pagada!", contadores 0% · 10 min · 24/7. | Plantilla *Black+* |
| Abrir el registro | Una ola del color de la app crece desde el botón y los campos entran escalonados. | — |
| Registro de datos (dueño y empleados) | Aura rosa: luces difuminadas que se mueven despacio y un halo que gira; el campo activo "respira" con brillo rosa. | Plantilla *Nexagent* (aura azul → rosa) |
| QR de cobro | El QR entra como tarjeta en 3D con un pequeño rebote, le pasa un destello y queda flotando con inclinación leve (no afecta el escaneo). | Plantilla *Montra* |

## 5. Pantallas

1. **Elige tu papel** → **Bienvenida** → **Registro** (nombre, apellidos, correo, celular).
2. **Tu equipo**: registrar empleados (nombre, apellidos, celular, correo, ocupación) e invitarlos con un QR.
3. **Vender** (principal): tarjeta del negocio (horario, abrir/cerrar), "¿Quién vende?", productos por categoría; al tocar uno se abre su ficha con descripción y cantidad.
4. **Cobro CoDi**: monto, QR, ID de productos, quién vende, cuenta regresiva → "¡Pagada!" solo cuando el banco lo confirma (webhook verificado).
5. **Inventario**: piezas, valor, por surtir; categorías; existencias con mínimo, buscador, filtros y entradas de mercancía.
6. **Ventas**: total del día, por vendedor, lista de ventas, cortes de caja y existencias.
7. **Corte de caja** al cerrar: total confirmado por el banco, lo de cada persona (registró vs. confirmó) y si cuadra.

## 6. App instalable

Es una **PWA**: con la URL https se instala desde Chrome ("Instalar app") o Safari ("Agregar a pantalla de inicio") y abre en pantalla completa con el ícono del toldo. Pagos, ventas e inventario nunca se guardan en caché: siempre vienen del servidor.
