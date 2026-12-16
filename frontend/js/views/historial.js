/**
 * Vistas 24, 25, 26a y 26b:
 * - 24: Historial de ventas (filtros por fecha, estado, método y búsqueda)
 * - 25: Detalle de venta / recibo (imprimible, copiar resumen, cancelar si pendiente)
 * - 26a: Historial de transacciones digitales (Pey · CoDi)
 * - 26b: Detalle de transacción con consulta en vivo al proveedor
 */

import { api, escapeHtml, formatDateTime, formatMoney, formatQty } from "../api.js";
import { showToast } from "../components/toast.js";

function saleStatusTag(estado) {
  const map = {
    pagada: ["Pagada", "tag--ok"],
    pendiente: ["Pendiente", "tag--warn"],
    cancelada: ["Cancelada", "tag--danger"],
    expirada: ["Expirada", "tag--muted"],
    reembolsada: ["Reembolsada", "tag--info"],
  };
  const [label, cls] = map[estado] || [estado, "tag--muted"];
  return `<span class="tag ${cls}">${escapeHtml(label)}</span>`;
}

function txStatusTag(estado) {
  const map = {
    confirmada: ["Confirmada", "tag--ok"],
    pendiente: ["Pendiente", "tag--warn"],
    expirada: ["Expirada", "tag--muted"],
    cancelada: ["Cancelada", "tag--danger"],
    rechazada: ["Rechazada", "tag--danger"],
    reembolsada: ["Reembolsada", "tag--info"],
  };
  const [label, cls] = map[estado] || [estado, "tag--muted"];
  return `<span class="tag ${cls}">${escapeHtml(label)}</span>`;
}

export async function renderHistorialView(container, ctx, initialTab = "ventas") {
  const state = {
    tab: initialTab === "transacciones" ? "transacciones" : "ventas",
    sales: [],
    transactions: [],
    // Filtros ventas
    fromDate: "",
    toDate: "",
    statusFilter: "",
    methodFilter: "",
    search: "",
    // Filtros transacciones
    txStatus: "",
    txSearch: "",
  };

  container.innerHTML = `
    <div class="view-header"><h1 class="view-title">Historial</h1></div>
    <div class="empty-box">Cargando ventas y transacciones desde PostgreSQL…</div>
  `;

  async function loadAll() {
    const [sales, transactions] = await Promise.all([
      api.listSales({ limit: 200 }),
      api.listTransactions({ limit: 200 }),
    ]);
    state.sales = sales;
    state.transactions = transactions;
  }

  try {
    await loadAll();
  } catch (err) {
    container.innerHTML = `
      <div class="view-header"><h1 class="view-title">Historial</h1></div>
      <div class="notice-bar notice-bar--danger">
        <span>Error al cargar el historial: ${escapeHtml(err.message)}</span>
        <button type="button" id="btn-retry-hist" class="btn-outline btn-xs">Reintentar</button>
      </div>
    `;
    container.querySelector("#btn-retry-hist")?.addEventListener("click", () =>
      renderHistorialView(container, ctx, state.tab)
    );
    return;
  }

  function render() {
    container.innerHTML = `
      <div class="view-header">
        <div>
          <h1 class="view-title">Historial</h1>
          <p class="view-subtitle">Consulta recibos de ventas y el estado de tus cobros digitales CoDi.</p>
        </div>
      </div>

      <div class="tab-bar" role="tablist">
        <button type="button" role="tab" class="tab-btn ${state.tab === "ventas" ? "is-active" : ""}" data-htab="ventas" aria-selected="${state.tab === "ventas"}">
          Ventas (${state.sales.length})
        </button>
        <button type="button" role="tab" class="tab-btn ${state.tab === "transacciones" ? "is-active" : ""}" data-htab="transacciones" aria-selected="${state.tab === "transacciones"}">
          Transacciones digitales (${state.transactions.length})
        </button>
      </div>

      <div id="hist-body"></div>
    `;

    container.querySelectorAll("[data-htab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.tab = btn.dataset.htab;
        const hash = state.tab === "transacciones" ? "#historial/transacciones" : "#historial";
        if (window.location.hash !== hash) history.replaceState(null, "", hash);
        render();
      });
    });

    const body = container.querySelector("#hist-body");
    if (state.tab === "ventas") {
      renderSalesTab(body);
    } else {
      renderTransactionsTab(body);
    }
  }

  function renderSalesTab(body) {
    const filtered = state.sales.filter((s) => {
      if (state.statusFilter && s.estado !== state.statusFilter) return false;
      const methods = s.metodos_pago || [];
      if (state.methodFilter === "EFECTIVO" && !methods.includes("EFECTIVO")) return false;
      if (state.methodFilter === "CODI" && !methods.includes("CODI")) return false;
      if (state.methodFilter === "MIXTO" && !(methods.includes("EFECTIVO") && methods.includes("CODI")))
        return false;
      if (state.search.trim()) {
        const q = state.search.trim().toLowerCase();
        if (!`${s.folio || ""} ${s.notas || ""}`.toLowerCase().includes(q)) return false;
      }
      if (state.fromDate && s.creada_en) {
        if (s.creada_en.slice(0, 10) < state.fromDate) return false;
      }
      if (state.toDate && s.creada_en) {
        if (s.creada_en.slice(0, 10) > state.toDate) return false;
      }
      return true;
    });

    body.innerHTML = `
      <div class="toolbar-row">
        <div>
          <label class="form-label" for="hist-from" style="display:block; margin-bottom:4px;">Desde</label>
          <input id="hist-from" class="input-field" type="date" value="${escapeHtml(state.fromDate)}" style="width: 150px;" />
        </div>
        <div>
          <label class="form-label" for="hist-to" style="display:block; margin-bottom:4px;">Hasta</label>
          <input id="hist-to" class="input-field" type="date" value="${escapeHtml(state.toDate)}" style="width: 150px;" />
        </div>
        <div>
          <label class="form-label" for="hist-status" style="display:block; margin-bottom:4px;">Estado</label>
          <select id="hist-status" class="select-field toolbar-select" style="min-width:130px;">
            <option value="">Todos</option>
            <option value="pagada" ${state.statusFilter === "pagada" ? "selected" : ""}>Pagada</option>
            <option value="pendiente" ${state.statusFilter === "pendiente" ? "selected" : ""}>Pendiente</option>
            <option value="cancelada" ${state.statusFilter === "cancelada" ? "selected" : ""}>Cancelada</option>
            <option value="expirada" ${state.statusFilter === "expirada" ? "selected" : ""}>Expirada</option>
          </select>
        </div>
        <div>
          <label class="form-label" for="hist-method" style="display:block; margin-bottom:4px;">Método</label>
          <select id="hist-method" class="select-field toolbar-select" style="min-width:130px;">
            <option value="">Todos</option>
            <option value="CODI" ${state.methodFilter === "CODI" ? "selected" : ""}>CoDi</option>
            <option value="EFECTIVO" ${state.methodFilter === "EFECTIVO" ? "selected" : ""}>Efectivo</option>
            <option value="MIXTO" ${state.methodFilter === "MIXTO" ? "selected" : ""}>Pago mixto</option>
          </select>
        </div>
        <div style="flex: 1 1 200px;">
          <label class="form-label" for="hist-search" style="display:block; margin-bottom:4px;">Buscar</label>
          <input id="hist-search" class="input-field" type="search" placeholder="Buscar folio o nota" value="${escapeHtml(state.search)}" />
        </div>
      </div>

      ${
        filtered.length === 0
          ? `<div class="empty-box"><h3>Sin ventas en este filtro</h3><p style="margin:0;">Tus ventas en efectivo, CoDi y pago mixto aparecerán aquí.</p></div>`
          : `<div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Folio</th>
                    <th>Fecha</th>
                    <th>Partidas</th>
                    <th>Pago</th>
                    <th>Estado</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  ${filtered
                    .map((s) => {
                      const methods = s.metodos_pago || [];
                      const methodTags = methods.length
                        ? methods
                            .map((m) =>
                              m === "CODI"
                                ? `<span class="tag tag--info">CoDi</span>`
                                : `<span class="tag tag--muted">Efectivo</span>`
                            )
                            .join(" ")
                        : `<span class="tag tag--muted">—</span>`;
                      return `
                        <tr class="is-clickable" data-open-sale="${s.id}">
                          <td><span class="sku-tag">${escapeHtml(s.folio)}</span></td>
                          <td style="font-size:12.5px; color:var(--tinta-sec); white-space:nowrap;">${escapeHtml(formatDateTime(s.creada_en))}</td>
                          <td style="font-family:var(--font-mono);">${Number(s.total_partidas || 0)}</td>
                          <td>${methodTags}</td>
                          <td>${saleStatusTag(s.estado)}</td>
                          <td style="font-family:var(--font-mono); font-weight:700;">${formatMoney(s.total)}</td>
                        </tr>
                      `;
                    })
                    .join("")}
                </tbody>
              </table>
            </div>`
      }
    `;

    body.querySelector("#hist-from")?.addEventListener("change", (e) => {
      state.fromDate = e.target.value;
      renderSalesTab(body);
    });
    body.querySelector("#hist-to")?.addEventListener("change", (e) => {
      state.toDate = e.target.value;
      renderSalesTab(body);
    });
    body.querySelector("#hist-status")?.addEventListener("change", (e) => {
      state.statusFilter = e.target.value;
      renderSalesTab(body);
    });
    body.querySelector("#hist-method")?.addEventListener("change", (e) => {
      state.methodFilter = e.target.value;
      renderSalesTab(body);
    });
    body.querySelector("#hist-search")?.addEventListener("input", (e) => {
      state.search = e.target.value;
      renderSalesTab(body);
      const inp = body.querySelector("#hist-search");
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });

    body.querySelectorAll("[data-open-sale]").forEach((row) => {
      row.addEventListener("click", () => {
        openSaleReceiptModal(Number(row.dataset.openSale), ctx, async () => {
          await loadAll();
          render();
        });
      });
    });
  }

  function renderTransactionsTab(body) {
    const filtered = state.transactions.filter((t) => {
      if (state.txStatus && t.estado !== state.txStatus) return false;
      if (state.txSearch.trim()) {
        const q = state.txSearch.trim().toLowerCase();
        const hay = `${t.codi_qr_id || ""} ${t.transaction_id || ""} ${t.venta_folio || ""} ${t.payment_id || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    body.innerHTML = `
      <div class="toolbar-row">
        <div>
          <label class="form-label" for="tx-status" style="display:block; margin-bottom:4px;">Estado</label>
          <select id="tx-status" class="select-field toolbar-select">
            <option value="">Todos</option>
            <option value="confirmada" ${state.txStatus === "confirmada" ? "selected" : ""}>Confirmada</option>
            <option value="pendiente" ${state.txStatus === "pendiente" ? "selected" : ""}>Pendiente</option>
            <option value="expirada" ${state.txStatus === "expirada" ? "selected" : ""}>Expirada</option>
            <option value="cancelada" ${state.txStatus === "cancelada" ? "selected" : ""}>Cancelada</option>
          </select>
        </div>
        <div style="flex: 1 1 240px;">
          <label class="form-label" for="tx-search" style="display:block; margin-bottom:4px;">Buscar referencia</label>
          <input id="tx-search" class="input-field" type="search" placeholder="ID QR, folio o transaction ID" value="${escapeHtml(state.txSearch)}" />
        </div>
      </div>

      ${
        filtered.length === 0
          ? `<div class="empty-box"><h3>Sin transacciones digitales</h3><p style="margin:0;">Cada intento de cobro CoDi vía Pey aparecerá aquí con su estado y verificación de webhook.</p></div>`
          : `<div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Proveedor</th>
                    <th>Referencia QR</th>
                    <th>Fecha</th>
                    <th>Venta</th>
                    <th>Webhook</th>
                    <th>Estado</th>
                    <th>Importe</th>
                  </tr>
                </thead>
                <tbody>
                  ${filtered
                    .map(
                      (t) => `
                    <tr class="is-clickable" data-open-tx="${t.id}">
                      <td><strong>${escapeHtml(t.proveedor_nombre || "Pey")} · CoDi</strong></td>
                      <td><span class="sku-tag">${escapeHtml(t.codi_qr_id || "—")}</span></td>
                      <td style="font-size:12.5px; color:var(--tinta-sec); white-space:nowrap;">${escapeHtml(formatDateTime(t.creado_en))}</td>
                      <td><span class="sku-tag">${escapeHtml(t.venta_folio || "—")}</span></td>
                      <td>${t.webhook_verificado ? `<span class="tag tag--ok">✓ Firmado</span>` : `<span class="tag tag--muted">Sin webhook</span>`}</td>
                      <td>${txStatusTag(t.estado)}</td>
                      <td style="font-family:var(--font-mono); font-weight:700;">${formatMoney(t.importe)}</td>
                    </tr>
                  `
                    )
                    .join("")}
                </tbody>
              </table>
            </div>`
      }
    `;

    body.querySelector("#tx-status")?.addEventListener("change", (e) => {
      state.txStatus = e.target.value;
      renderTransactionsTab(body);
    });
    body.querySelector("#tx-search")?.addEventListener("input", (e) => {
      state.txSearch = e.target.value;
      renderTransactionsTab(body);
      const inp = body.querySelector("#tx-search");
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });

    const txById = new Map(state.transactions.map((t) => [String(t.id), t]));
    body.querySelectorAll("[data-open-tx]").forEach((row) => {
      row.addEventListener("click", () => {
        const tx = txById.get(row.dataset.openTx);
        if (tx) {
          openTransactionDetailModal(tx, ctx, async () => {
            await loadAll();
            render();
          });
        }
      });
    });
  }

  render();
}

/* ==========================================================================
   VISTA 25: MODAL DETALLE DE VENTA / RECIBO
   ========================================================================== */
export async function openSaleReceiptModal(saleId, ctx, onUpdated = null) {
  const root = document.getElementById("modal-root");
  root.innerHTML = `
    <div class="modal-backdrop" id="modal-sale-bg">
      <div class="modal-box" role="dialog" aria-modal="true">
        <div class="modal-head"><h2>Cargando recibo…</h2><button type="button" class="modal-close" data-close>×</button></div>
      </div>
    </div>
  `;
  const close = () => {
    root.innerHTML = "";
  };
  root.querySelector("[data-close]")?.addEventListener("click", close);

  try {
    const { venta, items, pagos } = await api.getSale(saleId);
    const bizName = ctx?.state?.business?.nombre_comercial || "Amboolante";

    root.innerHTML = `
      <div class="modal-backdrop" id="modal-sale-bg">
        <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="sale-rec-title">
          <div class="modal-head">
            <div>
              <h2 id="sale-rec-title">Venta ${escapeHtml(venta.folio)}</h2>
              <p class="modal-sub">${escapeHtml(bizName)} · ${escapeHtml(formatDateTime(venta.creada_en))}</p>
            </div>
            <div style="display:flex; align-items:center; gap:8px;">
              ${saleStatusTag(venta.estado)}
              <button type="button" class="modal-close" data-close aria-label="Cerrar">×</button>
            </div>
          </div>

          <div class="data-table-wrap" style="margin-bottom: 14px;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Cant.</th>
                  <th>Artículo</th>
                  <th>Precio</th>
                  <th>Importe</th>
                </tr>
              </thead>
              <tbody>
                ${items
                  .map(
                    (it) => `
                  <tr>
                    <td style="font-family:var(--font-mono);">${formatQty(it.cantidad)}</td>
                    <td>
                      <strong>${escapeHtml(it.nombre_producto)}</strong>
                      ${it.codigo_producto ? ` <span class="sku-tag">${escapeHtml(it.codigo_producto)}</span>` : ""}
                    </td>
                    <td style="font-family:var(--font-mono);">${formatMoney(it.precio_unitario)}</td>
                    <td style="font-family:var(--font-mono); font-weight:700;">${formatMoney(it.importe)}</td>
                  </tr>
                `
                  )
                  .join("")}
              </tbody>
            </table>
          </div>

          <div class="paid-meta-box" style="margin-top:0;">
            <div class="paid-meta-line"><span>Subtotal</span><strong>${formatMoney(venta.subtotal)}</strong></div>
            ${
              Number(venta.descuento || 0) > 0
                ? `<div class="paid-meta-line"><span>Descuento</span><strong>−${formatMoney(venta.descuento)}</strong></div>`
                : ""
            }
            <div class="paid-meta-line" style="font-size:15px; border-top:1px dashed var(--borde-fuerte); padding-top:6px;">
              <span style="color:var(--tinta); font-weight:700;">Total</span>
              <strong>${formatMoney(venta.total)}</strong>
            </div>
          </div>

          <strong style="display:block; font-size:13px; margin-bottom:6px;">Pagos registrados</strong>
          <div style="display:flex; flex-direction:column; gap:6px; margin-bottom:12px;">
            ${pagos
              .map(
                (pg) => `
              <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 10px; border:1px solid var(--borde-suave); border-radius:4px; background:var(--papel-base); font-size:12.5px;">
                <div>
                  <strong>${escapeHtml(pg.metodo_nombre)}</strong>
                  ${pg.transaction_id ? ` · <span class="sku-tag">Tx ${escapeHtml(pg.transaction_id)}</span>` : pg.codi_qr_id ? ` · <span class="sku-tag">QR ${escapeHtml(pg.codi_qr_id)}</span>` : ""}
                </div>
                <div style="display:flex; align-items:center; gap:8px;">
                  ${txStatusTag(pg.estado === "confirmado" ? "confirmada" : pg.estado)}
                  <strong style="font-family:var(--font-mono);">${formatMoney(pg.monto)}</strong>
                </div>
              </div>
            `
              )
              .join("")}
          </div>

          <p class="form-help" style="margin-bottom:14px;">
            Los precios conservan su valor histórico al momento de la venta (aunque el catálogo cambie después).
          </p>

          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" id="btn-rec-print" class="btn-outline btn-sm">Imprimir</button>
            <button type="button" id="btn-rec-copy" class="btn-outline btn-sm">Copiar resumen</button>
            ${
              venta.estado === "pendiente"
                ? `<button type="button" id="btn-rec-cancel" class="btn-outline btn-sm" style="color:var(--terracota); border-color:var(--terracota); margin-left:auto;">Cancelar venta pendiente</button>`
                : ""
            }
          </div>
        </div>
      </div>
    `;

    root.querySelector("[data-close]")?.addEventListener("click", close);
    root.querySelector("#modal-sale-bg")?.addEventListener("click", (e) => {
      if (e.target.id === "modal-sale-bg") close();
    });
    root.querySelector("#btn-rec-print")?.addEventListener("click", () => window.print());
    root.querySelector("#btn-rec-copy")?.addEventListener("click", async () => {
      const txt = `${bizName} · Recibo ${venta.folio}\nTotal: ${formatMoney(venta.total)} (${venta.estado})\n${items
        .map((i) => `- ${formatQty(i.cantidad)}x ${i.nombre_producto}: ${formatMoney(i.importe)}`)
        .join("\n")}`;
      try {
        await navigator.clipboard.writeText(txt);
        showToast("Resumen copiado al portapapeles", "ok");
      } catch {
        showToast("No se pudo copiar automáticamente", "error");
      }
    });
    root.querySelector("#btn-rec-cancel")?.addEventListener("click", async (e) => {
      e.currentTarget.disabled = true;
      try {
        await api.cancelSale(venta.id);
        close();
        showToast(`Venta ${venta.folio} cancelada`, "ok");
        if (onUpdated) await onUpdated();
      } catch (err) {
        showToast(err.message, "error");
        e.currentTarget.disabled = false;
      }
    });
  } catch (err) {
    close();
    showToast(err.message, "error");
  }
}

/* ==========================================================================
   VISTA 26b: MODAL DETALLE DE TRANSACCIÓN DIGITAL
   ========================================================================== */
function openTransactionDetailModal(tx, ctx, onUpdated) {
  const root = document.getElementById("modal-root");
  root.innerHTML = `
    <div class="modal-backdrop" id="modal-tx-bg">
      <div class="modal-box modal-box--sm" role="dialog" aria-modal="true" aria-labelledby="tx-detail-title">
        <div class="modal-head">
          <div>
            <h2 id="tx-detail-title">Transacción ${escapeHtml(tx.codi_qr_id || `#${tx.id}`)}</h2>
            <p class="modal-sub">${escapeHtml(tx.proveedor_nombre || "Pey")} · CoDi</p>
          </div>
          <button type="button" class="modal-close" data-close aria-label="Cerrar">×</button>
        </div>

        <div class="paid-meta-box" style="margin-top:0;">
          <div class="paid-meta-line"><span>Estado</span><div>${txStatusTag(tx.estado)}</div></div>
          <div class="paid-meta-line"><span>Importe</span><strong>${formatMoney(tx.importe)}</strong></div>
          <div class="paid-meta-line"><span>ID QR (Pey)</span><strong>${escapeHtml(tx.codi_qr_id || "—")}</strong></div>
          <div class="paid-meta-line"><span>ID cobro</span><strong>${escapeHtml(tx.payment_id || "—")}</strong></div>
          <div class="paid-meta-line"><span>Creado</span><strong>${escapeHtml(formatDateTime(tx.creado_en))}</strong></div>
          <div class="paid-meta-line"><span>Expira</span><strong>${escapeHtml(formatDateTime(tx.expira_en))}</strong></div>
          <div class="paid-meta-line"><span>Confirmado</span><strong>${escapeHtml(formatDateTime(tx.confirmada_en))}</strong></div>
          <div class="paid-meta-line"><span>Transacción bancaria</span><strong>${escapeHtml(tx.transaction_id || "—")}</strong></div>
          <div class="paid-meta-line">
            <span>Webhook Standard</span>
            <strong>${tx.webhook_verificado ? "✓ Firma verificada" : "Pendiente"}</strong>
          </div>
          <div class="paid-meta-line">
            <span>Venta asociada</span>
            <button type="button" id="btn-tx-open-sale" class="link-btn" style="font-family:var(--font-mono); font-size:12.5px;">
              ${escapeHtml(tx.venta_folio || `#${tx.venta_id}`)} →
            </button>
          </div>
        </div>

        ${
          tx.payment_id
            ? `<button type="button" id="btn-tx-check-live" class="btn-outline" style="width:100%;">Consultar estado con el servidor</button>`
            : ""
        }
      </div>
    </div>
  `;

  const close = () => {
    root.innerHTML = "";
  };
  root.querySelector("[data-close]")?.addEventListener("click", close);
  root.querySelector("#modal-tx-bg")?.addEventListener("click", (e) => {
    if (e.target.id === "modal-tx-bg") close();
  });

  root.querySelector("#btn-tx-open-sale")?.addEventListener("click", () => {
    close();
    openSaleReceiptModal(tx.venta_id, ctx, onUpdated);
  });

  root.querySelector("#btn-tx-check-live")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = "Consultando…";
    try {
      const live = await api.getPayment(tx.payment_id);
      showToast(`Estado actual en servidor: ${live.status}`, live.status === "paid" ? "ok" : "ink");
      if (onUpdated) await onUpdated();
      close();
    } catch (err) {
      showToast(err.message, "error");
      btn.disabled = false;
      btn.textContent = "Consultar estado con el servidor";
    }
  });
}
