# Identidad Visual y Design Guidelines — AMBULANTE

**Versión:** 1.0 (MVP Hackatón México 2026)  
**Concepto rector:** **«Estampa de Mercado · FinTech de Papel y Tinta»**  
**Audiencia:** Vendedores ambulantes, tianguis, puestos de comida y comercio callejero en México (uso real en celular bajo luz solar directa).

---

## 1. Filosofía de Marca y Dirección de Arte

La mayoría de las apps de pagos se ven frías, corporativas o copiadas de plantillas bancarias genéricas. **Ambulante** parte de las referencias visuales de la gráfica popular mexicana editorial:

| Referencia | Qué tomamos para Ambulante | Cómo se traduce a la UI |
|---|---|---|
| **Etiquetas impresas** (*Madre Mezcal*, *El Cósmico*, *Gran Malo*) | Retículas limpias con bordes finos de 1.5px, bloques de texto muy ordenados, impresión en 2 tintas sobre papel cálido. | Tarjetas de producto, filas de ventas y tickets digitales sin ruido visual. |
| **Papel algodón / cuaderno de notas** (*Stay Chill*, papel amate) | Fondo crema cálido (`#F6F1E6`) que recuerda a la libreta de ventas real del puesto. | Reduce el deslumbramiento al sol y hace la app cálida y cercana. |
| **Linograbado de mercado** (*MÉXICO · MERCADO*) | Silueta de toldo/arcos de mercado, contraste tinta negra y borde tipo estampilla postal. | Isotipo de la marca y contenedor de boleto para el cobro CoDi. |
| **Carta de Lotería** (*35 · La Estrella*) | Numeración en esquina, marco limpio, ilustración geométrica icónica y título claro abajo. | Tarjeta de producto con folio/precio rápido y comprobante de venta confirmada. |
| **Azulejo de Talavera** | Azul cobalto profundo, rojo barro, verde nopal y amarillo cempasúchil. | Cenefa minimalista de 16px como detalle arquitectónico y paleta semántica. |
| **Sellos de tinta** (*Bodegón*, *Hotel Pozzillo*) | Sellos circulares/ovalados de confirmación con doble aro. | El momento estrella: **sello circular verde nopal «PAGADO · 0% COMISIÓN»** al llegar el webhook. |
| **Editorial mexicano** (*MEXIQUE 1939*) | Tipografía serif con carácter y acento rosa mexicano puntual. | Wordmark **AMBULANTE**, portada de pitch y badges especiales. |

### Regla de oro estética
> **«Rico en carácter, minimalista en pantalla.»**  
> Nunca pongas todos los colores ni todas las texturas a la vez. El 80% de cada pantalla es **papel algodón limpio (`#F6F1E6` / `#FBF8F1`) + tinta carbón (`#1A1715`)**; el color solo entra para guiar la acción o comunicar un estado.

---

## 2. Logotipo y Assets Vectoriales

Todos los assets están listos en `design/assets/` (100% SVG vectorial, peso ligero):

| Archivo | Distribución / Uso recomendado |
|---|---|
| `design/assets/logo-ambulante-primary.svg` | **Horizontal:** header web/escritorio, barra superior ancha, banners y footer. |
| `design/assets/logo-ambulante-stacked.svg` | **Apilado centrado (`AMBULANTE` arriba + isotipo abajo):** pantalla de bienvenida/splash, portada de video demo y pitch deck. |
| `design/assets/logo-ambulante-arched.svg` | **Insignia arqueada (estilo etiqueta/nicho):** avatar de GitHub/redes, sticker del puesto, sello de comercio verificado. |
| `design/assets/logo-ambulante-wordmark.svg` | **Solo Wordmark:** cabecera móvil compacta o espacios muy alargados. |
| `design/assets/isotipo-ambulante.svg` | **Solo Isotipo:** favicon, ícono PWA, app icon y header móvil junto a texto corto (`32px–48px`). |
| `design/assets/sello-pagado.svg` | Confirmación de cobro al recibir `status: "paid"` desde el webhook de pey. |
| `design/assets/cenefa-talavera.svg` | Franja decorativa superior o divisor del ticket de cobro (alto máximo `14–16px`). |
| `design/assets/icon-estrella-loteria.svg` | Badge editorial de «0% comisión» o estado vacío amistoso. |
| `design/assets/texture-papel.svg` | Referencia de grano sutil de papel algodón (en CSS se aplica también vía `.bg-papel`). |

---

## 3. Paleta Cromática y Reglas de Uso

Todos los tokens viven en `design/tokens.css`.

### Superficies y Tintas (80% de la interfaz)
| Token CSS | Hex | Uso exacto | Contraste |
|---|---|---|---|
| `--papel-base` | `#F6F1E6` | Fondo principal de la app | Base |
| `--papel-card` | `#FBF8F1` | Tarjetas de productos, tickets, modales | Elevación |
| `--papel-kraft` | `#EAE0CC` | Inputs, chips inactivos, barras secundarias | Secundario |
| `--papel-puro` | `#FFFFFF` | **Solo** para la zona blanca del QR CoDi | Máxima lectura de cámara |
| `--tinta-negro` | `#1A1715` | Texto principal, precios grandes, bordes | ~15.8:1 (AAA) |
| `--tinta-suave` | `#595148` | Subtítulos, existencias, metadatos | ~6.8:1 (AA+) |

### Acentos Mexicanos con Significado Semántico (20% de la interfaz)
| Token CSS | Hex | Significado único en la app |
|---|---|---|
| `--rojo-barro` | `#C63A27` | **Acción primaria:** botón «Cobrar con CoDi», botón «+» destacado, contador del carrito. |
| `--verde-nopal` | `#1E6B3A` | **Pago confirmado / Éxito:** estado `paid`, sello «PAGADO», badge «0% comisión», total vendido del día. |
| `--azul-talavera` | `#1B3B7B` | **Confianza CoDi / Navegación:** tab activa, etiqueta SPEI/CoDi, cenefa decorativa. |
| `--oro-cempasuchil` | `#E09819` | **Espera / Aviso:** estado `pending` (esperando escaneo), alerta de pocas existencias (`stock ≤ 3`). |
| `--rosa-mexicano` | `#B8296B` | **Acento editorial (solo marca):** destacados de presentación, pitch, etiquetas promocionales; evitar usarlo para errores. |
| `--cielo-loteria` | `#4E8FA8` | **Informativo:** tarjetas de ayuda rápida o empty states estilo carta de lotería. |

---

## 4. Sistema Tipográfico (Google Fonts)

Cargar en el `<head>` del frontend:

```html
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link
  href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Fraunces:opsz,wght@9..144,600;9..144,700;9..144,800;9..144,900&family=IBM+Plex+Mono:wght@500;600;700&display=swap"
  rel="stylesheet"
/>
```

| Rol | Fuente | Pesos | Dónde usarla |
|---|---|---|---|
| **Display / Títulos** | `Fraunces` | 700, 800, 900 | Títulos de pantalla (`Vender`, `Corte del día`), sello `PAGADO` *(el logotipo principal usa lettering grabado a mano en SVG)*. |
| **Interfaz (UI)** | `DM Sans` | 400, 500, 600, 700 | Nombres de productos, botones, etiquetas, navegación inferior. |
| **Numérica / Etiquetas** | `IBM Plex Mono` | 500, 600, 700 | **Siempre** en precios (`$57.00`), contadores de stock (`14 pzas`), cuenta regresiva (`09:42`), referencias CoDi (`#6963392`) y micro-tags (`0% COMISIÓN · SPEI`). Usar `font-variant-numeric: tabular-nums`. |

---

## 5. Lenguaje Gráfico: Papel, Tinta y Cero Sombras

En lugar de usar sombras difuminadas o sombras negras desplazadas («neo-brutalismo genérico»), **Ambulante** separa las jerarquías usando los mismos recursos que una etiqueta o libreta mexicana impresa:

1. **Cero `box-shadow` y cero óvalos genéricos (`border-radius: 999px`):** ni tarjetas con sombra desplazada ni textitos encerrados en pastillas/óvalos de SaaS.
2. **Separación por capas tonales de papel:** contraste limpio entre fondo base (`#F6F1E6`), tarjeta elevada (`#FBF8F1`), superficie kraft (`#EAE0CC`) y selección cálida (`#FDF3EF`).
3. **Resaltado editorial para etiquetas y alertas:** subrayado a tinta (`★ 0% COMISIÓN`), subrayado tipo marcatextos sobre papel (`▲ 2 disp` / `▲ Quedan 2`), dobles marcos interiores en portadas/banners destacados (estilo *Madre Mezcal* / *Casa Club*) y filas punteadas de recibo (`ESPERANDO PAGO · 09:42`).
4. **Retroalimentación táctil limpia:** al seleccionar un producto cambia de borde fino a marco sólido `2px` en rojo barro sobre fondo `#FDF3EF`; al presionar un botón oscurece el tinte y escala sutilmente (`scale(0.985)`).
5. **Textura de papel:** usar `.bg-papel` únicamente en el fondo general; las tarjetas internas quedan limpias para lectura rápida bajo el sol.
6. **Regla estricta para el QR CoDi (crítica para escaneo):**
   - El código QR **siempre** va sobre fondo **`#FFFFFF` puro** con al menos **16px de margen blanco** alrededor (`.qr-quiet-zone`).
   - **Nunca** superponer texturas, marcas de agua, logos ni sombras encima del código QR.

---

## 6. Anatomía de las 3 Pantallas del MVP (Mobile-First)

Diseñar primero para **375px–430px de ancho** (celular con una sola mano en la calle), con objetivos táctiles mínimos de **48×48px** y barra de navegación inferior fija con 3 pestañas: **`Vender`** · **`Productos`** · **`Ventas`**.

### Pantalla 1 — Vender (Catálogo rápido)
- **Header compacto:** Isotipo + wordmark `AMBULANTE` + destacado subrayado verde `★ 0% COMISIÓN` + franja delgada de cenefa talavera (`12px`).
- **Grid de productos (2 columnas en móvil):** cada tarjeta es una **etiqueta de mercado** (`.card-etiqueta`):
  - Esquina superior: folio/stock (`12 disp`), o resaltado tipo marcatextos `▲ 2 disp` si `stock ≤ 3`.
  - Centro: nombre claro del producto (`DM Sans 700`) + precio grande en `IBM Plex Mono` (`$18.50`).
  - Tap en la tarjeta suma `+1`; si ya está en carrito, cambia a borde rojo barro (`#C63A27`) sobre fondo cálido `#FDF3EF` y selector rectangular `- | cantidad | +`.
- **Barra inferior flotante de cobro (sticky):** aparece en cuanto hay ≥1 producto. Muestra cantidad de artículos, total grande en `IBM Plex Mono` y el botón `.btn-cobrar` rojo barro: **«Cobrar $57.00 con CoDi»**.

### Pantalla 2 — Modal / Vista de Cobro CoDi (El momento estrella)
- **Estado `pending` (esperando pago):**
  - Contenedor `.ticket-codi` con cenefa superior azul talavera.
  - Encabezado: `COBRO CODI · SPEI` + monto enorme (`$57.00 MXN`) + lista breve de conceptos.
  - Centro: `.qr-quiet-zone` blanco puro con `<img src={payment.qr_image_data_url} />` grande (`220×220px` mínimo).
  - Pie del ticket: indicador pulsante amarillo cempasúchil **`Esperando pago en app bancaria...`** + temporizador vivo (`Expira en 09:41`) + mensaje tranquilizador: *«Sin comisión · El dinero llega directo a tu banco»*.
  - **Prohibido:** NO incluir botón de «Marcar como pagado».
- **Estado `paid` (cuando llega el webhook verificado vía SSE):**
  - Transición automática sin recargar: aparece el sello **`sello-pagado.svg`** con animación `.animate-stamp` (`stampSlam`), fondo de cabecera verde nopal (`#1E6B3A`), resumen de «Venta registrada e inventario descontado» + folio `transaction_id` + botón **`Nueva venta`**.
- **Estado `expired` (si pasaron los 10 min sin pago):**
  - Banner en tono kraft/tinta: *«El QR expiró · No se registró venta ni cambió tu inventario»* + botón **`Generar nuevo QR`**.

### Pantalla 3 — Ventas del Día e Inventario
- **Tarjeta resumen superior (estilo etiqueta Madre Mezcal en verde nopal + papel):**
  - `VENDIDO HOY` en grande (`$485.00 MXN`), conteo de cobros confirmados y dato subrayado **`$0.00 en comisiones`**.
- **Lista de ventas confirmadas:** filas limpias con hora, artículos, etiqueta `CoDi · SPEI` y monto en `IBM Plex Mono`.
- **Vista de Productos / Inventario:** misma estética de etiquetas con botón **`+ Nuevo producto`** y edición rápida de precio y existencias (incluyendo un producto de prueba de `$0.01 MXN` para la demo del jurado).

---

## 7. Voz y Tono (Microcopy)

Directo, respetuoso, mexicano sin caricaturas ni tecnicismos bancarios innecesarios:

- **Sí decir:**
  - *«Cobrar con CoDi · 0% comisión»*
  - *«El dinero va directo a tu cuenta vía SPEI»*
  - *«Pagado · 100% para ti»*
  - *«Esperando confirmación del banco...»*
  - *«Sin terminal, sin comisión, sin efectivo»*
- **Evitar:**
  - Tecnicismos al vendedor (*«Webhook HMAC verificado»*, *«Liquidación interbancaria»* — eso va en la explicación técnica al jurado, no en la pantalla del puesto).
  - Slang forzado o estereotipos exagerados.
