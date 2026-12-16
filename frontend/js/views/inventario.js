/**
 * Vistas 10, 11, 11b, 12, 14a, 14b, 15 y 16: Módulo completo de Catálogo e Inventario.
 * Conectado en vivo a PostgreSQL vía Railway:
 * - GET /api/inventory/summary
 * - GET/POST/PUT/PATCH/DELETE /api/products
 * - GET/POST/PUT/PATCH /api/categories
 * - POST /api/products/{id}/movements
 * - GET /api/inventory/movements
 */

import {
  api,
  escapeHtml,
  formatDateTime,
  formatMoney,
  formatQty,
} from "../api.js";
import { STORAGE_KEYS } from "../config.js";
import { openProductQuickModal, pickProductColor } from "../components/product-quick-modal.js";
import { showToast } from "../components/toast.js";

const CATEGORY_SWATCHES = [
  "#C83E2B", // Terracota
  "#1B3A7A", // Talavera
  "#1E6B3A", // Nopal
  "#C9821E", // Cempasúchil
  "#7C4A1F", // Barro
  "#9E2257", // Bugambilia
  "#4A5568", // Pizarra
];

function loadCategoryColors() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEYS.categoryColors) || "{}");
  } catch {
    return {};
  }
}

function saveCategoryColor(catId, color) {
  const map = loadCategoryColors();
  map[String(catId)] = color;
  localStorage.setItem(STORAGE_KEYS.categoryColors, JSON.stringify(map));
}

function getCategoryColor(catId, index = 0) {
  const map = loadCategoryColors();
  return map[String(catId)] || CATEGORY_SWATCHES[index % CATEGORY_SWATCHES.length];
}

export async function renderInventarioView(container, ctx, initialTab = "productos") {
  const state = {
    tab: initialTab || "productos",
    summary: null,
    products: [],
    categories: [],
    movements: [],
    // Filtros productos
    search: "",
    categoryFilter: "",
    statusFilter: "todo",
    // Filtros categorías
    catSearch: "",
    // Filtros movimientos
    movPeriod: "todo",
    movProduct: "",
    movType: "",
  };

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Inventario</h1>
      </div>
    </div>
    <div class="empty-box">Cargando catálogo e inventario desde PostgreSQL…</div>
  `;

  async function fetchAll() {
    const [summary, products, categories, movements] = await Promise.all([
      api.inventorySummary(),
      api.listProducts(),
      api.listCategories(true),
      api.listMovements({ limit: 200 }),
    ]);
    state.summary = summary;
    state.products = products;
    state.categories = categories;
    state.movements = movements;
  }

  try {
    await fetchAll();
  } catch (err) {
    container.innerHTML = `
      <div class="view-header"><h1 class="view-title">Inventario</h1></div>
      <div class="notice-bar notice-bar--danger">
        <span>Error al cargar el inventario: ${escapeHtml(err.message)}</span>
        <button type="button" id="btn-retry-inv" class="btn-outline btn-xs">Reintentar</button>
      </div>
    `;
    container.querySelector("#btn-retry-inv")?.addEventListener("click", () =>
      renderInventarioView(container, ctx, state.tab)
    );
    return;
  }

  function render() {
    const sum = state.summary || {};
    const totalCount = state.products.length;
    const porSurtir = Number(sum.por_surtir || 0);

    container.innerHTML = `
      <div class="view-header">
        <div>
          <h1 class="view-title">Inventario</h1>
        </div>
        <div class="view-counter">${totalCount} ${totalCount === 1 ? "producto" : "productos"}</div>
      </div>

      <!-- KPIs -->
      <section class="kpi-strip" aria-label="Resumen del inventario">
        <article class="kpi-card">
          <div class="kpi-label">Piezas</div>
          <div class="kpi-value">${formatQty(sum.total_unidades)}</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label">Valor</div>
          <div class="kpi-value">${formatMoney(sum.valor_inventario)}</div>
        </article>
        <article class="kpi-card ${porSurtir > 0 ? "kpi-card--warn" : ""}">
          <div class="kpi-label">Por surtir</div>
          <div class="kpi-value">${porSurtir}</div>
        </article>
      </section>

      <div class="notice-bar notice-bar--ok">
        <span>Sincronizado en tiempo real con PostgreSQL: cada venta en efectivo o CoDi confirmado descuenta existencias automáticamente.</span>
      </div>

      <!-- Pestañas -->
      <div class="tab-bar" role="tablist">
        <button type="button" role="tab" class="tab-btn ${state.tab === "productos" ? "is-active" : ""}" data-tab="productos" aria-selected="${state.tab === "productos"}">
          Productos
        </button>
        <button type="button" role="tab" class="tab-btn ${state.tab === "categorias" ? "is-active" : ""}" data-tab="categorias" aria-selected="${state.tab === "categorias"}">
          Categorías (${state.categories.length})
        </button>
        <button type="button" role="tab" class="tab-btn ${state.tab === "movimientos" ? "is-active" : ""}" data-tab="movimientos" aria-selected="${state.tab === "movimientos"}">
          Movimientos
        </button>
      </div>

      <div id="inv-tab-body"></div>

      ${
        state.tab === "productos"
          ? `<button type="button" id="btn-fab-add-product" class="btn-primary fab-add">+ Agregar producto</button>`
          : ""
      }
    `;

    // Navegación entre pestañas
    container.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.tab = btn.dataset.tab;
        const hashTarget =
          state.tab === "productos"
            ? "#inventario"
            : state.tab === "categorias"
              ? "#inventario/categorias"
              : "#inventario/movimientos";
        if (window.location.hash !== hashTarget) {
          history.replaceState(null, "", hashTarget);
        }
        render();
      });
    });

    container.querySelector("#btn-fab-add-product")?.addEventListener("click", () => {
      openProductFormModal(null, state.categories, async () => {
        await fetchAll();
        render();
      });
    });

    const body = container.querySelector("#inv-tab-body");
    if (state.tab === "productos") {
      renderProductsTab(body);
    } else if (state.tab === "categorias") {
      renderCategoriesTab(body);
    } else {
      renderMovementsTab(body);
    }
  }

  /* ========================================================================
     PESTAÑA 1: PRODUCTOS (Vista 10)
     ======================================================================== */
  function renderProductsTab(body) {
    const lowStockItems = state.products.filter(
      (p) => p.activo && p.controla_inventario && Number(p.existencia) <= Number(p.existencia_minima)
    );

    const filtered = state.products.filter((p) => {
      if (state.search.trim()) {
        const q = state.search.trim().toLowerCase();
        const hay = `${p.nombre || ""} ${p.codigo || ""} ${p.descripcion || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (state.categoryFilter) {
        if (state.categoryFilter === "__none__") {
          if (p.categoria_id !== null) return false;
        } else if (String(p.categoria_id) !== state.categoryFilter) {
          return false;
        }
      }
      const stock = Number(p.existencia || 0);
      const minStock = Number(p.existencia_minima || 0);
      if (state.statusFilter === "activos" && !p.activo) return false;
      if (state.statusFilter === "inactivos" && p.activo) return false;
      if (state.statusFilter === "por_acabarse" && !(p.controla_inventario && stock > 0 && stock <= minStock))
        return false;
      if (state.statusFilter === "agotados" && !(p.controla_inventario && stock <= 0)) return false;
      if (state.statusFilter === "sin_control" && p.controla_inventario) return false;
      return true;
    });

    // Agrupar por categoría
    const catById = new Map(state.categories.map((c, idx) => [String(c.id), { ...c, _color: getCategoryColor(c.id, idx) }]));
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

    const filterDefs = [
      ["todo", "Todo"],
      ["activos", "Activos"],
      ["inactivos", "Inactivos"],
      ["por_acabarse", "Por acabarse"],
      ["agotados", "Agotados"],
      ["sin_control", "Sin control de inventario"],
    ];

    body.innerHTML = `
      <div class="toolbar-row">
        <input type="search" id="inv-search" class="input-field toolbar-search" placeholder="Buscar por nombre o código" value="${escapeHtml(state.search)}" />
        <select id="inv-cat-select" class="select-field toolbar-select" aria-label="Filtrar por categoría">
          <option value="">Todas las categorías</option>
          ${state.categories
            .map(
              (c) =>
                `<option value="${c.id}" ${state.categoryFilter === String(c.id) ? "selected" : ""}>${escapeHtml(c.nombre)}</option>`
            )
            .join("")}
          <option value="__none__" ${state.categoryFilter === "__none__" ? "selected" : ""}>Sin categoría</option>
        </select>
      </div>

      <div class="filter-strip" role="group" aria-label="Filtros de estado">
        ${filterDefs
          .map(
            ([key, label]) =>
              `<button type="button" class="filter-btn ${state.statusFilter === key ? "is-active" : ""}" data-status-filter="${key}">${label}</button>`
          )
          .join("")}
      </div>

      ${
        lowStockItems.length > 0
          ? `<div class="notice-bar notice-bar--warn">
              <span><strong>▲ ${lowStockItems.length} ${lowStockItems.length === 1 ? "producto necesita" : "productos necesitan"} surtirse:</strong>
                ${lowStockItems
                  .slice(0, 5)
                  .map((p) => {
                    const st = Number(p.existencia || 0);
                    return `${escapeHtml(p.nombre)} (${st <= 0 ? "agotado" : `quedan ${formatQty(st)}`})`;
                  })
                  .join(", ")}
              </span>
            </div>`
          : ""
      }

      ${
        filtered.length === 0
          ? `<div class="empty-box">
              <h3>Sin productos que coincidan</h3>
              <p style="margin: 0 0 12px;">Prueba limpiando los filtros o agrega un nuevo producto a tu catálogo.</p>
              <button type="button" id="btn-empty-add-prod" class="btn-primary">+ Agregar producto</button>
            </div>`
          : Array.from(groups.values())
              .map(
                (group) => `
              <section class="category-group">
                <div class="category-group-head">
                  <span class="category-bar" style="background: ${group.color};"></span>
                  <h3>${escapeHtml(group.name)}</h3>
                  ${group.marca ? `<span class="category-brand">${escapeHtml(group.marca)}</span>` : ""}
                </div>
                <div class="product-grid">
                  ${group.items.map((p) => renderProductCardHtml(p, group.color)).join("")}
                </div>
              </section>
            `
              )
              .join("")
      }
    `;

    // Eventos de búsqueda y filtros
    body.querySelector("#inv-search")?.addEventListener("input", (e) => {
      state.search = e.target.value;
      renderProductsTab(body);
      const input = body.querySelector("#inv-search");
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    });

    body.querySelector("#inv-cat-select")?.addEventListener("change", (e) => {
      state.categoryFilter = e.target.value;
      renderProductsTab(body);
    });

    body.querySelectorAll("[data-status-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.statusFilter = btn.dataset.statusFilter;
        renderProductsTab(body);
      });
    });

    body.querySelector("#btn-empty-add-prod")?.addEventListener("click", () => {
      openProductFormModal(null, state.categories, async () => {
        await fetchAll();
        render();
      });
    });

    // Eventos en tarjetas de producto
    const prodById = new Map(state.products.map((p) => [String(p.id), p]));

    body.querySelectorAll("[data-edit-product]").forEach((el) => {
      el.addEventListener("click", (e) => {
        if (e.target.closest("[data-quick-product]")) return;
        const p = prodById.get(el.dataset.editProduct);
        if (!p) return;
        openProductFormModal(p, state.categories, async () => {
          await fetchAll();
          render();
        }, () => {
          openStockModal(p, async () => {
            await fetchAll();
            render();
          });
        });
      });
    });

    body.querySelectorAll("[data-quick-product]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const p = prodById.get(btn.dataset.quickProduct);
        if (!p) return;
        const cat = p.categoria_id ? catById.get(String(p.categoria_id)) : null;
        openProductQuickModal(p, { categoryColor: cat?._color });
      });
    });

    body.querySelectorAll("[data-stock-product]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = prodById.get(btn.dataset.stockProduct);
        if (!p) return;
        openStockModal(p, async () => {
          await fetchAll();
          render();
        });
      });
    });

    body.querySelectorAll("[data-toggle-product]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const p = prodById.get(btn.dataset.toggleProduct);
        if (!p) return;
        btn.disabled = true;
        try {
          await api.toggleProductStatus(p.id, !p.activo);
          showToast(`${p.nombre} ${!p.activo ? "activado" : "desactivado"}`, "ok");
          await fetchAll();
          render();
        } catch (err) {
          showToast(err.message, "error");
          btn.disabled = false;
        }
      });
    });
  }

  function renderProductCardHtml(p, catColor) {
    const tracks = Boolean(p.controla_inventario);
    const stock = Number(p.existencia || 0);
    const minStock = Number(p.existencia_minima || 0);
    const isOut = tracks && stock <= 0;
    const isLow = tracks && stock > 0 && stock <= minStock;

    let stockLabel = "";
    let stockClass = "";
    let meterPct = 0;
    let meterClass = "";

    if (!tracks) {
      stockLabel = "Sin control de inventario";
      stockClass = "stock-text--untracked";
    } else if (isOut) {
      stockLabel = "Agotado";
      stockClass = "stock-text--out";
      meterPct = 0;
      meterClass = "stock-meter-fill--out";
    } else if (isLow) {
      stockLabel = `Quedan ${formatQty(stock)} · por acabarse`;
      stockClass = "stock-text--warn";
      meterPct = Math.min(100, Math.max(12, Math.round((stock / Math.max(minStock * 2, 1)) * 100)));
      meterClass = "stock-meter-fill--warn";
    } else {
      stockLabel = `${formatQty(stock)} en existencia`;
      meterPct = Math.min(100, Math.max(25, Math.round((stock / Math.max(minStock * 3, 20)) * 100)));
    }

    const monogramBg = pickProductColor(p, catColor);
    const letter = (p.nombre || "P").trim().charAt(0).toUpperCase();

    return `
      <div class="product-row-wrap">
        <div class="product-card ${p.activo ? "" : "is-inactive"}" role="button" tabindex="0" data-edit-product="${p.id}" title="Toca para editar ${escapeHtml(p.nombre)}">
          <div class="product-card-left">
            <div class="product-monogram" style="background: ${monogramBg};">
              ${
                p.imagen_url
                  ? `<img src="${escapeHtml(p.imagen_url)}" alt="${escapeHtml(p.nombre)}" />`
                  : escapeHtml(letter)
              }
            </div>
            <div class="product-info">
              <div class="product-name-line">
                <span class="product-name">${escapeHtml(p.nombre)}</span>
                ${!p.activo ? `<span class="tag tag--muted">Inactivo</span>` : ""}
              </div>
              <div class="product-meta-line">
                ${p.codigo ? `<span class="sku-tag">${escapeHtml(p.codigo)}</span>` : ""}
                <span class="${stockClass}">${stockLabel}</span>
              </div>
              ${
                tracks
                  ? `<div class="stock-meter"><div class="stock-meter-fill ${meterClass}" style="width: ${meterPct}%;"></div></div>`
                  : ""
              }
            </div>
          </div>
          <div class="product-price-col">
            <span class="product-price">${formatMoney(p.precio_venta)}</span>
            <button type="button" class="quick-preview-link" data-quick-product="${p.id}">Vista rápida</button>
          </div>
        </div>

        <button type="button" class="product-action-btn" data-stock-product="${p.id}" ${tracks ? "" : "disabled"} title="${tracks ? "Entrada o ajuste de existencias" : "Sin control de existencias"}">+</button>

        <button type="button" class="product-action-btn ${p.activo ? "product-action-btn--off" : "product-action-btn--on"}" data-toggle-product="${p.id}" title="${p.activo ? "Desactivar producto" : "Activar producto"}">
          ${p.activo ? "Off" : "On"}
        </button>
      </div>
    `;
  }

  /* ========================================================================
     PESTAÑA 2: CATEGORÍAS (Vista 14a y Modal 14b)
     ======================================================================== */
  function renderCategoriesTab(body) {
    const filtered = state.categories.filter((c) => {
      if (!state.catSearch.trim()) return true;
      const q = state.catSearch.trim().toLowerCase();
      return `${c.nombre || ""} ${c.marca || ""} ${c.descripcion || ""}`.toLowerCase().includes(q);
    });

    body.innerHTML = `
      <div class="toolbar-row" style="justify-content: space-between;">
        <input type="search" id="cat-search" class="input-field toolbar-search" placeholder="Buscar categoría" value="${escapeHtml(state.catSearch)}" />
        <button type="button" id="btn-add-category" class="btn-primary">+ Agregar categoría</button>
      </div>

      ${
        filtered.length === 0
          ? `<div class="empty-box"><h3>Sin categorías registradas</h3><p style="margin: 0;">Crea tu primera categoría para ordenar tus productos.</p></div>`
          : `<div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Categoría</th>
                    <th>Descripción</th>
                    <th>Productos</th>
                    <th>Estado</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  ${filtered
                    .map((c, idx) => {
                      const col = getCategoryColor(c.id, idx);
                      return `
                        <tr>
                          <td>
                            <div class="cat-cell">
                              <span class="cat-dot" style="background: ${col};"></span>
                              <strong>${escapeHtml(c.nombre)}</strong>
                              ${c.marca ? `<span style="font-size: 12px; color: var(--tinta-suave);">${escapeHtml(c.marca)}</span>` : ""}
                            </div>
                          </td>
                          <td style="color: var(--tinta-sec);">${escapeHtml(c.descripcion || "—")}</td>
                          <td style="font-family: var(--font-mono); font-weight: 700;">${Number(c.total_productos || 0)}</td>
                          <td>${c.activa ? `<span class="tag tag--ok">Activa</span>` : `<span class="tag tag--muted">Inactiva</span>`}</td>
                          <td>
                            <div class="table-actions">
                              <button type="button" class="link-btn" data-edit-cat="${c.id}">Editar</button>
                              <button type="button" class="link-btn ${c.activa ? "link-btn--danger" : ""}" data-toggle-cat="${c.id}">
                                ${c.activa ? "Desactivar" : "Activar"}
                              </button>
                            </div>
                          </td>
                        </tr>
                      `;
                    })
                    .join("")}
                </tbody>
              </table>
            </div>`
      }
    `;

    body.querySelector("#cat-search")?.addEventListener("input", (e) => {
      state.catSearch = e.target.value;
      renderCategoriesTab(body);
      const input = body.querySelector("#cat-search");
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    });

    body.querySelector("#btn-add-category")?.addEventListener("click", () => {
      openCategoryModal(null, async () => {
        await fetchAll();
        render();
      });
    });

    const catMap = new Map(state.categories.map((c) => [String(c.id), c]));
    body.querySelectorAll("[data-edit-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const c = catMap.get(btn.dataset.editCat);
        if (c) {
          openCategoryModal(c, async () => {
            await fetchAll();
            render();
          });
        }
      });
    });

    body.querySelectorAll("[data-toggle-cat]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const c = catMap.get(btn.dataset.toggleCat);
        if (!c) return;
        btn.disabled = true;
        try {
          await api.toggleCategoryStatus(c.id, !c.activa);
          showToast(`Categoría "${c.nombre}" ${!c.activa ? "activada" : "desactivada"}`, "ok");
          await fetchAll();
          render();
        } catch (err) {
          showToast(err.message, "error");
          btn.disabled = false;
        }
      });
    });
  }

  /* ========================================================================
     PESTAÑA 3: MOVIMIENTOS DE INVENTARIO (Vista 16)
     ======================================================================== */
  function renderMovementsTab(body) {
    const now = Date.now();
    const filtered = state.movements.filter((m) => {
      if (state.movProduct && String(m.producto_id) !== state.movProduct) return false;
      if (state.movType && m.tipo_movimiento !== state.movType) return false;
      if (state.movPeriod !== "todo" && m.creado_en) {
        const ts = new Date(m.creado_en).getTime();
        const days = state.movPeriod === "hoy" ? 1 : state.movPeriod === "7d" ? 7 : 30;
        if (now - ts > days * 86400 * 1000) return false;
      }
      return true;
    });

    const typeMeta = {
      entrada: { label: "Entrada", cls: "tag--ok" },
      venta: { label: "Salida por venta", cls: "tag--info" },
      salida: { label: "Salida", cls: "tag--danger" },
      ajuste: { label: "Ajuste", cls: "tag--warn" },
      cancelacion: { label: "Cancelación", cls: "tag--muted" },
    };

    body.innerHTML = `
      <div class="toolbar-row">
        <div>
          <label class="form-label" for="mov-period" style="display:block; margin-bottom:4px;">Periodo</label>
          <select id="mov-period" class="select-field toolbar-select">
            <option value="todo" ${state.movPeriod === "todo" ? "selected" : ""}>Todo</option>
            <option value="hoy" ${state.movPeriod === "hoy" ? "selected" : ""}>Últimas 24 h</option>
            <option value="7d" ${state.movPeriod === "7d" ? "selected" : ""}>Últimos 7 días</option>
            <option value="30d" ${state.movPeriod === "30d" ? "selected" : ""}>Últimos 30 días</option>
          </select>
        </div>
        <div>
          <label class="form-label" for="mov-prod" style="display:block; margin-bottom:4px;">Producto</label>
          <select id="mov-prod" class="select-field toolbar-select">
            <option value="">Todos</option>
            ${state.products
              .map(
                (p) =>
                  `<option value="${p.id}" ${state.movProduct === String(p.id) ? "selected" : ""}>${escapeHtml(p.nombre)}</option>`
              )
              .join("")}
          </select>
        </div>
        <div>
          <label class="form-label" for="mov-type" style="display:block; margin-bottom:4px;">Tipo</label>
          <select id="mov-type" class="select-field toolbar-select">
            <option value="">Todos</option>
            <option value="entrada" ${state.movType === "entrada" ? "selected" : ""}>Entrada</option>
            <option value="venta" ${state.movType === "venta" ? "selected" : ""}>Salida por venta</option>
            <option value="salida" ${state.movType === "salida" ? "selected" : ""}>Salida manual</option>
            <option value="ajuste" ${state.movType === "ajuste" ? "selected" : ""}>Ajuste</option>
            <option value="cancelacion" ${state.movType === "cancelacion" ? "selected" : ""}>Cancelación</option>
          </select>
        </div>
        <div style="align-self: flex-end;">
          <button type="button" id="btn-export-csv" class="btn-outline">Exportar CSV</button>
        </div>
      </div>

      ${
        filtered.length === 0
          ? `<div class="empty-box"><h3>Sin movimientos en este filtro</h3><p style="margin: 0;">Las entradas, ajustes y ventas aparecerán aquí automáticamente.</p></div>`
          : `<div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Producto</th>
                    <th>Tipo</th>
                    <th>Cantidad</th>
                    <th>Anterior</th>
                    <th>Nueva</th>
                    <th>Motivo</th>
                  </tr>
                </thead>
                <tbody>
                  ${filtered
                    .map((m) => {
                      const prev = Number(m.existencia_anterior || 0);
                      const next = Number(m.existencia_nueva || 0);
                      const delta = next - prev;
                      const deltaStr = `${delta >= 0 ? "+" : ""}${formatQty(delta)}`;
                      const meta = typeMeta[m.tipo_movimiento] || { label: m.tipo_movimiento, cls: "tag--muted" };
                      return `
                        <tr>
                          <td style="white-space: nowrap; font-size: 12.5px; color: var(--tinta-sec);">${escapeHtml(formatDateTime(m.creado_en))}</td>
                          <td>
                            <strong>${escapeHtml(m.producto_nombre)}</strong>
                            ${m.producto_codigo ? ` <span class="sku-tag">${escapeHtml(m.producto_codigo)}</span>` : ""}
                          </td>
                          <td><span class="tag ${meta.cls}">${escapeHtml(meta.label)}</span></td>
                          <td class="${delta >= 0 ? "qty-pos" : "qty-neg"}">${deltaStr}</td>
                          <td style="font-family: var(--font-mono); color: var(--tinta-sec);">${formatQty(prev)}</td>
                          <td style="font-family: var(--font-mono); font-weight: 700;">${formatQty(next)}</td>
                          <td style="color: var(--tinta-sec); font-size: 13px;">${escapeHtml(m.motivo || "—")}</td>
                        </tr>
                      `;
                    })
                    .join("")}
                </tbody>
              </table>
            </div>`
      }
    `;

    body.querySelector("#mov-period")?.addEventListener("change", (e) => {
      state.movPeriod = e.target.value;
      renderMovementsTab(body);
    });
    body.querySelector("#mov-prod")?.addEventListener("change", (e) => {
      state.movProduct = e.target.value;
      renderMovementsTab(body);
    });
    body.querySelector("#mov-type")?.addEventListener("change", (e) => {
      state.movType = e.target.value;
      renderMovementsTab(body);
    });
    body.querySelector("#btn-export-csv")?.addEventListener("click", () => {
      exportMovementsCsv(filtered);
    });
  }

  render();
}

/* ==========================================================================
   MODAL 11 / 11b / 12: AGREGAR Y EDITAR PRODUCTO
   ========================================================================== */
function openProductFormModal(product, categories, onSaved, onOpenStock = null) {
  const isEdit = Boolean(product);
  const root = document.getElementById("modal-root");
  let tracksStock = isEdit ? Boolean(product.controla_inventario) : true;
  let imgUrl = product?.imagen_url || "";

  root.innerHTML = `
    <div class="modal-backdrop" id="modal-prod-bg">
      <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="prod-modal-title">
        <div class="modal-head">
          <h2 id="prod-modal-title">${isEdit ? "Editar producto" : "Nuevo producto"}</h2>
          <button type="button" class="modal-close" data-close aria-label="Cerrar">×</button>
        </div>

        <form id="form-product">
          <div class="form-grid" style="margin-bottom: 12px;">
            <div class="form-group">
              <label class="form-label" for="prod-sku">Código / SKU</label>
              <input id="prod-sku" class="input-field" maxlength="60" value="${escapeHtml(product?.codigo || "")}" placeholder="Ej. ANT-005" />
            </div>
            <div class="form-group">
              <label class="form-label" for="prod-cat">Categoría</label>
              <select id="prod-cat" class="select-field">
                <option value="">Sin categoría</option>
                ${categories
                  .map(
                    (c) =>
                      `<option value="${c.id}" ${product && String(product.categoria_id) === String(c.id) ? "selected" : ""}>${escapeHtml(c.nombre)}${c.marca ? ` · ${escapeHtml(c.marca)}` : ""}</option>`
                  )
                  .join("")}
              </select>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="prod-img-url">Fotografía (opcional — URL o archivo)</label>
            <div class="photo-row">
              <div class="photo-preview" id="prod-photo-preview">
                ${imgUrl ? `<img src="${escapeHtml(imgUrl)}" alt="Vista previa" />` : "Sin foto"}
              </div>
              <input id="prod-img-url" class="input-field" type="url" value="${escapeHtml(imgUrl)}" placeholder="https://... (opcional)" />
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="prod-name">Nombre</label>
            <input id="prod-name" class="input-field" required maxlength="160" value="${escapeHtml(product?.nombre || "")}" placeholder="Ej. Tostada de tinga" />
          </div>

          <div class="form-grid" style="margin-bottom: 12px;">
            <div class="form-group">
              <label class="form-label" for="prod-price">Precio de venta (MXN)</label>
              <input id="prod-price" class="input-field" type="number" min="0" step="0.01" required value="${product ? Number(product.precio_venta).toFixed(2) : ""}" placeholder="28.00" />
            </div>
            <div class="form-group">
              <label class="form-label" for="prod-unit">Unidad de medida</label>
              <select id="prod-unit" class="select-field">
                ${["pieza", "orden", "litro", "kg", "paquete", "bolsa"]
                  .map(
                    (u) =>
                      `<option value="${u}" ${(product?.unidad_medida || "pieza") === u ? "selected" : ""}>${u.charAt(0).toUpperCase() + u.slice(1)}</option>`
                  )
                  .join("")}
              </select>
            </div>
          </div>

          <!-- Switch Controlar existencias (Vista 11 vs 11b) -->
          <label class="switch-row" style="cursor: pointer;">
            <div>
              <strong>Controlar existencias</strong>
              <span id="prod-track-help">
                ${
                  tracksStock
                    ? "Pieza única: pon 1. Descuenta stock automático al confirmar cada venta."
                    : "Sin control de inventario: no se cuentan piezas ni se bloquea la venta."
                }
              </span>
            </div>
            <input type="checkbox" id="prod-tracks" class="toggle-input" ${tracksStock ? "checked" : ""} />
          </label>

          <div id="prod-stock-fields" ${tracksStock ? "" : "hidden"}>
            <div class="form-grid" style="margin-bottom: 12px;">
              <div class="form-group">
                <label class="form-label" for="prod-stock">${isEdit ? "Existencia actual" : "Existencia inicial"}</label>
                ${
                  isEdit
                    ? `<div style="display:flex; gap:6px; align-items:center;">
                        <input id="prod-stock" class="input-field" value="${formatQty(product.existencia)}" disabled />
                        <button type="button" id="btn-jump-stock" class="btn-outline btn-xs" style="white-space:nowrap;">Ajustar</button>
                      </div>`
                    : `<div class="stepper">
                        <button type="button" class="stepper-btn" data-step-target="prod-stock" data-delta="-1">−</button>
                        <input id="prod-stock" class="input-field" type="number" min="0" step="1" value="10" />
                        <button type="button" class="stepper-btn" data-step-target="prod-stock" data-delta="1">+</button>
                      </div>`
                }
              </div>
              <div class="form-group">
                <label class="form-label" for="prod-min">Existencia mínima (aviso)</label>
                <div class="stepper">
                  <button type="button" class="stepper-btn" data-step-target="prod-min" data-delta="-1">−</button>
                  <input id="prod-min" class="input-field" type="number" min="0" step="1" value="${isEdit ? formatQty(product.existencia_minima) : "5"}" />
                  <button type="button" class="stepper-btn" data-step-target="prod-min" data-delta="1">+</button>
                </div>
              </div>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="prod-desc">Descripción (qué es, qué lleva)</label>
            <textarea id="prod-desc" class="textarea-field" rows="2" maxlength="1000" placeholder="Ej. Tostada con tinga de pollo, crema y queso fresco.">${escapeHtml(product?.descripcion || "")}</textarea>
          </div>

          ${
            isEdit
              ? `<label class="switch-row" style="cursor: pointer;">
                  <div>
                    <strong>Producto activo</strong>
                    <span>Desactívalo para ocultarlo en Vender. Las ventas pasadas conservan su precio histórico.</span>
                  </div>
                  <input type="checkbox" id="prod-active" class="toggle-input" ${product.activo ? "checked" : ""} />
                </label>`
              : ""
          }

          <div style="display: flex; gap: 10px; margin-top: 8px;">
            ${
              isEdit
                ? `<button type="button" id="btn-delete-prod" class="btn-outline" style="color: var(--terracota); border-color: var(--terracota);">Eliminar</button>`
                : ""
            }
            <button type="submit" class="btn-primary" style="flex: 1;">
              ${isEdit ? "Guardar cambios" : "Agregar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  `;

  const close = () => {
    root.innerHTML = "";
  };
  root.querySelector("[data-close]")?.addEventListener("click", close);
  root.querySelector("#modal-prod-bg")?.addEventListener("click", (e) => {
    if (e.target.id === "modal-prod-bg") close();
  });

  // Preview de imagen
  root.querySelector("#prod-img-url")?.addEventListener("input", (e) => {
    const val = e.target.value.trim();
    const box = root.querySelector("#prod-photo-preview");
    box.innerHTML = val ? `<img src="${escapeHtml(val)}" alt="Vista previa" />` : "Sin foto";
  });

  // Toggle Controlar existencias (11 vs 11b)
  root.querySelector("#prod-tracks")?.addEventListener("change", (e) => {
    tracksStock = e.target.checked;
    const fields = root.querySelector("#prod-stock-fields");
    const help = root.querySelector("#prod-track-help");
    if (tracksStock) {
      fields.removeAttribute("hidden");
      help.textContent = "Pieza única: pon 1. Descuenta stock automático al confirmar cada venta.";
    } else {
      fields.setAttribute("hidden", "");
      help.textContent = "Sin control de inventario: no se cuentan piezas ni se bloquea la venta.";
    }
  });

  // Steppers
  root.querySelectorAll("[data-step-target]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const inp = root.querySelector(`#${btn.dataset.stepTarget}`);
      if (!inp) return;
      const cur = Number(inp.value) || 0;
      inp.value = String(Math.max(0, cur + Number(btn.dataset.delta)));
    });
  });

  root.querySelector("#btn-jump-stock")?.addEventListener("click", () => {
    close();
    if (typeof onOpenStock === "function") onOpenStock();
  });

  root.querySelector("#btn-delete-prod")?.addEventListener("click", async () => {
    if (!window.confirm(`¿Eliminar "${product.nombre}" del catálogo? Las ventas históricas se conservan.`)) return;
    try {
      await api.deleteProduct(product.id);
      close();
      showToast(`Producto "${product.nombre}" eliminado`, "ok");
      await onSaved();
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  root.querySelector("#form-product")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector("button[type='submit']");
    submitBtn.disabled = true;

    const catVal = root.querySelector("#prod-cat").value;
    const body = {
      nombre: root.querySelector("#prod-name").value.trim(),
      precio_venta: Number(root.querySelector("#prod-price").value),
      categoria_id: catVal ? Number(catVal) : null,
      codigo: root.querySelector("#prod-sku").value.trim() || null,
      descripcion: root.querySelector("#prod-desc").value.trim() || null,
      imagen_url: root.querySelector("#prod-img-url").value.trim() || null,
      controla_inventario: tracksStock,
      existencia_minima: tracksStock ? Number(root.querySelector("#prod-min").value || 0) : 0,
      unidad_medida: root.querySelector("#prod-unit").value,
    };

    try {
      if (isEdit) {
        body.activo = root.querySelector("#prod-active").checked;
        await api.updateProduct(product.id, body);
        showToast(`Cambios guardados en ${body.nombre}`, "ok");
      } else {
        body.existencia = tracksStock ? Number(root.querySelector("#prod-stock").value || 0) : 0;
        await api.createProduct(body);
        showToast(`Producto "${body.nombre}" agregado`, "ok");
      }
      close();
      await onSaved();
    } catch (err) {
      showToast(err.message, "error");
      submitBtn.disabled = false;
    }
  });
}

/* ==========================================================================
   MODAL 14b: AGREGAR / EDITAR CATEGORÍA
   ========================================================================== */
function openCategoryModal(category, onSaved) {
  const isEdit = Boolean(category);
  const root = document.getElementById("modal-root");
  let selectedColor = isEdit ? getCategoryColor(category.id) : CATEGORY_SWATCHES[0];

  root.innerHTML = `
    <div class="modal-backdrop" id="modal-cat-bg">
      <div class="modal-box modal-box--sm" role="dialog" aria-modal="true" aria-labelledby="cat-modal-title">
        <div class="modal-head">
          <h2 id="cat-modal-title">${isEdit ? "Editar categoría" : "Agregar categoría"}</h2>
          <button type="button" class="modal-close" data-close aria-label="Cerrar">×</button>
        </div>

        <form id="form-category">
          <div class="form-group">
            <label class="form-label" for="cat-name">Nombre de la categoría</label>
            <input id="cat-name" class="input-field" required maxlength="100" value="${escapeHtml(category?.nombre || "")}" placeholder="Ej. Botanas" />
          </div>
          <div class="form-group">
            <label class="form-label" for="cat-brand">Marca (opcional)</label>
            <input id="cat-brand" class="input-field" maxlength="100" value="${escapeHtml(category?.marca || "")}" placeholder="Ej. Casera" />
          </div>
          <div class="form-group">
            <label class="form-label" for="cat-desc">Descripción</label>
            <input id="cat-desc" class="input-field" maxlength="500" value="${escapeHtml(category?.descripcion || "")}" placeholder="Ej. Chicharrones y papas preparadas" />
          </div>
          <div class="form-group">
            <span class="form-label">Color (opcional)</span>
            <div class="swatch-row">
              ${CATEGORY_SWATCHES.map(
                (hex) =>
                  `<button type="button" class="swatch-btn ${hex === selectedColor ? "is-selected" : ""}" style="background: ${hex};" data-swatch="${hex}" aria-label="Color ${hex}"></button>`
              ).join("")}
            </div>
          </div>

          <button type="submit" class="btn-primary" style="width: 100%; margin-top: 8px;">
            ${isEdit ? "Guardar cambios" : "Agregar categoría"}
          </button>
        </form>
      </div>
    </div>
  `;

  const close = () => {
    root.innerHTML = "";
  };
  root.querySelector("[data-close]")?.addEventListener("click", close);
  root.querySelector("#modal-cat-bg")?.addEventListener("click", (e) => {
    if (e.target.id === "modal-cat-bg") close();
  });

  root.querySelectorAll("[data-swatch]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedColor = btn.dataset.swatch;
      root.querySelectorAll("[data-swatch]").forEach((b) => b.classList.remove("is-selected"));
      btn.classList.add("is-selected");
    });
  });

  root.querySelector("#form-category")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = e.target.querySelector("button[type='submit']");
    submitBtn.disabled = true;

    const payload = {
      nombre: root.querySelector("#cat-name").value.trim(),
      marca: root.querySelector("#cat-brand").value.trim() || null,
      descripcion: root.querySelector("#cat-desc").value.trim() || null,
    };

    try {
      const saved = isEdit
        ? await api.updateCategory(category.id, payload)
        : await api.createCategory(payload);
      if (saved && saved.id) {
        saveCategoryColor(saved.id, selectedColor);
      }
      close();
      showToast(isEdit ? "Categoría actualizada" : `Categoría "${payload.nombre}" agregada`, "ok");
      await onSaved();
    } catch (err) {
      showToast(err.message, "error");
      submitBtn.disabled = false;
    }
  });
}

/* ==========================================================================
   MODAL 15: ENTRADA O AJUSTE DE EXISTENCIAS
   ========================================================================== */
function openStockModal(product, onSaved) {
  const root = document.getElementById("modal-root");
  const currentStock = Number(product.existencia || 0);
  let mode = "entrada"; // "entrada" | "ajuste"

  root.innerHTML = `
    <div class="modal-backdrop" id="modal-stock-bg">
      <div class="modal-box modal-box--sm" role="dialog" aria-modal="true" aria-labelledby="stock-modal-title">
        <div class="modal-head">
          <div>
            <h2 id="stock-modal-title">Existencias de ${escapeHtml(product.nombre)}</h2>
            <p class="modal-sub">
              Existencia actual: ${formatQty(currentStock)} ${escapeHtml(product.unidad_medida || "piezas")}
              ${product.codigo ? ` · SKU ${escapeHtml(product.codigo)}` : ""}
            </p>
          </div>
          <button type="button" class="modal-close" data-close aria-label="Cerrar">×</button>
        </div>

        <div class="segmented" role="tablist">
          <button type="button" class="segmented-btn is-active" data-mov-mode="entrada">Entrada de mercancía</button>
          <button type="button" class="segmented-btn" data-mov-mode="ajuste">Ajuste (conteo físico)</button>
        </div>

        <form id="form-stock">
          <div class="form-group">
            <label class="form-label" id="stock-qty-label" for="stock-qty-input">Cantidad que entra</label>
            <div class="stepper">
              <button type="button" id="stock-dec" class="stepper-btn">−</button>
              <input id="stock-qty-input" class="input-field" type="number" min="0" step="1" value="5" required />
              <button type="button" id="stock-inc" class="stepper-btn">+</button>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="stock-motivo">Motivo o nota</label>
            <input id="stock-motivo" class="input-field" maxlength="250" placeholder="Ej. Resurtido de la mañana" />
          </div>

          <div class="stock-preview-box">
            <div class="stock-preview-nums">
              <div>
                <small>Actual</small>
                <strong>${formatQty(currentStock)}</strong>
              </div>
              <span style="color: var(--tinta-suave); font-weight: 700;">→</span>
              <div>
                <small>Resultante</small>
                <strong id="stock-preview-next" style="color: var(--talavera);">${formatQty(currentStock + 5)}</strong>
              </div>
            </div>
            <div class="stock-preview-diff">
              <small>Diferencia</small>
              <strong id="stock-preview-diff" class="qty-pos">+5</strong>
            </div>
          </div>

          <p class="form-help" id="stock-mode-help" style="margin-bottom: 14px;">
            Suma la cantidad recibida a tu existencia actual y guarda el movimiento en el historial.
          </p>

          <button type="submit" id="stock-submit-btn" class="btn-primary" style="width: 100%;">
            Guardar entrada
          </button>
        </form>
      </div>
    </div>
  `;

  const close = () => {
    root.innerHTML = "";
  };
  root.querySelector("[data-close]")?.addEventListener("click", close);
  root.querySelector("#modal-stock-bg")?.addEventListener("click", (e) => {
    if (e.target.id === "modal-stock-bg") close();
  });

  const qtyInput = root.querySelector("#stock-qty-input");
  const qtyLabel = root.querySelector("#stock-qty-label");
  const motivoInput = root.querySelector("#stock-motivo");
  const nextEl = root.querySelector("#stock-preview-next");
  const diffEl = root.querySelector("#stock-preview-diff");
  const helpEl = root.querySelector("#stock-mode-help");
  const submitBtn = root.querySelector("#stock-submit-btn");

  function updatePreview() {
    const val = Math.max(0, Number(qtyInput.value || 0));
    const resultant = mode === "entrada" ? currentStock + val : val;
    const diff = resultant - currentStock;
    nextEl.textContent = formatQty(resultant);
    diffEl.textContent = `${diff >= 0 ? "+" : ""}${formatQty(diff)}`;
    diffEl.className = diff >= 0 ? "qty-pos" : "qty-neg";
  }

  root.querySelectorAll("[data-mov-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      mode = btn.dataset.movMode;
      root.querySelectorAll("[data-mov-mode]").forEach((b) => b.classList.remove("is-active"));
      btn.classList.add("is-active");
      if (mode === "entrada") {
        qtyLabel.textContent = "Cantidad que entra";
        qtyInput.value = "5";
        motivoInput.placeholder = "Ej. Resurtido de la mañana";
        helpEl.textContent = "Suma la cantidad recibida a tu existencia actual y guarda el movimiento en el historial.";
        submitBtn.textContent = "Guardar entrada";
      } else {
        qtyLabel.textContent = "Existencia final (lo que contaste)";
        qtyInput.value = String(currentStock);
        motivoInput.placeholder = "Ej. Conteo físico al cierre";
        helpEl.textContent =
          "En un ajuste escribes la existencia final que contaste; la app calcula la diferencia y guarda la existencia anterior y la nueva.";
        submitBtn.textContent = "Guardar ajuste";
      }
      updatePreview();
    });
  });

  root.querySelector("#stock-dec")?.addEventListener("click", () => {
    qtyInput.value = String(Math.max(0, (Number(qtyInput.value) || 0) - 1));
    updatePreview();
  });
  root.querySelector("#stock-inc")?.addEventListener("click", () => {
    qtyInput.value = String((Number(qtyInput.value) || 0) + 1);
    updatePreview();
  });
  qtyInput?.addEventListener("input", updatePreview);

  root.querySelector("#form-stock")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const val = Number(qtyInput.value || 0);
    if (mode === "entrada" && val <= 0) {
      showToast("Indica una cantidad mayor a 0 para la entrada.", "error");
      return;
    }
    if (mode === "ajuste" && val === currentStock) {
      showToast("La existencia final es igual a la actual.", "error");
      return;
    }
    submitBtn.disabled = true;
    try {
      const res = await api.recordMovement(product.id, {
        tipo_movimiento: mode,
        cantidad: val,
        motivo: motivoInput.value.trim() || (mode === "entrada" ? "Entrada de mercancía" : "Conteo físico"),
      });
      close();
      showToast(
        `${mode === "entrada" ? "Entrada guardada" : "Ajuste guardado"}: ${product.nombre} queda en ${formatQty(res.existencia_actual)}`,
        "ok"
      );
      await onSaved();
    } catch (err) {
      showToast(err.message, "error");
      submitBtn.disabled = false;
    }
  });
}

function exportMovementsCsv(movements) {
  const headers = ["Fecha", "Producto", "SKU", "Tipo", "Anterior", "Nueva", "Diferencia", "Motivo"];
  const rows = movements.map((m) => {
    const prev = Number(m.existencia_anterior || 0);
    const next = Number(m.existencia_nueva || 0);
    const cols = [
      m.creado_en || "",
      m.producto_nombre || "",
      m.producto_codigo || "",
      m.tipo_movimiento || "",
      formatQty(prev),
      formatQty(next),
      formatQty(next - prev),
      m.motivo || "",
    ];
    return cols.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",");
  });
  const csv = "\uFEFF" + [headers.join(","), ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `movimientos-inventario-ambulante.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast(`CSV exportado (${movements.length} movimientos)`, "ok");
}
