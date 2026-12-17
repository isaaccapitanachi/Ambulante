/**
 * Almacén local del panel personal.
 * Todo vive en localStorage de este dispositivo: sin servidor, sin cuentas.
 * Respalda con Ajustes → Exportar respaldo (JSON).
 */

const KEY = "amboolante_admin_v1";

const EMPTY = () => ({
  version: 1,
  negocio: { nombre: "Mi pollería", dueno: "", giro: "Pollería", telefono: "", direccion: "" },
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
    unidad: p.unidad === "kg" ? "kg" : "pza",
    codigo: String(p.codigo || "").trim(),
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
      unidad: prod?.unidad || "pza",
      cantidad: Math.round(it.cantidad * 1000) / 1000,
      precio: it.precio ?? prod?.precio ?? 0,
      costo: prod?.costo ?? 0,
    };
  });
  const subtotal = Math.round(lineas.reduce((s, l) => s + l.cantidad * l.precio, 0) * 100) / 100;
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
  db.negocio = { nombre: "Pollería La Granja", dueno: "Pancho Ramírez", giro: "Pollería", telefono: "55 1234 5678", direccion: "Mercado Morelos, local 14" };

  // [nombre, categoría, unidad, costo, precio, surtido, mínimo, cantidades típicas, código]
  // Pollo crudo: se surte diario. Abarrotes: se surten cada semana.
  const base = [
    ["Pollo entero", "Pollo", "kg", 46, 62, 45, 8, [1.8, 2, 2.2, 2.5], "P01"],
    ["Pechuga", "Pollo", "kg", 88, 125, 18, 4, [0.5, 1, 1, 1.5], "P02"],
    ["Pierna y muslo", "Pollo", "kg", 52, 75, 16, 4, [0.5, 1, 1, 2], "P03"],
    ["Alas", "Pollo", "kg", 58, 85, 8, 2, [0.5, 1, 1], "P04"],
    ["Milanesa de pechuga", "Pollo", "kg", 112, 160, 6, 2, [0.5, 0.5, 1], "P05"],
    ["Molleja e hígado", "Menudencias", "kg", 34, 55, 4, 1, [0.25, 0.5, 0.5], "M01"],
    ["Patas", "Menudencias", "kg", 18, 32, 4, 1, [0.5, 1], "M02"],
    ["Huacal / carcasa", "Menudencias", "kg", 14, 28, 6, 1, [0.5, 1, 1], "M03"],
    ["Huevo blanco", "Abarrotes", "kg", 31, 44, 40, 6, [0.5, 1, 1], "A01"],
    ["Aceite vegetal 1 L", "Abarrotes", "pza", 34, 45, 24, 6, [1, 1, 2], "A02"],
    ["Arroz 1 kg", "Abarrotes", "pza", 24, 34, 20, 5, [1, 1, 2], "A03"],
    ["Frijol negro 1 kg", "Abarrotes", "pza", 32, 44, 20, 5, [1, 1], "A04"],
    ["Sopa de pasta 200 g", "Abarrotes", "pza", 8, 13, 48, 10, [1, 2, 3], "A05"],
    ["Puré de tomate 210 g", "Abarrotes", "pza", 9, 14, 36, 8, [1, 2], "A06"],
    ["Consomé de pollo en cubos", "Abarrotes", "pza", 14, 22, 24, 6, [1, 1], "A07"],
    ["Sal de mesa 1 kg", "Abarrotes", "pza", 12, 18, 12, 3, [1], "A08"],
    ["Refresco de cola 2 L", "Bebidas", "pza", 29, 40, 24, 6, [1, 1, 2], "B01"],
    ["Agua natural 1.5 L", "Bebidas", "pza", 9, 15, 24, 6, [1, 2], "B02"],
  ];
  const meta = new Map();
  for (const [nombre, categoria, unidad, costo, precio, surtido, minimo, pesos, codigo] of base) {
    const p = { id: uid(), nombre, categoria, unidad, costo, precio, minimo, codigo, stock: 0, controlaStock: true, activo: true, creado: new Date().toISOString() };
    db.productos.push(p);
    meta.set(p.id, { surtido, pesos, diario: categoria === "Pollo" || categoria === "Menudencias" });
  }

  db.clientes = [
    { id: uid(), nombre: "Fonda Doña Mary", telefono: "55 2222 1111", nota: "Pide pechuga diario" },
    { id: uid(), nombre: "Taquería El Güero", telefono: "55 3333 4444", nota: "" },
    { id: uid(), nombre: "Sra. Lupita (vecina)", telefono: "55 4444 5555", nota: "" },
  ];

  let seed = 11;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  const pick = arr => arr[Math.floor(rnd() * arr.length)];
  const metodos = ["efectivo", "efectivo", "efectivo", "efectivo", "transferencia", "tarjeta", "codi"];
  // Qué tanto se vende cada producto (el pollo es lo principal)
  const pesosProducto = [7, 6, 6, 2, 2, 1, 1, 1, 3, 1.2, 1, 1, 1.5, 0.8, 0.8, 0.4, 1.5, 1];
  const elegir = () => {
    let r = rnd() * pesosProducto.reduce((a, b) => a + b, 0);
    for (let i = 0; i < pesosProducto.length; i++) if ((r -= pesosProducto[i]) < 0) return db.productos[i];
    return db.productos[0];
  };

  for (let d = 13; d >= 0; d--) {
    // Surtido de la mañana: el pollo diario; los abarrotes cada lunes
    const lunes = new Date(daysAgo(d)).getDay() === 1 || d === 13;
    let compraPollo = 0;
    let compraAbarrotes = 0;
    for (const p of db.productos) {
      const m = meta.get(p.id);
      if (!m.diario && !lunes) continue;
      const falta = Math.max(0, Math.round((m.surtido - p.stock) * 10) / 10);
      if (falta > 0) {
        movimiento(p, "entrada", falta, m.diario ? "Surtido del proveedor de pollo" : "Compra de abarrotes", daysAgo(d, 7));
        if (m.diario) compraPollo += falta * p.costo;
        else compraAbarrotes += falta * p.costo;
      }
    }
    db.gastos.push({ id: uid(), concepto: "Surtido de pollo (proveedor)", categoria: "Compra de mercancía", monto: Math.round(compraPollo), metodo: "efectivo", fecha: daysAgo(d, 7) });
    if (compraAbarrotes) db.gastos.push({ id: uid(), concepto: "Abarrotes (mayoreo)", categoria: "Compra de mercancía", monto: Math.round(compraAbarrotes), metodo: "transferencia", fecha: daysAgo(d, 7, 30) });

    // Merma del día anterior (pollo fresco que ya no se vende)
    if (d % 3 === 0) {
      const p = db.productos[1];
      if (p.stock > 0.5) movimiento(p, "salida", -0.5, "Merma", daysAgo(d, 7, 5));
    }

    const finDeSemana = [0, 6].includes(new Date(daysAgo(d)).getDay());
    const nVentas = 18 + Math.floor(rnd() * 10) + (finDeSemana ? 10 : 0);
    for (let i = 0; i < nVentas; i++) {
      const hour = 8 + Math.floor(rnd() * 9);
      const items = [];
      const lines = 1 + Math.floor(rnd() * 2.2);
      for (let k = 0; k < lines; k++) {
        const p = elegir();
        if (items.find(x => x.id === p.id)) continue;
        items.push({ id: p.id, cantidad: pick(meta.get(p.id).pesos) });
      }
      const fiado = rnd() < 0.04;
      registrarVentaRaw({
        items,
        metodo: fiado ? "fiado" : pick(metodos),
        clienteId: fiado ? pick(db.clientes.slice(0, 2)).id : null,
        fecha: daysAgo(d, hour, Math.floor(rnd() * 60)),
      });
    }
  }

  const gastos = [
    [13, "Renta del local (quincena)", "Renta", 2200],
    [12, "Bolsas para pollo y abarrotes", "Insumos", 280],
    [10, "Bolsas y papel encerado", "Insumos", 320],
    [7, "Luz CFE (refrigeración)", "Servicios", 720],
    [6, "Ayudante (semana)", "Sueldos", 1600],
    [5, "Mantenimiento del refrigerador", "Mantenimiento", 450],
    [4, "Hielo y sal", "Insumos", 140],
    [3, "Afilado de cuchillos", "Mantenimiento", 150],
  ];
  for (const [d, concepto, categoria, monto] of gastos) {
    db.gastos.push({ id: uid(), concepto, categoria, monto, metodo: "efectivo", fecha: daysAgo(d, 9) });
  }
  db.gastos.sort((a, b) => b.fecha.localeCompare(a.fecha));
  db.ventas.sort((a, b) => b.fecha.localeCompare(a.fecha));
  db.movimientos.sort((a, b) => b.fecha.localeCompare(a.fecha));
  db.abonos.push({ id: uid(), clienteId: db.clientes[0].id, monto: 300, metodo: "efectivo", fecha: daysAgo(2, 18) });
  persist();
}

function registrarVentaRaw({ items, metodo, clienteId, fecha }) {
  items = items.filter(it => (db.productos.find(p => p.id === it.id)?.stock ?? 0) >= it.cantidad);
  if (!items.length) return null;
  const lineas = items.map(it => {
    const prod = db.productos.find(p => p.id === it.id);
    return { productoId: prod.id, nombre: prod.nombre, unidad: prod.unidad, cantidad: it.cantidad, precio: prod.precio, costo: prod.costo };
  });
  const total = Math.round(lineas.reduce((s, l) => s + l.cantidad * l.precio, 0) * 100) / 100;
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
