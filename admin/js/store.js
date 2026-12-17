/**
 * Almacén local del panel personal.
 * Todo vive en localStorage de este dispositivo: sin servidor, sin cuentas.
 * Respalda con Ajustes → Exportar respaldo (JSON).
 */

const KEY = "amboolante_admin_v1";

const EMPTY = () => ({
  version: 1,
  negocio: { nombre: "Mi negocio", dueno: "", giro: "", telefono: "", direccion: "" },
  pinHash: null,
  productos: [],
  ventas: [],
  gastos: [],
  clientes: [],
  abonos: [],
  movimientos: [],
  folio: 0,
});

let db = load();
const listeners = new Set();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return EMPTY();
    return { ...EMPTY(), ...JSON.parse(raw) };
  } catch {
    return EMPTY();
  }
}

function persist() {
  localStorage.setItem(KEY, JSON.stringify(db));
  listeners.forEach(fn => fn(db));
}

export const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);

export function getDb() {
  return db;
}

export function isEmpty() {
  return !db.productos.length && !db.ventas.length && !db.gastos.length;
}

export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/* ----------------------------- Negocio ----------------------------- */

export function saveNegocio(data) {
  db.negocio = { ...db.negocio, ...data };
  persist();
}

/* ----------------------------- PIN ----------------------------- */

async function hashPin(pin) {
  const text = `amboolante:${pin}`;
  if (crypto.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
  }
  let h = 0;
  for (const ch of text) h = (Math.imul(31, h) + ch.charCodeAt(0)) | 0;
  return `f${h}`;
}

export async function setPin(pin) {
  db.pinHash = pin ? await hashPin(pin) : null;
  persist();
}

export async function checkPin(pin) {
  if (!db.pinHash) return true;
  return (await hashPin(pin)) === db.pinHash;
}

/* ----------------------------- Productos ----------------------------- */

export function saveProducto(p) {
  const clean = {
    nombre: String(p.nombre || "").trim(),
    categoria: String(p.categoria || "General").trim() || "General",
    costo: Math.max(0, Number(p.costo) || 0),
    precio: Math.max(0, Number(p.precio) || 0),
    minimo: Math.max(0, Number(p.minimo) || 0),
    controlaStock: p.controlaStock !== false,
    activo: p.activo !== false,
  };
  if (p.id) {
    const cur = db.productos.find(x => x.id === p.id);
    Object.assign(cur, clean);
  } else {
    const nuevo = { id: uid(), stock: 0, creado: new Date().toISOString(), ...clean };
    db.productos.push(nuevo);
    const inicial = Number(p.stock) || 0;
    if (inicial) movimiento(nuevo, "entrada", inicial, "Existencia inicial");
  }
  persist();
}

export function deleteProducto(id) {
  db.productos = db.productos.filter(p => p.id !== id);
  persist();
}

function movimiento(prod, tipo, cantidad, nota = "", fecha = new Date().toISOString()) {
  // cantidad con signo: + entra, - sale
  prod.stock = Math.round((Number(prod.stock || 0) + cantidad) * 1000) / 1000;
  db.movimientos.unshift({ id: uid(), fecha, productoId: prod.id, nombre: prod.nombre, tipo, cantidad, nota, saldo: prod.stock });
  if (db.movimientos.length > 2000) db.movimientos.length = 2000;
}

export function ajustarStock(id, tipo, cantidad, nota) {
  const prod = db.productos.find(p => p.id === id);
  if (!prod) return;
  const n = Number(cantidad) || 0;
  if (tipo === "entrada") movimiento(prod, "entrada", Math.abs(n), nota || "Compra / resurtido");
  else if (tipo === "salida") movimiento(prod, "salida", -Math.abs(n), nota || "Merma / uso interno");
  else movimiento(prod, "ajuste", n - prod.stock, nota || "Conteo físico");
  persist();
}

/* ----------------------------- Ventas ----------------------------- */

export function registrarVenta({ items, metodo, clienteId, nota, descuento = 0, fecha }) {
  const when = fecha || new Date().toISOString();
  const lineas = items.map(it => {
    const prod = db.productos.find(p => p.id === it.id);
    return {
      productoId: it.id,
      nombre: prod?.nombre || it.nombre,
      cantidad: it.cantidad,
      precio: it.precio ?? prod?.precio ?? 0,
      costo: prod?.costo ?? 0,
    };
  });
  const subtotal = lineas.reduce((s, l) => s + l.cantidad * l.precio, 0);
  const desc = Math.min(Math.max(0, Number(descuento) || 0), subtotal);
  db.folio += 1;
  const venta = {
    id: uid(),
    folio: db.folio,
    fecha: when,
    items: lineas,
    subtotal,
    descuento: desc,
    total: Math.round((subtotal - desc) * 100) / 100,
    costo: lineas.reduce((s, l) => s + l.cantidad * l.costo, 0),
    metodo,
    clienteId: clienteId || null,
    nota: nota || "",
    estado: "ok",
  };
  db.ventas.unshift(venta);
  for (const l of lineas) {
    const prod = db.productos.find(p => p.id === l.productoId);
    if (prod && prod.controlaStock) movimiento(prod, "venta", -l.cantidad, `Venta #${venta.folio}`, when);
  }
  persist();
  return venta;
}

export function cancelarVenta(id) {
  const v = db.ventas.find(x => x.id === id);
  if (!v || v.estado === "cancelada") return;
  v.estado = "cancelada";
  for (const l of v.items) {
    const prod = db.productos.find(p => p.id === l.productoId);
    if (prod && prod.controlaStock) movimiento(prod, "entrada", l.cantidad, `Cancelación venta #${v.folio}`);
  }
  persist();
}

/* ----------------------------- Gastos ----------------------------- */

export function saveGasto(g) {
  const clean = {
    concepto: String(g.concepto || "").trim(),
    categoria: g.categoria || "Otros",
    monto: Math.max(0, Number(g.monto) || 0),
    metodo: g.metodo || "efectivo",
    fecha: g.fecha || new Date().toISOString(),
  };
  if (g.id) Object.assign(db.gastos.find(x => x.id === g.id), clean);
  else db.gastos.unshift({ id: uid(), ...clean });
  db.gastos.sort((a, b) => b.fecha.localeCompare(a.fecha));
  persist();
}

export function deleteGasto(id) {
  db.gastos = db.gastos.filter(g => g.id !== id);
  persist();
}

/* ----------------------------- Clientes / fiado ----------------------------- */

export function saveCliente(c) {
  const clean = { nombre: String(c.nombre || "").trim(), telefono: String(c.telefono || "").trim(), nota: c.nota || "" };
  if (c.id) Object.assign(db.clientes.find(x => x.id === c.id), clean);
  else {
    const nuevo = { id: uid(), ...clean };
    db.clientes.push(nuevo);
    persist();
    return nuevo;
  }
  persist();
}

export function deleteCliente(id) {
  db.clientes = db.clientes.filter(c => c.id !== id);
  persist();
}

export function registrarAbono(clienteId, monto, metodo = "efectivo") {
  db.abonos.unshift({ id: uid(), clienteId, monto: Math.max(0, Number(monto) || 0), metodo, fecha: new Date().toISOString() });
  persist();
}

export function saldoCliente(id) {
  const fiado = db.ventas
    .filter(v => v.clienteId === id && v.metodo === "fiado" && v.estado !== "cancelada")
    .reduce((s, v) => s + v.total, 0);
  const abonado = db.abonos.filter(a => a.clienteId === id).reduce((s, a) => s + a.monto, 0);
  return Math.round((fiado - abonado) * 100) / 100;
}

/* ----------------------------- Respaldo ----------------------------- */

export function exportJson() {
  return JSON.stringify({ ...db, exportado: new Date().toISOString() }, null, 2);
}

export function importJson(text) {
  const data = JSON.parse(text);
  if (!data || !Array.isArray(data.productos) || !Array.isArray(data.ventas)) {
    throw new Error("El archivo no parece un respaldo de Amboolante Admin.");
  }
  db = { ...EMPTY(), ...data };
  delete db.exportado;
  persist();
}

export function resetAll() {
  const pin = db.pinHash;
  db = EMPTY();
  db.pinHash = pin;
  persist();
}

/* ----------------------------- Datos de ejemplo ----------------------------- */

export function cargarEjemplo() {
  const pin = db.pinHash;
  db = EMPTY();
  db.pinHash = pin;
  db.negocio = { nombre: "Antojitos La Esquina", dueno: "María López", giro: "Comida y bebidas", telefono: "55 1234 5678", direccion: "Av. Juárez 120, CDMX" };

  const base = [
    ["Taco de pastor", "Tacos", 7, 18, 200, 40],
    ["Taco de suadero", "Tacos", 8, 20, 160, 40],
    ["Quesadilla", "Antojitos", 12, 35, 80, 15],
    ["Gordita de chicharrón", "Antojitos", 11, 30, 60, 15],
    ["Tlacoyo", "Antojitos", 9, 28, 50, 10],
    ["Agua de horchata 1L", "Bebidas", 8, 25, 40, 10],
    ["Refresco 600 ml", "Bebidas", 13, 22, 48, 12],
    ["Café de olla", "Bebidas", 4, 18, 9, 10],
    ["Orden de guacamole", "Extras", 14, 40, 20, 5],
  ];
  for (const [nombre, categoria, costo, precio, stock, minimo] of base) {
    const p = { id: uid(), nombre, categoria, costo, precio, minimo, stock: 0, controlaStock: true, activo: true, creado: new Date().toISOString() };
    db.productos.push(p);
    movimiento(p, "entrada", stock, "Existencia inicial", daysAgo(15, 8));
  }

  db.clientes = [
    { id: uid(), nombre: "Don Beto (taller)", telefono: "55 2222 1111", nota: "" },
    { id: uid(), nombre: "Lupita — oficina", telefono: "55 3333 4444", nota: "" },
  ];

  // Ventas de 14 días con patrón determinista
  let seed = 7;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  const metodos = ["efectivo", "efectivo", "efectivo", "transferencia", "tarjeta", "codi"];
  for (let d = 13; d >= 0; d--) {
    const nVentas = 6 + Math.floor(rnd() * 8) + (d % 7 === 1 || d % 7 === 2 ? 5 : 0);
    for (let i = 0; i < nVentas; i++) {
      const hour = 8 + Math.floor(rnd() * 12);
      const items = [];
      const lines = 1 + Math.floor(rnd() * 3);
      for (let k = 0; k < lines; k++) {
        const p = db.productos[Math.floor(rnd() * db.productos.length)];
        if (items.find(x => x.id === p.id)) continue;
        items.push({ id: p.id, cantidad: 1 + Math.floor(rnd() * 3) });
      }
      const fiado = rnd() < 0.02;
      registrarVentaRaw({
        items,
        metodo: fiado ? "fiado" : metodos[Math.floor(rnd() * metodos.length)],
        clienteId: fiado ? db.clientes[Math.floor(rnd() * 2)].id : null,
        fecha: daysAgo(d, hour, Math.floor(rnd() * 60)),
      });
    }
    if (d % 4 === 0) {
      for (const p of db.productos) {
        if (p.stock < p.minimo * 2 && p.nombre !== "Café de olla") movimiento(p, "entrada", p.minimo * 4, "Resurtido", daysAgo(d, 7));
      }
    }
  }

  const gastos = [
    [13, "Renta del local (quincena)", "Renta", 1500],
    [10, "Gas", "Servicios", 520],
    [7, "Luz CFE", "Servicios", 310],
    [5, "Ayudante (semana)", "Sueldos", 1400],
    [3, "Desechables", "Insumos", 260],
    [1, "Servilletas y salsas", "Insumos", 180],
    [0, "Hielo", "Insumos", 60],
  ];
  for (const [d, concepto, categoria, monto] of gastos) {
    db.gastos.push({ id: uid(), concepto, categoria, monto, metodo: "efectivo", fecha: daysAgo(d, 9) });
  }
  db.gastos.sort((a, b) => b.fecha.localeCompare(a.fecha));
  db.ventas.sort((a, b) => b.fecha.localeCompare(a.fecha));
  db.movimientos.sort((a, b) => b.fecha.localeCompare(a.fecha));
  db.abonos.push({ id: uid(), clienteId: db.clientes[0].id, monto: 50, metodo: "efectivo", fecha: daysAgo(2, 18) });
  persist();
}

function registrarVentaRaw({ items, metodo, clienteId, fecha }) {
  items = items.filter(it => (db.productos.find(p => p.id === it.id)?.stock ?? 0) >= it.cantidad);
  if (!items.length) return null;
  const lineas = items.map(it => {
    const prod = db.productos.find(p => p.id === it.id);
    return { productoId: prod.id, nombre: prod.nombre, cantidad: it.cantidad, precio: prod.precio, costo: prod.costo };
  });
  const total = lineas.reduce((s, l) => s + l.cantidad * l.precio, 0);
  db.folio += 1;
  const venta = {
    id: uid(), folio: db.folio, fecha, items: lineas, subtotal: total, descuento: 0, total,
    costo: lineas.reduce((s, l) => s + l.cantidad * l.costo, 0), metodo, clienteId, nota: "", estado: "ok",
  };
  db.ventas.unshift(venta);
  for (const l of lineas) {
    const prod = db.productos.find(p => p.id === l.productoId);
    movimiento(prod, "venta", -l.cantidad, `Venta #${venta.folio}`, fecha);
  }
  return venta;
}

function daysAgo(d, hour = 12, min = 0) {
  const t = new Date();
  t.setDate(t.getDate() - d);
  t.setHours(hour, min, 0, 0);
  if (t > new Date()) t.setTime(Date.now() - 60_000 * (60 - min));
  return t.toISOString();
}
