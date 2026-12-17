/**
 * Amboolante Admin — panel personal para administrar un negocio.
 * Mismo sistema visual que la app pública («Estampa de Mercado · Papel y Tinta»),
 * pero 100 % local: sin registro, sin servidor, datos en este dispositivo.
 */

import * as store from "./store.js";

/* =========================== Utilidades =========================== */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const money = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });
const fmt = n => money.format(Number(n) || 0);
const fmtQty = n => String(Math.round((Number(n) || 0) * 1000) / 1000);
const qtyU = (n, unidad) => (unidad === "kg" ? `${fmtQty(n)} kg` : `${fmtQty(n)} pz`);
const unidadDe = l => l.unidad || store.getDb().productos.find(p => p.id === l.productoId)?.unidad || "pza";
const esc = s =>
  String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const dayKey = d => new Date(d).toLocaleDateString("sv-SE");
const today = () => dayKey(new Date());
const fmtDate = d => new Date(d).toLocaleDateString("es-MX", { day: "2-digit", month: "short" });
const fmtDateTime = d =>
  new Date(d).toLocaleString("es-MX", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const toLocalInput = d => {
  const t = new Date(d);
  t.setMinutes(t.getMinutes() - t.getTimezoneOffset());
  return t.toISOString().slice(0, 10);
};

const METODOS = {
  efectivo: "Efectivo",
  transferencia: "Transferencia",
  tarjeta: "Tarjeta",
  codi: "CoDi",
  fiado: "Fiado",
};
// Compras de mercancía (pollo y abarrotes): ya se cuentan como costo de lo vendido
const esCompra = g => g.categoria === "Compra de mercancía" || g.categoria === "Compra de pollo";
const GASTO_CATS = ["Compra de mercancía", "Insumos", "Renta", "Sueldos", "Servicios", "Transporte", "Mantenimiento", "Impuestos", "Otros"];
const SWATCHES = ["#C63A27", "#1B3B7B", "#1E6B3A", "#C9821E", "#7C4A1F", "#9E2257", "#4A5568"];

function colorFor(text) {
  let h = 0;
  for (const ch of String(text)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SWATCHES[h % SWATCHES.length];
}

function inRange(fecha, range) {
  const d = new Date(fecha);
  const now = new Date();
  if (range === "hoy") return dayKey(d) === today();
  if (range === "7d") return now - d <= 7 * 864e5 && d <= now;
  if (range === "30d") return now - d <= 30 * 864e5 && d <= now;
  if (range === "mes") return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  return true;
}

function toast(msg, variant = "ink") {
  const root = $("#toast-root");
  const el = document.createElement("div");
  el.className = `toast toast--${variant}`;
  el.setAttribute("role", "status");
  el.textContent = msg;
  root.appendChild(el);
  requestAnimationFrame(() => el.classList.add("is-visible"));
  setTimeout(() => {
    el.classList.remove("is-visible");
    setTimeout(() => el.remove(), 220);
  }, 3000);
}

function openModal({ title, sub = "", body, size = "", onMount }) {
  const root = $("#modal-root");
  const wrap = document.createElement("div");
  wrap.className = "modal-backdrop";
  wrap.innerHTML = `
    <div class="modal-box ${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head">
        <div><h2>${esc(title)}</h2>${sub ? `<p class="modal-sub">${sub}</p>` : ""}</div>
        <button type="button" class="modal-close" aria-label="Cerrar">×</button>
      </div>
      <div class="modal-content">${body}</div>
    </div>`;
  root.appendChild(wrap);
  const close = () => {
    wrap.remove();
    document.removeEventListener("keydown", onKey);
  };
  const onKey = e => e.key === "Escape" && close();
  document.addEventListener("keydown", onKey);
  wrap.addEventListener("mousedown", e => e.target === wrap && close());
  $(".modal-close", wrap).addEventListener("click", close);
  onMount?.(wrap, close);
  $("input, select, textarea", wrap)?.focus({ preventScroll: true });
  return close;
}

function confirmModal(text, { okText = "Confirmar", danger = false } = {}) {
  return new Promise(resolve => {
    let done = false;
    const close = openModal({
      title: "¿Seguro?",
      size: "modal-box--sm",
      body: `<p style="margin-top:0">${text}</p>
        <div class="inline-actions">
          <button type="button" class="btn-outline" data-no>Cancelar</button>
          <button type="button" class="${danger ? "btn-primary" : "btn-ink"}" data-yes>${esc(okText)}</button>
        </div>`,
      onMount(w, c) {
        $("[data-no]", w).onclick = () => { done = true; c(); resolve(false); };
        $("[data-yes]", w).onclick = () => { done = true; c(); resolve(true); };
      },
    });
    void close;
    void done;
  });
}

function formData(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function download(name, text, type = "application/json") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function csv(rows) {
  return rows.map(r => r.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
}

/* =========================== Métricas =========================== */

function ventasValidas(range) {
  return store.getDb().ventas.filter(v => v.estado !== "cancelada" && inRange(v.fecha, range));
}

function metricas(range) {
  const db = store.getDb();
  const ventas = ventasValidas(range);
  const ingresos = ventas.reduce((s, v) => s + v.total, 0);
  const costo = ventas.reduce((s, v) => s + (v.costo || 0), 0);
  const delPeriodo = db.gastos.filter(g => inRange(g.fecha, range));
  const gastos = delPeriodo.filter(g => !esCompra(g)).reduce((s, g) => s + g.monto, 0);
  const compras = delPeriodo.filter(g => esCompra(g)).reduce((s, g) => s + g.monto, 0);
  return {
    ventas,
    n: ventas.length,
    ingresos,
    costo,
    margen: ingresos - costo,
    gastos,
    compras,
    utilidad: ingresos - costo - gastos,
    ticket: ventas.length ? ingresos / ventas.length : 0,
  };
}

function barChart(data, { height = 190 } = {}) {
  const w = 560;
  const pad = { t: 22, b: 26, l: 8, r: 8 };
  const max = Math.max(1, ...data.map(d => d.value));
  const slot = (w - pad.l - pad.r) / data.length;
  const bw = Math.min(46, slot * 0.62);
  const ih = height - pad.t - pad.b;
  const bars = data
    .map((d, i) => {
      const h = Math.max(d.value ? 2 : 0, (d.value / max) * ih);
      const x = pad.l + i * slot + (slot - bw) / 2;
      const y = pad.t + ih - h;
      const cx = x + bw / 2;
      const short = d.value >= 1000 ? `${(d.value / 1000).toFixed(1)}k` : Math.round(d.value);
      return `<g><title>${esc(d.label)}: ${fmt(d.value)}</title>
        <rect class="bar ${d.highlight ? "is-today" : ""}" x="${x}" y="${y}" width="${bw}" height="${h}" rx="2"></rect>
        <text class="bar-val" x="${cx}" y="${y - 6}">${d.value ? `$${short}` : ""}</text>
        <text class="bar-lbl" x="${cx}" y="${height - 8}">${esc(d.label)}</text></g>`;
    })
    .join("");
  return `<svg class="bar-chart" viewBox="0 0 ${w} ${height}" role="img" aria-label="Ventas por día">
    <line class="axis" x1="${pad.l}" x2="${w - pad.r}" y1="${pad.t + ih}" y2="${pad.t + ih}"></line>${bars}</svg>`;
}

/* =========================== Vistas =========================== */

const views = {};

/* ---------- Resumen ---------- */
views.resumen = main => {
  const db = store.getDb();
  if (store.isEmpty()) {
    main.innerHTML = `
      <div class="view-header"><div>
        <h1 class="view-title">¡Hola${db.negocio.dueno ? `, ${esc(db.negocio.dueno.split(" ")[0])}` : ""}!</h1>
        <p class="view-subtitle">Tu panel de administrador está listo. Todo se guarda en este dispositivo.</p>
      </div></div>
      <div class="card-marco-doble" style="max-width:640px"><div class="card-marco-inner">
        <h2 class="panel-title" style="margin-bottom:6px">Empieza en 3 pasos</h2>
        <ol style="margin:0 0 14px; padding-left:20px; line-height:1.9">
          <li>Pon el nombre de tu negocio en <a href="#ajustes">Ajustes</a>.</li>
          <li>Da de alta tus productos (pollo entero, pechuga, pierna y muslo…) con su precio por kilo en <a href="#inventario">Inventario</a>.</li>
          <li>Registra cada venta en <a href="#vender">Vender</a> (por kilo o por pesos) y lo que pagas al proveedor en <a href="#gastos">Gastos</a>.</li>
        </ol>
        <div class="inline-actions" style="justify-content:flex-start">
          <a class="btn-primary" href="#inventario">Agregar productos</a>
          <button type="button" class="btn-outline" id="btn-demo">Ver con una pollería de ejemplo</button>
        </div>
      </div></div>`;
    $("#btn-demo").onclick = () => {
      store.cargarEjemplo();
      toast("Datos de ejemplo cargados", "ok");
      render();

// App instalable y sin internet
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
    };
    return;
  }

  const hoy = metricas("hoy");
  const mes = metricas("mes");
  const dias = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const k = dayKey(d);
    const value = db.ventas.filter(v => v.estado !== "cancelada" && dayKey(v.fecha) === k).reduce((s, v) => s + v.total, 0);
    dias.push({ label: i === 0 ? "Hoy" : d.toLocaleDateString("es-MX", { weekday: "short" }).replace(".", ""), value, highlight: i === 0 });
  }
  const bajos = db.productos.filter(p => p.activo && p.controlaStock && p.stock <= p.minimo).sort((a, b) => a.stock - b.stock);
  const top = topProductos(mes.ventas).slice(0, 5);
  const porCobrar = db.clientes.reduce((s, c) => s + Math.max(0, store.saldoCliente(c.id)), 0);
  const porMetodo = Object.keys(METODOS)
    .map(m => ({ m, total: hoy.ventas.filter(v => v.metodo === m).reduce((s, v) => s + v.total, 0) }))
    .filter(x => x.total > 0);

  main.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">${esc(db.negocio.nombre || "Mi negocio")}</h1>
        <p class="view-subtitle">${new Date().toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" })}</p>
      </div>
      <div class="inline-actions">
        <a href="#gastos" class="btn-outline btn-sm">+ Gasto</a>
        <a href="#vender" class="btn-primary btn-sm">Nueva venta</a>
      </div>
    </div>

    <section class="kpi-strip kpi-strip--4">
      <article class="kpi-card"><div class="kpi-label">Vendido hoy</div><div class="kpi-value">${fmt(hoy.ingresos)}</div><div class="kpi-foot">${hoy.n} ventas · ticket ${fmt(hoy.ticket)}</div></article>
      <article class="kpi-card"><div class="kpi-label">Gastos de operación hoy</div><div class="kpi-value">${fmt(hoy.gastos)}</div><div class="kpi-foot">Pagado al proveedor ${fmt(hoy.compras)}</div></article>
      <article class="kpi-card ${hoy.utilidad >= 0 ? "kpi-card--ok" : "kpi-card--danger"}"><div class="kpi-label">Utilidad hoy</div><div class="kpi-value">${fmt(hoy.utilidad)}</div><div class="kpi-foot">Ventas − costo − gastos</div></article>
      <article class="kpi-card ${porCobrar > 0 ? "kpi-card--warn" : ""}"><div class="kpi-label">Fiado por cobrar</div><div class="kpi-value">${fmt(porCobrar)}</div><div class="kpi-foot"><a href="#clientes">Ver clientes</a></div></article>
    </section>

    <section class="grid-2">
      <article class="panel-card">
        <div class="panel-head"><h2 class="panel-title">Ventas de los últimos 7 días</h2><a class="link-btn" href="#ventas">Detalle →</a></div>
        ${barChart(dias)}
      </article>
      <article class="card-marco-doble"><div class="card-marco-inner">
        <div class="hero-label">Utilidad del mes</div>
        <div class="hero-amount ${mes.utilidad < 0 ? "is-neg" : ""}">${fmt(mes.utilidad)}</div>
        <ul class="mini-list">
          <li><span>Ventas</span><span class="mono">${fmt(mes.ingresos)}</span></li>
          <li><span>Costo de lo vendido</span><span class="mono neg">− ${fmt(mes.costo)}</span></li>
          <li><span>Gastos de operación</span><span class="mono neg">− ${fmt(mes.gastos)}</span></li>
          <li class="muted"><span>Pagado al proveedor (informativo)</span><span class="mono">${fmt(mes.compras)}</span></li>
          <li><span>Margen bruto</span><span class="mono">${mes.ingresos ? Math.round((mes.margen / mes.ingresos) * 100) : 0}%</span></li>
        </ul>
      </div></article>
    </section>

    <section class="grid-2">
      <article class="panel-card">
        <div class="panel-head"><h2 class="panel-title">Lo que más se vende este mes</h2></div>
        ${top.length ? `<ul class="mini-list">${top.map(t => `<li><span>${esc(t.nombre)} <span class="muted">· ${qtyU(t.cantidad, t.unidad)}</span></span><span class="mono">${fmt(t.total)}</span></li>`).join("")}</ul>` : `<p class="muted">Aún no hay ventas este mes.</p>`}
      </article>
      <article class="panel-card">
        <div class="panel-head"><h2 class="panel-title">Por resurtir</h2><a class="link-btn" href="#inventario">Inventario →</a></div>
        ${bajos.length ? `<ul class="mini-list">${bajos.slice(0, 6).map(p => `<li><span>${esc(p.nombre)}</span><span class="${p.stock <= 0 ? "tag tag--danger" : "tag tag--warn"}">${p.stock <= 0 ? "Agotado" : `Quedan ${qtyU(p.stock, p.unidad)}`}</span></li>`).join("")}</ul>` : `<p class="muted" style="margin:0">Todo el inventario está por encima del mínimo. 👌</p>`}
        ${porMetodo.length ? `<h3 class="hero-label" style="margin:16px 0 4px">Cobrado hoy por método</h3><ul class="mini-list">${porMetodo.map(x => `<li><span>${METODOS[x.m]}</span><span class="mono">${fmt(x.total)}</span></li>`).join("")}</ul>` : ""}
      </article>
    </section>`;
};

function topProductos(ventas) {
  const map = new Map();
  for (const v of ventas)
    for (const l of v.items) {
      const cur = map.get(l.productoId) || { nombre: l.nombre, unidad: unidadDe(l), cantidad: 0, total: 0 };
      cur.cantidad += l.cantidad;
      cur.total += l.cantidad * l.precio;
      map.set(l.productoId, cur);
    }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

/* ---------- Vender (punto de venta) ---------- */
const cart = { items: new Map(), metodo: "efectivo", clienteId: "", descuento: 0, search: "", cat: "" };

views.vender = main => {
  const db = store.getDb();
  const activos = db.productos.filter(p => p.activo);
  const cats = [...new Set(activos.map(p => p.categoria))].sort();

  const draw = () => {
    const q = cart.search.toLowerCase();
    const list = activos.filter(p => (!cart.cat || p.categoria === cart.cat) && (!q || p.nombre.toLowerCase().includes(q) || (p.codigo || "").toLowerCase() === q));
    const lines = [...cart.items.entries()].map(([id, cantidad]) => ({ p: db.productos.find(x => x.id === id), cantidad })).filter(l => l.p);
    const subtotal = Math.round(lines.reduce((s, l) => s + l.p.precio * l.cantidad, 0) * 100) / 100;
    const total = Math.max(0, subtotal - (Number(cart.descuento) || 0));

    main.innerHTML = `
      <div class="view-header"><div><h1 class="view-title">Vender</h1><p class="view-subtitle">Toca un producto para agregarlo al ticket.</p></div></div>
      ${!activos.length ? `<div class="empty-box"><h3>No hay productos activos</h3><p>Da de alta tu catálogo para empezar a vender.</p><a class="btn-primary" href="#inventario">Ir a inventario</a></div>` : `
      <div class="pos-layout">
        <section>
          <div class="toolbar-row">
            <input class="input-field toolbar-search" id="pos-search" placeholder="Buscar o escanear código…" autocomplete="off" value="${esc(cart.search)}" style="flex:1; min-width:180px" />
          </div>
          <div class="filter-strip">
            <button class="filter-btn ${!cart.cat ? "is-active" : ""}" data-cat="">Todos</button>
            ${cats.map(c => `<button class="filter-btn ${cart.cat === c ? "is-active" : ""}" data-cat="${esc(c)}">${esc(c)}</button>`).join("")}
          </div>
          <div class="pos-products">
            ${list.map(p => {
              const q = cart.items.get(p.id) || 0;
              const agotado = p.controlaStock && p.stock - q <= (p.unidad === "kg" ? 0.009 : 0);
              return `<button type="button" class="pos-tile" data-add="${p.id}" ${agotado ? "disabled" : ""}>
                ${q ? `<span class="pos-tile-qty">${p.unidad === "kg" ? `${fmtQty(q)} kg` : fmtQty(q)}</span>` : ""}
                <span class="product-monogram" style="background:${colorFor(p.categoria)}; width:32px; height:32px; font-size:14px">${esc(p.nombre[0] || "?")}</span>
                <span class="product-name">${esc(p.nombre)}</span>
                <span class="product-meta-line">${p.controlaStock ? (agotado ? `<span class="stock-text--out">Agotado</span>` : `${qtyU(p.stock - q, p.unidad)} disp.`) : `<span class="stock-text--untracked">Sin control</span>`}</span>
                <span class="pos-tile-price">${fmt(p.precio)}${p.unidad === "kg" ? `<small class="muted" style="font-size:12px"> /kg</small>` : ""}</span>
              </button>`;
            }).join("") || `<p class="muted">Sin resultados.</p>`}
          </div>
        </section>

        <aside class="ticket" aria-label="Ticket de venta">
          <div class="cenefa-talavera"></div>
          <div class="ticket-body">
            <div class="panel-head" style="margin-bottom:6px"><h2 class="panel-title">Ticket</h2>${lines.length ? `<button class="link-btn link-btn--danger" id="btn-clear">Vaciar</button>` : ""}</div>
            ${lines.length ? `<ul class="ticket-lines">${lines.map(l => `
              <li class="ticket-line">
                <span><strong>${esc(l.p.nombre)}</strong><span class="muted mono" style="font-size:12px">${fmt(l.p.precio)} ${l.p.unidad === "kg" ? "/kg" : "c/u"}</span></span>
                ${l.p.unidad === "kg"
                  ? `<span class="qty-ctrl"><button data-dec="${l.p.id}" aria-label="Quitar">×</button><span style="min-width:62px; padding:0 4px">${fmtQty(l.cantidad)} kg</span><button data-peso="${l.p.id}" aria-label="Cambiar peso">✎</button></span>`
                  : `<span class="qty-ctrl"><button data-dec="${l.p.id}" aria-label="Quitar uno">−</button><span>${fmtQty(l.cantidad)}</span><button data-inc="${l.p.id}" aria-label="Agregar uno">+</button></span>`}
                <span class="num">${fmt(Math.round(l.p.precio * l.cantidad * 100) / 100)}</span>
              </li>`).join("")}</ul>` : `<p class="muted" style="margin:6px 0 14px">Aún no agregas productos.</p>`}

            <div class="form-group" style="margin-bottom:8px">
              <label class="form-label" for="pos-desc">Descuento ($)</label>
              <input class="input-field" id="pos-desc" type="number" min="0" step="0.5" value="${cart.descuento || ""}" placeholder="0" />
            </div>

            <div class="ticket-total"><span class="hero-label">Total</span><span class="amount">${fmt(total)}</span></div>

            <div class="method-pick" role="radiogroup" aria-label="Método de pago">
              ${Object.entries(METODOS).map(([k, label]) => `<button type="button" role="radio" aria-checked="${cart.metodo === k}" class="${cart.metodo === k ? "is-active" : ""}" data-metodo="${k}">${label}</button>`).join("")}
            </div>
            ${cart.metodo === "fiado" ? `
              <div class="form-group">
                <label class="form-label" for="pos-cliente">Cliente</label>
                <select class="select-field" id="pos-cliente">
                  <option value="">Elige un cliente…</option>
                  ${db.clientes.map(c => `<option value="${c.id}" ${cart.clienteId === c.id ? "selected" : ""}>${esc(c.nombre)}</option>`).join("")}
                  <option value="__nuevo">+ Nuevo cliente</option>
                </select>
              </div>` : ""}
            ${cart.metodo === "efectivo" && lines.length ? `
              <div class="form-group">
                <label class="form-label" for="pos-paga">Paga con</label>
                <input class="input-field" id="pos-paga" type="number" min="0" step="1" placeholder="${total}" />
                <p class="form-help" id="pos-cambio"></p>
              </div>` : ""}
            <button type="button" class="btn-cobrar" id="btn-cobrar" ${lines.length ? "" : "disabled"}>Registrar venta · ${fmt(total)}</button>
          </div>
        </aside>
      </div>`}`;

    $("#pos-search")?.addEventListener("input", e => {
      cart.search = e.target.value;
      const pos = e.target.selectionStart;
      draw();
      const el = $("#pos-search");
      el.focus();
      el.setSelectionRange(pos, pos);
    });
    $("#pos-search")?.addEventListener("keydown", e => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      const q = cart.search.trim().toLowerCase();
      const visibles = activos.filter(p => (p.codigo || "").toLowerCase() === q || p.nombre.toLowerCase().includes(q));
      const p = activos.find(x => (x.codigo || "").toLowerCase() === q) || (visibles.length === 1 ? visibles[0] : null);
      if (!p) return toast(q ? "No encontré ese código" : "Escribe o escanea un código", "error");
      cart.search = "";
      if (p.unidad === "kg") { draw(); return pedirPeso(p); }
      const cur = cart.items.get(p.id) || 0;
      if (p.controlaStock && cur + 1 > p.stock) { draw(); return toast(`Solo hay ${qtyU(p.stock, p.unidad)} de ${p.nombre}`, "error"); }
      cart.items.set(p.id, cur + 1);
      draw();
      $("#pos-search")?.focus();
    });
    $$("[data-cat]").forEach(b => (b.onclick = () => { cart.cat = b.dataset.cat; draw(); }));
    const pedirPeso = p => pesoModal(p, cart.items.get(p.id) || 0, kg => {
      kg > 0 ? cart.items.set(p.id, kg) : cart.items.delete(p.id);
      draw();
    });
    $$("[data-add]").forEach(b => (b.onclick = () => {
      const p = db.productos.find(x => x.id === b.dataset.add);
      if (p.unidad === "kg") return pedirPeso(p);
      cart.items.set(p.id, (cart.items.get(p.id) || 0) + 1);
      draw();
    }));
    $$("[data-peso]").forEach(b => (b.onclick = () => pedirPeso(db.productos.find(x => x.id === b.dataset.peso))));
    $$("[data-inc]").forEach(b => (b.onclick = () => {
      const p = db.productos.find(x => x.id === b.dataset.inc);
      const q = cart.items.get(p.id) || 0;
      if (p.controlaStock && q + 1 > p.stock) return toast(`Solo hay ${fmtQty(p.stock)} de ${p.nombre}`, "error");
      cart.items.set(p.id, q + 1);
      draw();
    }));
    $$("[data-dec]").forEach(b => (b.onclick = () => {
      const prod = db.productos.find(x => x.id === b.dataset.dec);
      const q = prod?.unidad === "kg" ? 0 : (cart.items.get(b.dataset.dec) || 0) - 1;
      q > 0 ? cart.items.set(b.dataset.dec, q) : cart.items.delete(b.dataset.dec);
      draw();
    }));
    $("#btn-clear")?.addEventListener("click", () => { cart.items.clear(); cart.descuento = 0; draw(); });
    $("#pos-desc")?.addEventListener("change", e => { cart.descuento = Math.max(0, Number(e.target.value) || 0); draw(); });
    $$("[data-metodo]").forEach(b => (b.onclick = () => { cart.metodo = b.dataset.metodo; draw(); }));
    $("#pos-cliente")?.addEventListener("change", e => {
      if (e.target.value === "__nuevo") {
        clienteModal(null, nuevo => { if (nuevo) cart.clienteId = nuevo.id; draw(); });
      } else cart.clienteId = e.target.value;
    });
    $("#pos-paga")?.addEventListener("input", e => {
      const paga = Number(e.target.value) || 0;
      $("#pos-cambio").innerHTML = paga ? (paga >= total ? `Cambio: <strong class="mono">${fmt(paga - total)}</strong>` : `<span class="neg">Faltan ${fmt(total - paga)}</span>`) : "";
    });
    $("#btn-cobrar")?.addEventListener("click", () => {
      if (cart.metodo === "fiado" && !cart.clienteId) return toast("Elige a qué cliente se le fía", "error");
      const venta = store.registrarVenta({
        items: lines.map(l => ({ id: l.p.id, cantidad: l.cantidad })),
        metodo: cart.metodo,
        clienteId: cart.metodo === "fiado" ? cart.clienteId : null,
        descuento: cart.descuento,
      });
      cart.items.clear();
      cart.descuento = 0;
      cart.clienteId = "";
      draw();
      ticketModal(venta, true);
    });
  };
  draw();
};

function pesoModal(p, actual, done) {
  const disponible = p.controlaStock ? p.stock : Infinity;
  openModal({
    title: p.nombre,
    sub: `${fmt(p.precio)} por kilo${p.controlaStock ? ` · hay ${qtyU(p.stock, "kg")}` : ""}`,
    size: "modal-box--sm",
    body: `
      <div class="segmented">
        <button type="button" class="segmented-btn is-active" data-modo="kg">Por kilos</button>
        <button type="button" class="segmented-btn" data-modo="mxn">Por pesos ($)</button>
      </div>
      <form id="f-peso">
        <div class="form-group">
          <label class="form-label" for="fpz-n" id="fpz-lbl">Peso en báscula (kg)</label>
          <input class="input-field pin-input" style="letter-spacing:0" id="fpz-n" type="number" inputmode="decimal" min="0" step="0.001" value="${actual || ""}" placeholder="0.000" required />
        </div>
        <div class="filter-strip" id="fpz-quick"></div>
        <div class="ticket-total" style="margin-top:4px"><span class="hero-label" id="fpz-otro">Importe</span><span class="amount" id="fpz-res" style="font-size:26px">$0.00</span></div>
        <button type="submit" class="btn-cobrar">${actual ? "Actualizar" : "Agregar al ticket"}</button>
      </form>`,
    onMount(w, close) {
      let modo = "kg";
      const inp = $("#fpz-n", w);
      const quick = { kg: [0.25, 0.5, 1, 1.5, 2], mxn: [50, 100, 150, 200, 300] };
      const kgActual = () => {
        const n = Number(inp.value) || 0;
        return Math.round((modo === "kg" ? n : n / p.precio) * 1000) / 1000;
      };
      const upd = () => {
        const kg = kgActual();
        $("#fpz-otro", w).textContent = modo === "kg" ? "Importe" : "Peso a despachar";
        $("#fpz-res", w).textContent = modo === "kg" ? fmt(Math.round(kg * p.precio * 100) / 100) : `${fmtQty(kg)} kg`;
        $("#fpz-res", w).classList.toggle("neg", kg > disponible);
      };
      const drawQuick = () => {
        $("#fpz-quick", w).innerHTML = quick[modo].map(q => `<button type="button" class="filter-btn" data-q="${q}">${modo === "kg" ? (q < 1 ? `${q * 1000} g` : `${q} kg`) : fmt(q)}</button>`).join("");
        $$("[data-q]", w).forEach(b => (b.onclick = () => { inp.value = b.dataset.q; upd(); }));
      };
      $$("[data-modo]", w).forEach(b => (b.onclick = () => {
        const kg = kgActual();
        modo = b.dataset.modo;
        $$("[data-modo]", w).forEach(x => x.classList.toggle("is-active", x === b));
        $("#fpz-lbl", w).textContent = modo === "kg" ? "Peso en báscula (kg)" : "¿Cuánto quiere el cliente? ($)";
        inp.step = modo === "kg" ? "0.001" : "1";
        inp.value = kg ? (modo === "kg" ? kg : Math.round(kg * p.precio * 100) / 100) : "";
        drawQuick();
        upd();
        inp.focus();
      }));
      inp.oninput = upd;
      drawQuick();
      upd();
      $("#f-peso", w).onsubmit = e => {
        e.preventDefault();
        const kg = kgActual();
        if (kg > disponible) return toast(`Solo hay ${qtyU(disponible, "kg")} de ${p.nombre}`, "error");
        close();
        done(kg);
      };
    },
  });
}

function ticketModal(v, recien = false) {
  const db = store.getDb();
  const cliente = db.clientes.find(c => c.id === v.clienteId);
  openModal({
    title: `Venta #${v.folio}`,
    sub: `${fmtDateTime(v.fecha)} · ${METODOS[v.metodo] || v.metodo}${cliente ? ` · ${esc(cliente.nombre)}` : ""}`,
    size: "modal-box--sm",
    body: `
      ${recien && v.metodo === "codi" ? `<div class="sello-wrap"><img class="animate-stamp" src="./assets/sello-pagado.svg" alt="Venta registrada" /></div>` : recien ? `<div class="notice-bar notice-bar--ok">✓ Venta registrada${v.metodo === "fiado" ? " a cuenta del cliente" : ""} · inventario actualizado</div>` : ""}
      ${v.estado === "cancelada" ? `<div class="notice-bar notice-bar--danger">Venta cancelada · el inventario fue devuelto.</div>` : ""}
      <ul class="mini-list">${v.items.map(l => `<li><span>${qtyU(l.cantidad, unidadDe(l))} · ${esc(l.nombre)}</span><span class="mono">${fmt(Math.round(l.cantidad * l.precio * 100) / 100)}</span></li>`).join("")}
        ${v.descuento ? `<li><span>Descuento</span><span class="mono neg">− ${fmt(v.descuento)}</span></li>` : ""}
        <li><strong>Total</strong><strong class="mono">${fmt(v.total)}</strong></li>
        <li class="muted"><span>Ganancia sobre costo</span><span class="mono">${fmt(v.total - (v.costo || 0))}</span></li>
      </ul>
      <div class="inline-actions" style="margin-top:14px">
        ${!recien && v.estado !== "cancelada" ? `<button type="button" class="btn-outline btn-sm" data-cancel>Cancelar venta</button>` : ""}
        <button type="button" class="btn-ink btn-sm" data-ok>Listo</button>
      </div>`,
    onMount(w, close) {
      $("[data-ok]", w).onclick = close;
      $("[data-cancel]", w)?.addEventListener("click", async () => {
        close();
        if (await confirmModal(`Se cancelará la venta #${v.folio} y se devolverá el inventario.`, { okText: "Cancelar venta", danger: true })) {
          store.cancelarVenta(v.id);
          toast("Venta cancelada", "ok");
          render();

// App instalable y sin internet
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
        }
      });
    },
  });
}

/* ---------- Ventas (historial) ---------- */
const ventasState = { range: "7d", metodo: "", q: "" };

views.ventas = main => {
  const db = store.getDb();
  const draw = () => {
    const list = db.ventas.filter(
      v => inRange(v.fecha, ventasState.range) &&
        (!ventasState.metodo || v.metodo === ventasState.metodo) &&
        (!ventasState.q || String(v.folio) === ventasState.q.replace("#", "") || v.items.some(l => l.nombre.toLowerCase().includes(ventasState.q.toLowerCase())))
    );
    const ok = list.filter(v => v.estado !== "cancelada");
    const total = ok.reduce((s, v) => s + v.total, 0);
    const costo = ok.reduce((s, v) => s + (v.costo || 0), 0);
    main.innerHTML = `
      <div class="view-header">
        <div><h1 class="view-title">Ventas</h1><p class="view-subtitle">Historial, corte por método y cancelaciones.</p></div>
        <button class="btn-outline btn-sm" id="btn-csv">Exportar CSV</button>
      </div>
      <div class="filter-strip">
        ${[["hoy", "Hoy"], ["7d", "7 días"], ["30d", "30 días"], ["mes", "Este mes"], ["todo", "Todo"]].map(([k, l]) => `<button class="filter-btn ${ventasState.range === k ? "is-active" : ""}" data-range="${k}">${l}</button>`).join("")}
      </div>
      <section class="kpi-strip kpi-strip--4">
        <article class="kpi-card"><div class="kpi-label">Total vendido</div><div class="kpi-value">${fmt(total)}</div></article>
        <article class="kpi-card"><div class="kpi-label">Ventas</div><div class="kpi-value">${ok.length}</div></article>
        <article class="kpi-card"><div class="kpi-label">Ticket promedio</div><div class="kpi-value">${fmt(ok.length ? total / ok.length : 0)}</div></article>
        <article class="kpi-card kpi-card--ok"><div class="kpi-label">Ganancia bruta</div><div class="kpi-value">${fmt(total - costo)}</div></article>
      </section>
      <div class="toolbar-row">
        <input class="input-field toolbar-search" id="v-q" placeholder="Buscar folio o producto…" value="${esc(ventasState.q)}" style="flex:1; min-width:180px" />
        <select class="select-field toolbar-select" id="v-metodo">
          <option value="">Todos los métodos</option>
          ${Object.entries(METODOS).map(([k, l]) => `<option value="${k}" ${ventasState.metodo === k ? "selected" : ""}>${l}</option>`).join("")}
        </select>
      </div>
      ${list.length ? `<div class="data-table-wrap"><table class="data-table">
        <thead><tr><th>Folio</th><th>Fecha</th><th>Productos</th><th>Método</th><th class="num">Total</th><th></th></tr></thead>
        <tbody>${list.slice(0, 300).map(v => `
          <tr ${v.estado === "cancelada" ? `style="opacity:.55"` : ""}>
            <td class="mono">#${v.folio}</td>
            <td>${fmtDateTime(v.fecha)}</td>
            <td>${esc(v.items.map(l => `${qtyU(l.cantidad, unidadDe(l))} ${l.nombre}`).join(", "))}</td>
            <td>${v.estado === "cancelada" ? `<span class="tag tag--danger">Cancelada</span>` : `<span class="tag ${v.metodo === "fiado" ? "tag--warn" : v.metodo === "efectivo" ? "tag--muted" : "tag--info"}">${METODOS[v.metodo] || v.metodo}</span>`}</td>
            <td class="num">${fmt(v.total)}</td>
            <td><button class="link-btn" data-ver="${v.id}">Ver</button></td>
          </tr>`).join("")}</tbody></table></div>` : `<div class="empty-box"><h3>Sin ventas en este periodo</h3><p>Registra una desde <a href="#vender">Vender</a>.</p></div>`}`;

    $$("[data-range]").forEach(b => (b.onclick = () => { ventasState.range = b.dataset.range; draw(); }));
    $("#v-metodo").onchange = e => { ventasState.metodo = e.target.value; draw(); };
    $("#v-q").addEventListener("change", e => { ventasState.q = e.target.value.trim(); draw(); });
    $$("[data-ver]").forEach(b => (b.onclick = () => ticketModal(db.ventas.find(v => v.id === b.dataset.ver))));
    $("#btn-csv").onclick = () => {
      download(`ventas-${today()}.csv`, csv([
        ["Folio", "Fecha", "Estado", "Método", "Productos", "Subtotal", "Descuento", "Total", "Costo"],
        ...list.map(v => [v.folio, new Date(v.fecha).toLocaleString("es-MX"), v.estado, METODOS[v.metodo], v.items.map(l => `${qtyU(l.cantidad, unidadDe(l))} ${l.nombre}`).join("; "), v.subtotal, v.descuento, v.total, v.costo]),
      ]), "text/csv");
    };
  };
  draw();
};

/* ---------- Inventario ---------- */
const invState = { tab: "productos", q: "", filtro: "todo" };

views.inventario = main => {
  const db = store.getDb();
  const draw = () => {
    const valorCosto = db.productos.reduce((s, p) => s + (p.controlaStock ? Math.max(0, p.stock) * p.costo : 0), 0);
    const valorVenta = db.productos.reduce((s, p) => s + (p.controlaStock ? Math.max(0, p.stock) * p.precio : 0), 0);
    const bajos = db.productos.filter(p => p.activo && p.controlaStock && p.stock <= p.minimo).length;
    const q = invState.q.toLowerCase();
    const list = db.productos
      .filter(p => !q || p.nombre.toLowerCase().includes(q) || p.categoria.toLowerCase().includes(q) || (p.codigo || "").toLowerCase() === q)
      .filter(p => invState.filtro === "todo" || (invState.filtro === "bajo" ? p.controlaStock && p.stock <= p.minimo : !p.activo))
      .sort((a, b) => a.categoria.localeCompare(b.categoria) || a.nombre.localeCompare(b.nombre));

    main.innerHTML = `
      <div class="view-header">
        <div><h1 class="view-title">Inventario</h1><p class="view-subtitle">Catálogo, existencias, costos y movimientos.</p></div>
        <button class="btn-primary btn-sm" id="btn-nuevo">+ Nuevo producto</button>
      </div>
      <section class="kpi-strip kpi-strip--4">
        <article class="kpi-card"><div class="kpi-label">Productos</div><div class="kpi-value">${db.productos.length}</div></article>
        <article class="kpi-card"><div class="kpi-label">Valor a costo</div><div class="kpi-value">${fmt(valorCosto)}</div></article>
        <article class="kpi-card"><div class="kpi-label">Valor a precio de venta</div><div class="kpi-value">${fmt(valorVenta)}</div></article>
        <article class="kpi-card ${bajos ? "kpi-card--warn" : ""}"><div class="kpi-label">Por resurtir</div><div class="kpi-value">${bajos}</div></article>
      </section>
      <div class="tab-bar">
        <button class="tab-btn ${invState.tab === "productos" ? "is-active" : ""}" data-tab="productos">Productos</button>
        <button class="tab-btn ${invState.tab === "movimientos" ? "is-active" : ""}" data-tab="movimientos">Movimientos</button>
      </div>
      ${invState.tab === "productos" ? `
        <div class="toolbar-row">
          <input class="input-field toolbar-search" id="inv-q" placeholder="Buscar producto, categoría o código…" value="${esc(invState.q)}" style="flex:1; min-width:180px" />
          <div class="filter-strip" style="margin:0">
            ${[["todo", "Todos"], ["bajo", "Stock bajo"], ["inactivo", "Pausados"]].map(([k, l]) => `<button class="filter-btn ${invState.filtro === k ? "is-active" : ""}" data-filtro="${k}">${l}</button>`).join("")}
          </div>
        </div>
        ${list.length ? `<div class="data-table-wrap"><table class="data-table">
          <thead><tr><th>Producto</th><th>Categoría</th><th class="num">Costo</th><th class="num">Precio</th><th class="num">Margen</th><th class="num">Existencia</th><th></th></tr></thead>
          <tbody>${list.map(p => {
            const margen = p.precio ? Math.round(((p.precio - p.costo) / p.precio) * 100) : 0;
            const stockCls = !p.controlaStock ? "stock-text--untracked" : p.stock <= 0 ? "stock-text--out" : p.stock <= p.minimo ? "stock-text--warn" : "";
            return `<tr ${!p.activo ? `style="opacity:.55"` : ""}>
              <td><strong>${esc(p.nombre)}</strong>${p.codigo ? ` <span class="sku-tag">${esc(p.codigo)}</span>` : ""}${!p.activo ? ` <span class="tag tag--muted">Pausado</span>` : ""}</td>
              <td><span class="cat-dot" style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${colorFor(p.categoria)};margin-right:6px"></span>${esc(p.categoria)}</td>
              <td class="num">${fmt(p.costo)}</td>
              <td class="num">${fmt(p.precio)}<span class="muted" style="font-size:11px">${p.unidad === "kg" ? "/kg" : ""}</span></td>
              <td class="num ${margen < 20 ? "neg" : ""}">${margen}%</td>
              <td class="num ${stockCls}">${p.controlaStock ? qtyU(p.stock, p.unidad) : "—"}</td>
              <td><div class="inline-actions">
                ${p.controlaStock ? `<button class="btn-outline btn-xs" data-stock="${p.id}">Stock</button>` : ""}
                <button class="btn-outline btn-xs btn-outline--subtle" data-edit="${p.id}">Editar</button>
              </div></td></tr>`;
          }).join("")}</tbody></table></div>` : `<div class="empty-box"><h3>${db.productos.length ? "Sin resultados" : "Tu catálogo está vacío"}</h3><p>${db.productos.length ? "Prueba con otra búsqueda." : "Agrega tu primer producto con su costo y precio para calcular tus ganancias."}</p></div>`}
      ` : `
        ${db.movimientos.length ? `<div class="data-table-wrap"><table class="data-table">
          <thead><tr><th>Fecha</th><th>Producto</th><th>Tipo</th><th class="num">Cantidad</th><th class="num">Queda</th><th>Nota</th></tr></thead>
          <tbody>${db.movimientos.slice(0, 200).map(m => `<tr>
            <td>${fmtDateTime(m.fecha)}</td><td>${esc(m.nombre)}</td>
            <td><span class="tag ${m.tipo === "venta" ? "tag--info" : m.tipo === "entrada" ? "tag--ok" : m.tipo === "salida" ? "tag--danger" : "tag--muted"}">${m.tipo}</span></td>
            <td class="num ${m.cantidad >= 0 ? "qty-pos pos" : "qty-neg neg"}">${m.cantidad >= 0 ? "+" : ""}${fmtQty(m.cantidad)}</td>
            <td class="num">${fmtQty(m.saldo)}</td><td class="muted">${esc(m.nota)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="empty-box">Sin movimientos todavía.</div>`}
      `}`;

    $("#btn-nuevo").onclick = () => productoModal();
    $$("[data-tab]").forEach(b => (b.onclick = () => { invState.tab = b.dataset.tab; draw(); }));
    $$("[data-filtro]").forEach(b => (b.onclick = () => { invState.filtro = b.dataset.filtro; draw(); }));
    $("#inv-q")?.addEventListener("change", e => { invState.q = e.target.value.trim(); draw(); });
    $$("[data-edit]").forEach(b => (b.onclick = () => productoModal(db.productos.find(p => p.id === b.dataset.edit))));
    $$("[data-stock]").forEach(b => (b.onclick = () => stockModal(db.productos.find(p => p.id === b.dataset.stock))));
  };
  draw();
};

function productoModal(p = null) {
  const db = store.getDb();
  const cats = [...new Set(db.productos.map(x => x.categoria))].sort();
  openModal({
    title: p ? "Editar producto" : "Nuevo producto",
    sub: "El costo te permite ver cuánto ganas realmente en cada venta.",
    body: `
      <form id="f-prod">
        <div class="form-group"><label class="form-label" for="fp-nombre">Nombre</label>
          <input class="input-field" id="fp-nombre" name="nombre" required maxlength="80" value="${esc(p?.nombre)}" /></div>
        <div class="form-group"><label class="form-label" for="fp-cod">Código de barras o clave (opcional)</label>
          <input class="input-field" id="fp-cod" name="codigo" value="${esc(p?.codigo)}" placeholder="Escanéalo o escríbelo" autocomplete="off" /></div>
        <div class="form-group"><label class="form-label" for="fp-cat">Categoría</label>
          <input class="input-field" id="fp-cat" name="categoria" list="cats" value="${esc(p?.categoria || "Pollo")}" />
          <datalist id="cats">${cats.map(c => `<option value="${esc(c)}">`).join("")}</datalist></div>
        <div class="form-group"><label class="form-label">Se vende por</label>
          <div class="segmented" id="fp-unidad" style="margin:0">
            <button type="button" class="segmented-btn ${p?.unidad !== "pza" ? "is-active" : ""}" data-u="kg">Kilo (báscula)</button>
            <button type="button" class="segmented-btn ${p?.unidad === "pza" ? "is-active" : ""}" data-u="pza">Pieza</button>
          </div>
          <input type="hidden" name="unidad" value="${p?.unidad === "pza" ? "pza" : "kg"}" /></div>
        <div class="form-grid">
          <div class="form-group"><label class="form-label" for="fp-costo" data-ul="Costo">Costo ($)</label>
            <input class="input-field" id="fp-costo" name="costo" type="number" min="0" step="0.01" value="${p?.costo ?? ""}" placeholder="0.00" /></div>
          <div class="form-group"><label class="form-label" for="fp-precio" data-ul="Precio de venta">Precio de venta ($)</label>
            <input class="input-field" id="fp-precio" name="precio" type="number" min="0" step="0.01" required value="${p?.precio ?? ""}" placeholder="0.00" /></div>
          ${p ? "" : `<div class="form-group"><label class="form-label" for="fp-stock">Existencia inicial</label>
            <input class="input-field" id="fp-stock" name="stock" type="number" min="0" step="0.001" placeholder="0" /></div>`}
          <div class="form-group"><label class="form-label" for="fp-min">Avisarme cuando queden</label>
            <input class="input-field" id="fp-min" name="minimo" type="number" min="0" step="0.001" value="${p?.minimo ?? 3}" /></div>
        </div>
        <p class="form-help" id="fp-margen"></p>
        <label class="switch-row" style="display:flex; justify-content:flex-start; gap:8px; align-items:center; margin:10px 0"><input type="checkbox" name="controlaStock" ${p?.controlaStock === false ? "" : "checked"} /> Llevar control de existencias</label>
        <label class="switch-row" style="display:flex; justify-content:flex-start; gap:8px; align-items:center; margin:0 0 14px"><input type="checkbox" name="activo" ${p?.activo === false ? "" : "checked"} /> Disponible para vender</label>
        <div class="inline-actions">
          ${p ? `<button type="button" class="link-btn link-btn--danger" data-del style="margin-right:auto">Eliminar</button>` : ""}
          <button type="button" class="btn-outline" data-cancel>Cancelar</button>
          <button type="submit" class="btn-primary">Guardar</button>
        </div>
      </form>`,
    onMount(w, close) {
      const f = $("#f-prod", w);
      const upd = () => {
        const u = f.unidad.value;
        $$("[data-ul]", w).forEach(l => (l.textContent = `${l.dataset.ul} (${u === "kg" ? "$ por kg" : "$ por pieza"})`));
        const c = Number(f.costo.value) || 0, pr = Number(f.precio.value) || 0;
        $("#fp-margen", w).textContent = pr ? `Ganas ${fmt(pr - c)} por ${u === "kg" ? "kilo" : "pieza"} (${Math.round(((pr - c) / pr) * 100)}% de margen).` : "";
      };
      $$("[data-u]", w).forEach(b => (b.onclick = () => {
        f.unidad.value = b.dataset.u;
        $$("[data-u]", w).forEach(x => x.classList.toggle("is-active", x === b));
        upd();
      }));
      f.costo.oninput = f.precio.oninput = upd;
      upd();
      $("[data-cancel]", w).onclick = close;
      $("[data-del]", w)?.addEventListener("click", async () => {
        close();
        if (await confirmModal(`Se eliminará <strong>${esc(p.nombre)}</strong> del catálogo. Las ventas pasadas se conservan.`, { okText: "Eliminar", danger: true })) {
          store.deleteProducto(p.id);
          toast("Producto eliminado", "ok");
          render();

// App instalable y sin internet
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
        }
      });
      f.onsubmit = e => {
        e.preventDefault();
        const d = formData(f);
        store.saveProducto({ ...d, id: p?.id, controlaStock: !!d.controlaStock, activo: !!d.activo });
        close();
        toast(p ? "Producto actualizado" : "Producto agregado", "ok");
        render();

// App instalable y sin internet
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
      };
    },
  });
}

function stockModal(p) {
  openModal({
    title: `Existencias · ${p.nombre}`,
    sub: `Hay <strong class="mono">${qtyU(p.stock, p.unidad)}</strong> en este momento.`,
    size: "modal-box--sm",
    body: `
      <form id="f-stock">
        <div class="segmented" style="grid-template-columns:repeat(3,1fr)">
          <button type="button" class="segmented-btn is-active" data-t="entrada">Entrada</button>
          <button type="button" class="segmented-btn" data-t="salida">Salida</button>
          <button type="button" class="segmented-btn" data-t="ajuste">Conteo</button>
        </div>
        <div class="form-group"><label class="form-label" for="fs-n" id="fs-lbl">Cantidad que entra${p.unidad === "kg" ? " (kg)" : ""}</label>
          <input class="input-field" id="fs-n" name="n" type="number" step="${p.unidad === "kg" ? "0.001" : "1"}" min="0" required /></div>
        <div class="form-group"><label class="form-label" for="fs-nota">Nota (opcional)</label>
          <input class="input-field" id="fs-nota" name="nota"  placeholder="${p.unidad === "kg" ? "Ej. Surtido del proveedor / merma" : "Ej. Compra de abarrotes"}" /></div>
        <div class="inline-actions"><button type="submit" class="btn-primary">Guardar movimiento</button></div>
      </form>`,
    onMount(w, close) {
      let tipo = "entrada";
      const u = p.unidad === "kg" ? " (kg)" : "";
      const lbl = { entrada: `Cantidad que entra${u}`, salida: `Cantidad que sale: merma, uso${u}`, ajuste: `Existencia real pesada / contada${u}` };
      $$("[data-t]", w).forEach(b => (b.onclick = () => {
        tipo = b.dataset.t;
        $$("[data-t]", w).forEach(x => x.classList.toggle("is-active", x === b));
        $("#fs-lbl", w).textContent = lbl[tipo];
      }));
      $("#f-stock", w).onsubmit = e => {
        e.preventDefault();
        const d = formData(e.target);
        store.ajustarStock(p.id, tipo, d.n, d.nota);
        close();
        toast("Existencias actualizadas", "ok");
        render();

// App instalable y sin internet
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
      };
    },
  });
}

/* ---------- Gastos ---------- */
const gastoState = { range: "mes" };

views.gastos = main => {
  const db = store.getDb();
  const draw = () => {
    const list = db.gastos.filter(g => inRange(g.fecha, gastoState.range));
    const total = list.reduce((s, g) => s + g.monto, 0);
    const porCat = GASTO_CATS.map(c => ({ c, t: list.filter(g => g.categoria === c).reduce((s, g) => s + g.monto, 0) })).filter(x => x.t > 0).sort((a, b) => b.t - a.t);
    const m = metricas(gastoState.range);
    main.innerHTML = `
      <div class="view-header">
        <div><h1 class="view-title">Gastos</h1><p class="view-subtitle">Renta, insumos, sueldos… todo lo que sale del negocio.</p></div>
        <button class="btn-primary btn-sm" id="btn-gasto">+ Registrar gasto</button>
      </div>
      <div class="filter-strip">
        ${[["hoy", "Hoy"], ["7d", "7 días"], ["mes", "Este mes"], ["30d", "30 días"], ["todo", "Todo"]].map(([k, l]) => `<button class="filter-btn ${gastoState.range === k ? "is-active" : ""}" data-range="${k}">${l}</button>`).join("")}
      </div>
      <section class="grid-2">
        <article class="panel-card">
          <div class="panel-head"><h2 class="panel-title">Por categoría</h2><span class="mono" style="font-weight:700">${fmt(total)}</span></div>
          ${porCat.length ? `<ul class="mini-list">${porCat.map(x => `<li><span style="flex:1">${x.c}
            <span class="stock-meter" style="display:block; max-width:none"><span class="stock-meter-fill" style="display:block; height:100%; width:${(x.t / total) * 100}%; background:${colorFor(x.c)}"></span></span></span>
            <span class="mono">${fmt(x.t)}</span></li>`).join("")}</ul>` : `<p class="muted" style="margin:0">Sin gastos en este periodo.</p>`}
        </article>
        <article class="card-marco-doble"><div class="card-marco-inner">
          <div class="hero-label">Utilidad del periodo</div>
          <div class="hero-amount ${m.utilidad < 0 ? "is-neg" : ""}">${fmt(m.utilidad)}</div>
          <ul class="mini-list">
            <li><span>Ventas</span><span class="mono">${fmt(m.ingresos)}</span></li>
            <li><span>Costo de lo vendido</span><span class="mono neg">− ${fmt(m.costo)}</span></li>
            <li><span>Gastos de operación</span><span class="mono neg">− ${fmt(m.gastos)}</span></li>
          </ul>
          <p class="form-help" style="margin-top:8px">Las compras al proveedor no se restan dos veces: su costo ya entra en «costo de lo vendido» conforme vendes.</p>
        </div></article>
      </section>
      ${list.length ? `<div class="data-table-wrap"><table class="data-table">
        <thead><tr><th>Fecha</th><th>Concepto</th><th>Categoría</th><th>Pagado con</th><th class="num">Monto</th><th></th></tr></thead>
        <tbody>${list.map(g => `<tr><td>${fmtDate(g.fecha)}</td><td>${esc(g.concepto)}</td><td><span class="tag tag--muted">${esc(g.categoria)}</span></td><td>${METODOS[g.metodo] || g.metodo}</td><td class="num">${fmt(g.monto)}</td>
          <td><button class="link-btn" data-edit="${g.id}">Editar</button></td></tr>`).join("")}</tbody></table></div>` : ""}`;

    $$("[data-range]").forEach(b => (b.onclick = () => { gastoState.range = b.dataset.range; draw(); }));
    $("#btn-gasto").onclick = () => gastoModal();
    $$("[data-edit]").forEach(b => (b.onclick = () => gastoModal(db.gastos.find(g => g.id === b.dataset.edit))));
  };
  draw();
};

function gastoModal(g = null) {
  openModal({
    title: g ? "Editar gasto" : "Registrar gasto",
    size: "modal-box--sm",
    body: `
      <form id="f-gasto">
        <div class="form-group"><label class="form-label" for="fg-c">Concepto</label>
          <input class="input-field" id="fg-c" name="concepto" required maxlength="80" value="${esc(g?.concepto)}" placeholder="Ej. Surtido de pollo del proveedor" /></div>
        <div class="form-grid">
          <div class="form-group"><label class="form-label" for="fg-m">Monto ($)</label>
            <input class="input-field" id="fg-m" name="monto" type="number" min="0" step="0.01" required value="${g?.monto ?? ""}" /></div>
          <div class="form-group"><label class="form-label" for="fg-f">Fecha</label>
            <input class="input-field" id="fg-f" name="fecha" type="date" value="${toLocalInput(g?.fecha || new Date())}" /></div>
          <div class="form-group"><label class="form-label" for="fg-cat">Categoría</label>
            <select class="select-field" id="fg-cat" name="categoria">${GASTO_CATS.map(c => `<option ${g?.categoria === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>
          <div class="form-group"><label class="form-label" for="fg-met">Pagado con</label>
            <select class="select-field" id="fg-met" name="metodo">${["efectivo", "transferencia", "tarjeta"].map(k => `<option value="${k}" ${g?.metodo === k ? "selected" : ""}>${METODOS[k]}</option>`).join("")}</select></div>
        </div>
        <div class="inline-actions">
          ${g ? `<button type="button" class="link-btn link-btn--danger" data-del style="margin-right:auto">Eliminar</button>` : ""}
          <button type="submit" class="btn-primary">Guardar</button>
        </div>
      </form>`,
    onMount(w, close) {
      $("[data-del]", w)?.addEventListener("click", () => { store.deleteGasto(g.id); close(); toast("Gasto eliminado", "ok"); render(); });
      $("#f-gasto", w).onsubmit = e => {
        e.preventDefault();
        const d = formData(e.target);
        const [y, mo, da] = d.fecha.split("-").map(Number);
        const fecha = new Date(y, mo - 1, da, new Date().getHours(), new Date().getMinutes()).toISOString();
        store.saveGasto({ ...d, id: g?.id, fecha });
        close();
        toast("Gasto guardado", "ok");
        render();

// App instalable y sin internet
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
      };
    },
  });
}

/* ---------- Clientes y fiado ---------- */
views.clientes = main => {
  const db = store.getDb();
  const rows = db.clientes.map(c => ({ c, saldo: store.saldoCliente(c.id) })).sort((a, b) => b.saldo - a.saldo);
  const total = rows.reduce((s, r) => s + Math.max(0, r.saldo), 0);
  main.innerHTML = `
    <div class="view-header">
      <div><h1 class="view-title">Clientes y fiado</h1><p class="view-subtitle">Quién te debe, cuánto y sus abonos.</p></div>
      <button class="btn-primary btn-sm" id="btn-cli">+ Nuevo cliente</button>
    </div>
    <section class="kpi-strip">
      <article class="kpi-card"><div class="kpi-label">Clientes</div><div class="kpi-value">${db.clientes.length}</div></article>
      <article class="kpi-card ${total ? "kpi-card--warn" : ""}"><div class="kpi-label">Total por cobrar</div><div class="kpi-value">${fmt(total)}</div></article>
      <article class="kpi-card"><div class="kpi-label">Con adeudo</div><div class="kpi-value">${rows.filter(r => r.saldo > 0).length}</div></article>
    </section>
    ${rows.length ? `<div class="data-table-wrap"><table class="data-table">
      <thead><tr><th>Cliente</th><th>Teléfono</th><th class="num">Debe</th><th></th></tr></thead>
      <tbody>${rows.map(({ c, saldo }) => `<tr>
        <td><strong>${esc(c.nombre)}</strong></td><td class="mono">${esc(c.telefono) || "—"}</td>
        <td class="num ${saldo > 0 ? "neg" : ""}">${fmt(saldo)}</td>
        <td><div class="inline-actions">
          ${saldo > 0 ? `<button class="btn-ink btn-xs" data-abono="${c.id}">Abonar</button>` : ""}
          <button class="btn-outline btn-xs btn-outline--subtle" data-hist="${c.id}">Cuenta</button>
          <button class="btn-outline btn-xs btn-outline--subtle" data-edit="${c.id}">Editar</button>
        </div></td></tr>`).join("")}</tbody></table></div>`
      : `<div class="empty-box"><h3>Sin clientes</h3><p>Agrega clientes para llevar el control de lo que les fías.</p></div>`}`;

  $("#btn-cli").onclick = () => clienteModal(null, () => render());
  $$("[data-edit]").forEach(b => (b.onclick = () => clienteModal(db.clientes.find(c => c.id === b.dataset.edit), () => render())));
  $$("[data-abono]").forEach(b => (b.onclick = () => abonoModal(db.clientes.find(c => c.id === b.dataset.abono))));
  $$("[data-hist]").forEach(b => (b.onclick = () => cuentaModal(db.clientes.find(c => c.id === b.dataset.hist))));
};

function clienteModal(c, after) {
  openModal({
    title: c ? "Editar cliente" : "Nuevo cliente",
    size: "modal-box--sm",
    body: `<form id="f-cli">
      <div class="form-group"><label class="form-label" for="fc-n">Nombre</label><input class="input-field" id="fc-n" name="nombre" required maxlength="60" value="${esc(c?.nombre)}" /></div>
      <div class="form-group"><label class="form-label" for="fc-t">Teléfono</label><input class="input-field" id="fc-t" name="telefono" inputmode="tel" value="${esc(c?.telefono)}" /></div>
      <div class="inline-actions">
        ${c ? `<button type="button" class="link-btn link-btn--danger" data-del style="margin-right:auto">Eliminar</button>` : ""}
        <button type="submit" class="btn-primary">Guardar</button></div>
    </form>`,
    onMount(w, close) {
      $("[data-del]", w)?.addEventListener("click", async () => {
        close();
        if (await confirmModal(`Se eliminará a ${esc(c.nombre)}. Sus ventas quedan en el historial.`, { okText: "Eliminar", danger: true })) {
          store.deleteCliente(c.id);
          after?.();
        }
      });
      $("#f-cli", w).onsubmit = e => {
        e.preventDefault();
        const nuevo = store.saveCliente({ ...formData(e.target), id: c?.id });
        close();
        toast("Cliente guardado", "ok");
        after?.(nuevo);
      };
    },
  });
}

function abonoModal(c) {
  const saldo = store.saldoCliente(c.id);
  openModal({
    title: `Abono de ${c.nombre}`,
    sub: `Debe <strong class="mono">${fmt(saldo)}</strong>`,
    size: "modal-box--sm",
    body: `<form id="f-ab">
      <div class="form-group"><label class="form-label" for="fa-m">Monto</label><input class="input-field" id="fa-m" name="monto" type="number" min="0.01" step="0.01" max="${saldo}" value="${saldo}" required /></div>
      <div class="form-group"><label class="form-label" for="fa-met">Método</label><select class="select-field" id="fa-met" name="metodo">${["efectivo", "transferencia", "tarjeta", "codi"].map(k => `<option value="${k}">${METODOS[k]}</option>`).join("")}</select></div>
      <div class="inline-actions"><button type="submit" class="btn-primary">Registrar abono</button></div></form>`,
    onMount(w, close) {
      $("#f-ab", w).onsubmit = e => {
        e.preventDefault();
        const d = formData(e.target);
        store.registrarAbono(c.id, d.monto, d.metodo);
        close();
        toast("Abono registrado", "ok");
        render();

// App instalable y sin internet
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
      };
    },
  });
}

function cuentaModal(c) {
  const db = store.getDb();
  const movs = [
    ...db.ventas.filter(v => v.clienteId === c.id && v.metodo === "fiado").map(v => ({ fecha: v.fecha, txt: `Venta #${v.folio}${v.estado === "cancelada" ? " (cancelada)" : ""}`, m: v.estado === "cancelada" ? 0 : v.total })),
    ...db.abonos.filter(a => a.clienteId === c.id).map(a => ({ fecha: a.fecha, txt: `Abono · ${METODOS[a.metodo] || a.metodo}`, m: -a.monto })),
  ].sort((a, b) => b.fecha.localeCompare(a.fecha));
  openModal({
    title: `Cuenta de ${c.nombre}`,
    sub: `Saldo: <strong class="mono">${fmt(store.saldoCliente(c.id))}</strong>`,
    size: "modal-box--sm",
    body: movs.length ? `<ul class="mini-list">${movs.map(x => `<li><span>${fmtDate(x.fecha)} · ${esc(x.txt)}</span><span class="mono ${x.m < 0 ? "pos" : ""}">${x.m < 0 ? "− " : ""}${fmt(Math.abs(x.m))}</span></li>`).join("")}</ul>` : `<p class="muted">Sin movimientos.</p>`,
  });
}

/* ---------- Ajustes ---------- */
views.ajustes = main => {
  const db = store.getDb();
  const n = db.negocio;
  main.innerHTML = `
    <div class="view-header"><div><h1 class="view-title">Ajustes y respaldo</h1><p class="view-subtitle">Tu información se guarda solo en este dispositivo y navegador.</p></div></div>
    <div class="settings-grid">
      <article class="panel-card">
        <h2 class="panel-title" style="margin-bottom:12px">Mi negocio</h2>
        <form id="f-neg">
          <div class="form-group"><label class="form-label" for="an-n">Nombre del negocio</label><input class="input-field" id="an-n" name="nombre" value="${esc(n.nombre)}" maxlength="60" /></div>
          <div class="form-group"><label class="form-label" for="an-d">Tu nombre</label><input class="input-field" id="an-d" name="dueno" value="${esc(n.dueno)}" maxlength="60" /></div>
          <div class="form-grid">
            <div class="form-group"><label class="form-label" for="an-g">Giro</label><input class="input-field" id="an-g" name="giro" value="${esc(n.giro)}" /></div>
            <div class="form-group"><label class="form-label" for="an-t">Teléfono</label><input class="input-field" id="an-t" name="telefono" value="${esc(n.telefono)}" /></div>
          </div>
          <div class="form-group"><label class="form-label" for="an-dir">Dirección</label><input class="input-field" id="an-dir" name="direccion" value="${esc(n.direccion)}" /></div>
          <button type="submit" class="btn-primary">Guardar</button>
        </form>
      </article>

      <div style="display:grid; gap:14px; align-content:start">
        <article class="panel-card">
          <h2 class="panel-title" style="margin-bottom:6px">PIN de acceso</h2>
          <p class="form-help" style="margin-bottom:10px">${db.pinHash ? "Tu panel pide PIN al abrirse." : "Protege tu panel con un PIN de 4 a 6 dígitos para que nadie más vea tus números."}</p>
          <form id="f-pin" class="toolbar-row" style="margin:0">
            <input class="input-field" name="pin" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" placeholder="Nuevo PIN" style="max-width:150px" autocomplete="new-password" type="password" />
            <button type="submit" class="btn-ink btn-sm">${db.pinHash ? "Cambiar PIN" : "Activar PIN"}</button>
            ${db.pinHash ? `<button type="button" class="link-btn link-btn--danger" id="btn-nopin">Quitar PIN</button>` : ""}
          </form>
        </article>

        <article class="panel-card">
          <h2 class="panel-title" style="margin-bottom:6px">Respaldo</h2>
          <p class="form-help" style="margin-bottom:10px">Descarga un archivo con todos tus datos para guardarlo o pasarlo a otro dispositivo.</p>
          <div class="inline-actions" style="justify-content:flex-start">
            <button class="btn-outline btn-sm" id="btn-exp">Exportar respaldo</button>
            <label class="btn-outline btn-sm" style="cursor:pointer">Importar respaldo<input type="file" id="in-imp" accept="application/json,.json" hidden /></label>
          </div>
        </article>

        <article class="panel-card danger-zone">
          <h2 class="panel-title" style="margin-bottom:6px">Zona de cuidado</h2>
          <div class="inline-actions" style="justify-content:flex-start">
            <button class="btn-outline btn-sm" id="btn-demo">Cargar datos de ejemplo</button>
            <button class="btn-primary btn-sm" id="btn-reset">Borrar todo</button>
          </div>
        </article>
      </div>
    </div>`;

  $("#f-neg").onsubmit = e => {
    e.preventDefault();
    store.saveNegocio(formData(e.target));
    toast("Datos del negocio guardados", "ok");
    render();

// App instalable y sin internet
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
  };
  $("#f-pin").onsubmit = async e => {
    e.preventDefault();
    const pin = e.target.pin.value.trim();
    if (!/^\d{4,6}$/.test(pin)) return toast("El PIN debe tener de 4 a 6 números", "error");
    await store.setPin(pin);
    sessionStorage.setItem("amb_admin_unlocked", "1");
    toast("PIN guardado", "ok");
    render();

// App instalable y sin internet
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
  };
  $("#btn-nopin")?.addEventListener("click", async () => { await store.setPin(null); toast("PIN desactivado", "ok"); render(); });
  $("#btn-exp").onclick = () => download(`respaldo-${(n.nombre || "negocio").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${today()}.json`, store.exportJson());
  $("#in-imp").onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    if (!(await confirmModal("Importar reemplaza <strong>todos</strong> los datos actuales por los del archivo.", { okText: "Importar", danger: true }))) return;
    try {
      store.importJson(await file.text());
      toast("Respaldo importado", "ok");
      render();

// App instalable y sin internet
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
    } catch (err) {
      toast(err.message || "No se pudo leer el archivo", "error");
    }
  };
  $("#btn-demo").onclick = async () => {
    if (!store.isEmpty() && !(await confirmModal("Los datos de ejemplo reemplazan lo que tienes ahora.", { okText: "Cargar ejemplo", danger: true }))) return;
    store.cargarEjemplo();
    toast("Datos de ejemplo cargados", "ok");
    location.hash = "#resumen";
    render();

// App instalable y sin internet
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
  };
  $("#btn-reset").onclick = async () => {
    if (!(await confirmModal("Se borrarán productos, ventas, gastos y clientes de este dispositivo. Exporta un respaldo antes si lo necesitas.", { okText: "Borrar todo", danger: true }))) return;
    store.resetAll();
    toast("Datos borrados", "ok");
    render();

// App instalable y sin internet
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
  };
};

/* =========================== Bloqueo con PIN =========================== */

function renderLock(main) {
  document.body.classList.add("is-locked");
  main.innerHTML = `
    <div class="lock-stage"><div class="lock-card card-marco-doble"><div class="card-marco-inner">
      <img src="./assets/isotipo-ambulante.svg" alt="" />
      <h1>${esc(store.getDb().negocio.nombre || "Mi negocio")}</h1>
      <p class="muted" style="margin:0 0 16px">Escribe tu PIN para entrar</p>
      <form id="f-lock">
        <input class="input-field pin-input" name="pin" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password" aria-label="PIN" required autofocus />
        <button type="submit" class="btn-cobrar" style="margin-top:12px">Entrar</button>
      </form>
    </div></div></div>`;
  const f = $("#f-lock");
  f.pin.focus();
  f.onsubmit = async e => {
    e.preventDefault();
    if (await store.checkPin(f.pin.value.trim())) {
      sessionStorage.setItem("amb_admin_unlocked", "1");
      document.body.classList.remove("is-locked");
      render();

// App instalable y sin internet
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
    } else {
      toast("PIN incorrecto", "error");
      f.pin.value = "";
      f.pin.focus();
    }
  };
}

/* =========================== Shell y router =========================== */

function renderOwner() {
  const n = store.getDb().negocio;
  const name = n.dueno || "Administrador";
  $("#owner-name").textContent = name;
  $("#owner-store").textContent = n.nombre || "Mi negocio";
  $("#owner-avatar").textContent = name.split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase() || "AD";
  document.title = `${n.nombre || "Mi negocio"} — Admin`;
}

function render() {
  const main = $("#app-main");
  const db = store.getDb();
  if (db.pinHash && sessionStorage.getItem("amb_admin_unlocked") !== "1") return renderLock(main);
  document.body.classList.remove("is-locked");
  const route = (location.hash || "#resumen").replace(/^#\/?/, "").split("/")[0] || "resumen";
  const view = views[route] || views.resumen;
  $$("[data-route]").forEach(a => {
    const active = a.dataset.route === (views[route] ? route : "resumen");
    a.classList.toggle("is-active", active);
    if (active) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  renderOwner();
  view(main);
}

let lastRoute = location.hash;
window.addEventListener("hashchange", () => {
  if (location.hash !== lastRoute) window.scrollTo(0, 0);
  lastRoute = location.hash;
  render();

// App instalable y sin internet
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
});

// Menú móvil
const sidebar = $("#app-sidebar");
const backdrop = $("#sidebar-backdrop");
const btnMenu = $("#btn-mobile-menu");
const closeMenu = () => {
  sidebar.classList.remove("is-open");
  btnMenu.setAttribute("aria-expanded", "false");
  backdrop.hidden = true;
};
btnMenu.onclick = () => {
  const open = sidebar.classList.toggle("is-open");
  btnMenu.setAttribute("aria-expanded", String(open));
  backdrop.hidden = !open;
};
$("#btn-close-menu").onclick = closeMenu;
backdrop.onclick = closeMenu;
sidebar.addEventListener("click", e => e.target.closest("a[href]") && closeMenu());

$("#btn-lock").onclick = () => {
  if (!store.getDb().pinHash) {
    toast("Primero activa un PIN en Ajustes", "ink");
    location.hash = "#ajustes";
    return;
  }
  sessionStorage.removeItem("amb_admin_unlocked");
  closeMenu();
  render();

// App instalable y sin internet
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
};

render();

// App instalable y sin internet
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
