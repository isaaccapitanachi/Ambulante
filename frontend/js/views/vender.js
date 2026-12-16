/**
 * Vistas 17 y 18: Punto de Venta (Vender) y Carrito / Resumen de venta.
 * Conectado en vivo a PostgreSQL + Pey CoDi vía Railway:
 * - GET /api/products?activo=true
 * - GET /api/categories
 * - GET /api/shifts/current & POST /api/shifts/open
 * - GET /api/reports/daily
 * - Reutiliza Modal 13 (openProductQuickModal) y Checkout 19-23 (openCheckoutFlow).
 */

import { api, escapeHtml, formatDateTime, formatMoney, formatQty } from "../api.js";
import { STORAGE_KEYS } from "../config.js";
import { openCheckoutFlow } from "../components/checkout-modal.js";
import { openProductQuickModal, pickProductColor } from "../components/product-quick-modal.js";
import { showToast } from "../components/toast.js";
import { openCloseShiftModal, openScheduleModal } from "./ventas.js";

const FALLBACK_CAT_COLORS = ["#C83E2B", "#1B3A7A", "#1E6B3A", "#C9821E", "#7C4A1F", "#9E2257", "#4A5568"];

function getCategoryColor(catId, idx = 0) {
  try {
    const map = JSON.parse(localStorage.getItem(STORAGE_KEYS.categoryColors) || "{}");
    return map[String(catId)] || FALLBACK_CAT_COLORS[idx % FALLBACK_CAT_COLORS.length];
  } catch {
    return FALLBACK_CAT_COLORS[idx % FALLBACK_CAT_COLORS.length];
  }
}

export async function renderVenderView(container, ctx) {
  const state = {
    products: [],
    categories: [],
    shift: null,
    paymentSetup: null,
    todayTotal: 0,
    search: "",
    categoryFilter: "",
    cart: [], // [{ key, producto_id, codigo_producto, name, unit_price, quantity, max_stock }]
    discount: 0,
    notes: "",
    mobileCartOpen: false,
  };

  container.innerHTML = `
    <div class="view-header"><h1 class="view-title">Vender</h1></div>
    <div class="empty-box">Cargando punto de venta desde PostgreSQL…</div>
  `;

  async function fetchPosData() {
    const [products, categories, shiftRes, daily, paymentSetup] = await Promise.all([
      api.listProducts({ activo: true }),
      api.listCategories(false),
      api.getCurrentShift().catch(() => ({ jornada: null })),
      api.getDailyReport().catch(() => ({ kpis: { total_ingresos: 0 } })),
      api.getPaymentSetup().catch(() => null),
    ]);
    state.products = products;
    state.categories = categories;
    state.shift = shiftRes?.jornada || null;
    state.todayTotal = Number(daily?.kpis?.total_ingresos || 0);
    state.paymentSetup = paymentSetup;
  }

  try {
    await fetchPosData();
  } catch (err) {
    container.innerHTML = `
      <div class="view-header"><h1 class="view-title">Vender</h1></div>
      <div class="notice-bar notice-bar--danger">
        <span>No se pudo cargar el punto de venta: ${escapeHtml(err.message)}</span>
        <button type="button" id="btn-retry-pos" class="btn-outline btn-xs">Reintentar</button>
      </div>
    `;
    container.querySelector("#btn-retry-pos")?.addEventListener("click", () =>
      renderVenderView(container, ctx)
    );
    return;
  }

  function addToCart(product, qtyToAdd = 1) {
    const tracks = Boolean(product.controla_inventario);
    const maxStock = tracks ? Math.floor(Number(product.existencia || 0)) : 9999;
    if (tracks && maxStock <= 0) {
      showToast(`"${product.nombre}" está agotado.`, "error");
      return;
    }

    const key = `prod_${product.id}`;
    const existing = state.cart.find((c) => c.key === key);
    if (existing) {
      const next = existing.quantity + qtyToAdd;
      if (tracks && next > maxStock) {
        showToast(`Solo quedan ${maxStock} unidades de ${product.nombre}.`, "error");
        return;
      }
      existing.quantity = next;
    } else {
      if (tracks && qtyToAdd > maxStock) {
        showToast(`Solo quedan ${maxStock} unidades de ${product.nombre}.`, "error");
        return;
      }
      state.cart.push({
        key,
        producto_id: product.id,
        codigo_producto: product.codigo || null,
        name: product.nombre,
        unit_price: Number(product.precio_venta || 0),
        quantity: qtyToAdd,
        max_stock: maxStock,
        tracks_stock: tracks,
      });
    }
    render();
  }

  function addCustomAmountItem(concept, amount) {
    const cleanAmt = Math.round(Number(amount) * 100) / 100;
    if (!Number.isFinite(cleanAmt) || cleanAmt <= 0) return;
    state.cart.push({
      key: `custom_${Date.now()}`,
      producto_id: null,
      codigo_producto: "LIBRE",
      name: concept.trim() || "Cobro libre",
      unit_price: cleanAmt,
      quantity: 1,
      max_stock: 999,
      tracks_stock: false,
    });
    render();
  }

  function adjustCartItem(key, delta) {
    const idx = state.cart.findIndex((c) => c.key === key);
    if (idx === -1) return;
    const item = state.cart[idx];
    const next = item.quantity + delta;
    if (next <= 0) {
      state.cart.splice(idx, 1);
    } else if (item.tracks_stock && next > item.max_stock) {
      showToast(`Máximo disponible: ${item.max_stock}`, "error");
      return;
    } else {
      item.quantity = next;
    }
    render();
  }

  function getCartTotals() {
    const count = state.cart.reduce((s, it) => s + it.quantity, 0);
    const subtotal = Math.round(state.cart.reduce((s, it) => s + it.unit_price * it.quantity, 0) * 100) / 100;
    const disc = Math.min(subtotal, Math.max(0, Math.round((Number(state.discount) || 0) * 100) / 100));
    const total = Math.round((subtotal - disc) * 100) / 100;
    return { count, subtotal, disc, total };
  }

  function openStartShiftModal() {
    const root = document.getElementById("modal-root");
    root.innerHTML = `
      <div class="modal-backdrop" id="modal-shift-bg">
        <div class="modal-box modal-box--sm" role="dialog" aria-modal="true" aria-labelledby="open-shift-title">
          <div class="modal-head">
            <div>
              <h2 id="open-shift-title">Abrir jornada del día</h2>
              <p class="modal-sub">Indica con cuánto efectivo de cambio inicias en caja.</p>
            </div>
            <button type="button" class="modal-close" data-close aria-label="Cerrar">×</button>
          </div>
          <form id="form-open-shift">
            <div class="form-group">
              <label class="form-label" for="shift-cash-init">Efectivo inicial (MXN)</label>
              <input id="shift-cash-init" class="input-field" type="number" min="0" step="0.01" value="300.00" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="shift-notes">Nota (opcional)</label>
              <input id="shift-notes" class="input-field" maxlength="500" placeholder="Ej. Turno mañana tianguis" />
            </div>
            <button type="submit" class="btn-primary" style="width: 100%;">Abrir jornada</button>
          </form>
        </div>
      </div>
    `;
    const close = () => {
      root.innerHTML = "";
    };
    root.querySelector("[data-close]")?.addEventListener("click", close);
    root.querySelector("#modal-shift-bg")?.addEventListener("click", (e) => {
      if (e.target.id === "modal-shift-bg") close();
    });
    root.querySelector("#form-open-shift")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector("button[type='submit']");
      btn.disabled = true;
      try {
        await api.openShift({
          efectivo_inicial: Number(root.querySelector("#shift-cash-init").value || 0).toFixed(2),
          notas: root.querySelector("#shift-notes").value.trim() || null,
        });
        close();
        showToast("Jornada abierta correctamente", "ok");
        await fetchPosData();
        render();
      } catch (err) {
        showToast(err.message, "error");
        btn.disabled = false;
      }
    });
  }

  function openCustomAmountModal() {
    const root = document.getElementById("modal-root");
    root.innerHTML = `
      <div class="modal-backdrop" id="modal-custom-bg">
        <div class="modal-box modal-box--sm" role="dialog" aria-modal="true" aria-labelledby="custom-amt-title">
          <div class="modal-head">
            <div>
              <h2 id="custom-amt-title">Agregar monto libre</h2>
              <p class="modal-sub">Útil para ventas rápidas o una prueba CoDi de $0.01 MXN.</p>
            </div>
            <button type="button" class="modal-close" data-close aria-label="Cerrar">×</button>
          </div>
          <form id="form-custom-amt">
            <div class="form-group">
              <label class="form-label" for="custom-concept">Concepto</label>
              <input id="custom-concept" class="input-field" maxlength="120" value="Cobro rápido" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="custom-amount">Monto (MXN)</label>
              <input id="custom-amount" class="input-field" type="number" min="0.01" max="8000" step="0.01" placeholder="0.01" required />
              <div class="bill-chips">
                <button type="button" class="bill-chip" data-quick-amt="0.01">$0.01 (Prueba CoDi)</button>
                <button type="button" class="bill-chip" data-quick-amt="10.00">$10</button>
                <button type="button" class="bill-chip" data-quick-amt="25.00">$25</button>
                <button type="button" class="bill-chip" data-quick-amt="50.00">$50</button>
              </div>
            </div>
            <button type="submit" class="btn-primary" style="width: 100%;">Agregar a la venta</button>
          </form>
        </div>
      </div>
    `;
    const close = () => {
      root.innerHTML = "";
    };
    root.querySelector("[data-close]")?.addEventListener("click", close);
    root.querySelector("#modal-custom-bg")?.addEventListener("click", (e) => {
      if (e.target.id === "modal-custom-bg") close();
    });
    root.querySelectorAll("[data-quick-amt]").forEach((b) => {
      b.addEventListener("click", () => {
        root.querySelector("#custom-amount").value = b.dataset.quickAmt;
        if (b.dataset.quickAmt === "0.01") {
          root.querySelector("#custom-concept").value = "Prueba CoDi";
        }
      });
    });
    root.querySelector("#form-custom-amt")?.addEventListener("submit", (e) => {
      e.preventDefault();
      addCustomAmountItem(
        root.querySelector("#custom-concept").value,
        root.querySelector("#custom-amount").value
      );
      close();
    });
  }

  function render() {
    const totals = getCartTotals();
    const cartQtyByProdId = new Map(
      state.cart.filter((c) => c.producto_id).map((c) => [String(c.producto_id), c.quantity])
    );

    const filtered = state.products.filter((p) => {
      if (state.search.trim()) {
        const q = state.search.trim().toLowerCase();
        if (!`${p.nombre || ""} ${p.codigo || ""}`.toLowerCase().includes(q)) return false;
      }
      if (state.categoryFilter && String(p.categoria_id || "__none__") !== state.categoryFilter) {
        return false;
      }
      return true;
    });

    const catById = new Map(
      state.categories.map((c, idx) => [String(c.id), { ...c, _color: getCategoryColor(c.id, idx) }])
    );

    const groups = new Map();
    for (const p of filtered) {
      const key = p.categoria_id ? String(p.categoria_id) : "__none__";
      if (!groups.has(key)) {
        const cat = catById.get(key);
        groups.set(key, {
          name: cat ? cat.nombre : "Sin categoría",
          marca: cat?.marca || "",
          color: cat ? cat._color : "#6B6258",
          items: [],
        });
      }
      groups.get(key).items.push(p);
    }

    container.innerHTML = `
      <div class="pos-layout">
        <!-- Columna izquierda: Catálogo táctil (Vista 17) -->
        <div class="pos-main-col">
          <div class="pos-header-row">
            <h1 class="view-title">Vender</h1>
            <div class="pos-today-badge">Hoy: <span>${formatMoney(state.todayTotal)}</span></div>
          </div>

          <!-- Estado de jornada del propietario -->
          ${
            state.shift
              ? `<div class="shift-banner">
                  <div class="shift-banner-info">
                    <strong><span class="status-dot" style="background: var(--nopal);"></span> Jornada abierta</strong>
                    <span>Desde ${escapeHtml(formatDateTime(state.shift.abierta_en))} · Fondo inicial: ${formatMoney(state.shift.efectivo_inicial)}</span>
                  </div>
                  <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    <button type="button" id="btn-pos-schedule" class="btn-outline btn-xs">Horario</button>
                    <button type="button" id="btn-pos-close-shift" class="btn-outline btn-xs">Cerrar y hacer corte</button>
                  </div>
                </div>`
              : `<div class="shift-banner shift-banner--closed">
                  <div class="shift-banner-info">
                    <strong><span class="status-dot" style="background: var(--cempasuchil);"></span> Negocio cerrado</strong>
                    <span>Abre tu jornada para llevar el control exacto del corte de caja del día.</span>
                  </div>
                  <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    <button type="button" id="btn-pos-schedule" class="btn-outline btn-xs">Horario</button>
                    <button type="button" id="btn-open-shift" class="btn-ink btn-xs">Abrir negocio</button>
                  </div>
                </div>`
          }

          ${
            state.paymentSetup && !state.paymentSetup.codi_enabled
              ? (() => {
                  const pb = state.paymentSetup.primary_bank_account;
                  const validating = pb && pb.proveedor_cuenta_id && ["pendiente", "validando"].includes(pb.estado);
                  return `<div class="notice-bar notice-bar--warn" style="margin-bottom: 12px;">
                    <span>
                      ${
                        validating
                          ? `<strong>CoDi en validación con Banxico:</strong> tu cuenta ${escapeHtml(pb.banco)} (${escapeHtml(pb.cuenta_enmascarada)}) fue registrada en Pey (${escapeHtml(pb.proveedor_cuenta_id)}) y espera activación. Ya puedes cobrar en efectivo.`
                          : `<strong>CoDi pendiente de validación en Pey:</strong> ya puedes vender en efectivo; registra y valida tu CLABE en Pey para cobrar con QR CoDi directo a tu cuenta.`
                      }
                    </span>
                    <a href="#vinculacion-pey" class="btn-outline btn-xs">${validating ? "Ver estado Pey" : "Validar en Pey"}</a>
                  </div>`;
                })()
              : ""
          }

          <div class="pos-toolbar">
            <input type="search" id="pos-search" class="input-field" placeholder="Buscar producto o código…" value="${escapeHtml(state.search)}" />
            <button type="button" id="btn-custom-amount" class="btn-outline btn-sm">+ Monto libre</button>
          </div>

          <!-- Filtros de categoría -->
          <div class="filter-strip" role="group" aria-label="Categorías">
            <button type="button" class="filter-btn ${state.categoryFilter === "" ? "is-active" : ""}" data-pos-cat="">Todo</button>
            ${state.categories
              .map(
                (c) =>
                  `<button type="button" class="filter-btn ${state.categoryFilter === String(c.id) ? "is-active" : ""}" data-pos-cat="${c.id}">${escapeHtml(c.nombre)}</button>`
              )
              .join("")}
          </div>

          ${
            filtered.length === 0
              ? `<div class="empty-box">
                  <h3>No hay productos para vender</h3>
                  <p style="margin: 0 0 12px;">Agrega productos en Inventario o usa «+ Monto libre» para cobrar directo.</p>
                  <a href="#inventario" class="btn-outline">Ir a Inventario</a>
                </div>`
              : Array.from(groups.values())
                  .map(
                    (g) => `
                  <section class="category-group">
                    <div class="category-group-head">
                      <span class="category-bar" style="background: ${g.color};"></span>
                      <h3>${escapeHtml(g.name)}</h3>
                      ${g.marca ? `<span class="category-brand">${escapeHtml(g.marca)}</span>` : ""}
                    </div>
                    <div class="pos-grid">
                      ${g.items
                        .map((p) => {
                          const tracks = Boolean(p.controla_inventario);
                          const stock = Number(p.existencia || 0);
                          const out = tracks && stock <= 0;
                          const inCartQty = cartQtyByProdId.get(String(p.id)) || 0;
                          const bg = pickProductColor(p, g.color);
                          const letter = (p.nombre || "P").trim().charAt(0).toUpperCase();
                          const stockText = !tracks
                            ? "Sin control"
                            : out
                              ? "Agotado"
                              : `${formatQty(stock)} disp.`;
                          return `
                            <div class="pos-tile ${inCartQty > 0 ? "is-selected" : ""} ${out ? "is-out" : ""}" role="button" tabindex="${out ? "-1" : "0"}" data-pos-add="${p.id}">
                              ${inCartQty > 0 ? `<span class="pos-tile-qty-badge">${inCartQty}</span>` : ""}
                              <div class="pos-tile-top">
                                <div class="pos-tile-avatar" style="background: ${bg};">
                                  ${p.imagen_url ? `<img src="${escapeHtml(p.imagen_url)}" alt="${escapeHtml(p.nombre)}" />` : escapeHtml(letter)}
                                </div>
                                <div class="pos-tile-name">${escapeHtml(p.nombre)}</div>
                              </div>
                              <div class="pos-tile-bottom">
                                <div>
                                  <span class="pos-tile-price">${formatMoney(p.precio_venta)}</span>
                                  <span class="pos-tile-stock" style="${out ? "color: var(--terracota); font-weight: 700;" : ""}">${stockText}</span>
                                </div>
                                <button type="button" class="pos-tile-detail-btn" data-pos-detail="${p.id}">Detalle</button>
                              </div>
                            </div>
                          `;
                        })
                        .join("")}
                    </div>
                  </section>
                `
                  )
                  .join("")
          }
        </div>

        <!-- Columna derecha: Carrito "Tu venta" (Vista 18) -->
        <aside class="cart-panel ${state.mobileCartOpen ? "is-mobile-open" : ""}" aria-label="Resumen de tu venta">
          <div class="cart-head">
            <h2>Tu venta</h2>
            <div style="display:flex; align-items:center; gap:8px;">
              <span class="sku-tag">CODI · SPEI</span>
              ${
                state.mobileCartOpen
                  ? `<button type="button" id="btn-close-mobile-cart" class="modal-close" aria-label="Cerrar carrito">×</button>`
                  : ""
              }
            </div>
          </div>

          <div class="cart-items">
            ${
              state.cart.length === 0
                ? `<div class="cart-empty">Toca un producto para agregarlo a la venta.</div>`
                : state.cart
                    .map(
                      (it) => `
                  <div class="cart-item">
                    <div class="cart-item-top">
                      <span class="cart-item-name">${escapeHtml(it.name)}</span>
                      <span class="cart-item-line-total">${formatMoney(it.unit_price * it.quantity)}</span>
                    </div>
                    <div class="cart-item-controls">
                      <span class="cart-item-unit">${it.quantity} × ${formatMoney(it.unit_price)}</span>
                      <div class="mini-stepper">
                        <button type="button" class="mini-step-btn" data-cart-dec="${escapeHtml(it.key)}" aria-label="Quitar uno">−</button>
                        <span class="mini-step-qty">${it.quantity}</span>
                        <button type="button" class="mini-step-btn" data-cart-inc="${escapeHtml(it.key)}" aria-label="Agregar uno">+</button>
                      </div>
                    </div>
                  </div>
                `
                    )
                    .join("")
            }
          </div>

          ${
            state.cart.length > 0
              ? `<div class="cart-extras">
                  <div>
                    <label for="cart-discount">Descuento ($)</label>
                    <input id="cart-discount" class="input-field" type="number" min="0" max="${totals.subtotal}" step="0.50" value="${state.discount || ""}" placeholder="0.00" />
                  </div>
                  <div>
                    <label for="cart-notes">Nota (opcional)</label>
                    <input id="cart-notes" class="input-field" maxlength="200" value="${escapeHtml(state.notes)}" placeholder="Sin cebolla…" />
                  </div>
                </div>`
              : ""
          }

          <div class="cart-footer">
            <div class="cart-summary-row">
              <span class="cart-count">${totals.count} ${totals.count === 1 ? "artículo" : "artículos"}</span>
              <span class="cart-total">${formatMoney(totals.total)}</span>
            </div>
            <button type="button" id="btn-start-checkout" class="btn-primary" style="width: 100%;" ${totals.total > 0 ? "" : "disabled"}>
              Cobrar (Efectivo, CoDi o mixto)
            </button>
            <button type="button" id="btn-clear-cart" class="cart-clear-btn" ${state.cart.length > 0 ? "" : "disabled"}>
              Vaciar
            </button>
          </div>
        </aside>
      </div>

      <!-- Barra flotante de carrito para móvil -->
      <button type="button" id="btn-mobile-cart-bar" class="mobile-cart-bar" ${state.cart.length === 0 ? "hidden" : ""}>
        <span>Tu venta (${totals.count} ${totals.count === 1 ? "art." : "arts."})</span>
        <strong>Cobrar ${formatMoney(totals.total)} →</strong>
      </button>
    `;

    // Listeners
    container.querySelector("#btn-open-shift")?.addEventListener("click", openStartShiftModal);
    container.querySelector("#btn-pos-schedule")?.addEventListener("click", () => openScheduleModal());
    container.querySelector("#btn-pos-close-shift")?.addEventListener("click", () =>
      openCloseShiftModal(async () => {
        await fetchPosData();
        render();
      })
    );
    container.querySelector("#btn-custom-amount")?.addEventListener("click", openCustomAmountModal);

    container.querySelector("#pos-search")?.addEventListener("input", (e) => {
      state.search = e.target.value;
      render();
      const inp = container.querySelector("#pos-search");
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });

    container.querySelectorAll("[data-pos-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.categoryFilter = btn.dataset.posCat;
        render();
      });
    });

    const prodById = new Map(state.products.map((p) => [String(p.id), p]));

    container.querySelectorAll("[data-pos-add]").forEach((tile) => {
      tile.addEventListener("click", (e) => {
        if (e.target.closest("[data-pos-detail]")) return;
        const p = prodById.get(tile.dataset.posAdd);
        if (p) addToCart(p, 1);
      });
    });

    container.querySelectorAll("[data-pos-detail]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const p = prodById.get(btn.dataset.posDetail);
        if (!p) return;
        const cat = p.categoria_id ? catById.get(String(p.categoria_id)) : null;
        openProductQuickModal(p, {
          categoryColor: cat?._color,
          onAdd: (prod, qty) => addToCart(prod, qty),
        });
      });
    });

    container.querySelectorAll("[data-cart-dec]").forEach((btn) => {
      btn.addEventListener("click", () => adjustCartItem(btn.dataset.cartDec, -1));
    });
    container.querySelectorAll("[data-cart-inc]").forEach((btn) => {
      btn.addEventListener("click", () => adjustCartItem(btn.dataset.cartInc, 1));
    });

    container.querySelector("#cart-discount")?.addEventListener("change", (e) => {
      state.discount = Math.max(0, Number(e.target.value) || 0);
      render();
    });
    container.querySelector("#cart-notes")?.addEventListener("input", (e) => {
      state.notes = e.target.value;
    });

    container.querySelector("#btn-clear-cart")?.addEventListener("click", () => {
      state.cart = [];
      state.discount = 0;
      state.notes = "";
      state.mobileCartOpen = false;
      render();
    });

    container.querySelector("#btn-mobile-cart-bar")?.addEventListener("click", () => {
      state.mobileCartOpen = true;
      render();
    });
    container.querySelector("#btn-close-mobile-cart")?.addEventListener("click", () => {
      state.mobileCartOpen = false;
      render();
    });

    container.querySelector("#btn-start-checkout")?.addEventListener("click", () => {
      if (state.cart.length === 0) return;
      state.mobileCartOpen = false;
      openCheckoutFlow({
        items: state.cart,
        discount: state.discount,
        notes: state.notes,
        businessName: ctx.state?.business?.nombre_comercial || "Amboolante",
        paymentSetup: state.paymentSetup,
        onSaleCompleted: async () => {
          state.cart = [];
          state.discount = 0;
          state.notes = "";
          await fetchPosData();
          render();
        },
      });
    });
  }

  render();
}
