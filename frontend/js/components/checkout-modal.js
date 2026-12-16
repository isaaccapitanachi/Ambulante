/**
 * Vistas 19a, 19b, 20, 21, 22 y 23:
 * - 19a / 19b: Selección y distribución de métodos de pago (Efectivo, CoDi, Mixto)
 * - 20 & 21: Generación y visualización de QR CoDi real (pey) + Esperando confirmación vía SSE
 * - 22: Pago confirmado (sello PAGADO + recibo imprimible)
 * - 23: Pago expirado / cancelado / rechazado (reintentar o cambiar método sin perder carrito)
 */

import { api, escapeHtml, formatDateTime, formatMoney, formatQty } from "../api.js";
import { showToast } from "./toast.js";

const CODI_MAX_MXN = 8000;

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function formatClock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

export function openCheckoutFlow({
  items,
  discount = 0,
  notes = "",
  businessName = "Amboolante",
  paymentSetup = null,
  onSaleCompleted,
}) {
  const root = document.getElementById("modal-root");
  if (!root || !items.length) return;

  const subtotal = round2(items.reduce((acc, it) => acc + Number(it.unit_price) * Number(it.quantity), 0));
  const cleanDiscount = Math.min(subtotal, Math.max(0, round2(discount)));
  const total = round2(subtotal - cleanDiscount);

  const codiReady = Boolean(paymentSetup?.codi_enabled);
  const linkedBank =
    paymentSetup?.primary_bank_account ||
    (paymentSetup?.cuentas_bancarias || []).find((b) => b.es_principal) ||
    (paymentSetup?.cuentas_bancarias || [])[0] ||
    null;
  const isBankValidatingInBanxico = Boolean(
    !codiReady &&
      linkedBank &&
      linkedBank.proveedor_cuenta_id &&
      ["pendiente", "validando"].includes(linkedBank.estado)
  );
  const liveCodiStatus = paymentSetup?.pey_live_bank?.codiStatus || "";

  let activeEventSource = null;
  let activeTimer = null;

  const state = {
    mode: codiReady ? "CODI" : "EFECTIVO", // "EFECTIVO" | "CODI" | "MIXTO"
    showCodiSetupNotice: false,
    cashPart: round2(total / 2),
    codiPart: round2(total - round2(total / 2)),
    cashReceived: total,
    lastSaleResponse: null,
    lastPaymentsSent: [],
    lastCashReceived: total,
    lastChange: 0,
  };

  function cleanupLive() {
    if (activeEventSource) {
      try {
        activeEventSource.close();
      } catch {
        // noop
      }
      activeEventSource = null;
    }
    if (activeTimer) {
      window.clearInterval(activeTimer);
      activeTimer = null;
    }
  }

  function closeModal() {
    cleanupLive();
    root.innerHTML = "";
  }

  /* ========================================================================
     VISTAS 19a y 19b: SELECCIÓN Y DISTRIBUCIÓN DE MÉTODOS DE PAGO
     ======================================================================== */
  function renderMethodSelection() {
    cleanupLive();
    const isMixed = state.mode === "MIXTO";
    const isCash = state.mode === "EFECTIVO";
    const isCodi = state.mode === "CODI";

    const cashAmt = isCash ? total : isMixed ? round2(state.cashPart) : 0;
    const codiAmt = isCodi ? total : isMixed ? round2(state.codiPart) : 0;
    const assigned = round2(cashAmt + codiAmt);
    const remaining = round2(total - assigned);
    const needsCashInput = cashAmt > 0;
    const change = needsCashInput ? Math.max(0, round2(state.cashReceived - cashAmt)) : 0;
    const codiTooHigh = codiAmt > CODI_MAX_MXN;
    const codiBlocked = codiAmt > 0 && !codiReady;
    const valid =
      Math.abs(remaining) < 0.005 &&
      total > 0 &&
      !codiTooHigh &&
      !codiBlocked &&
      (!isMixed || (cashAmt > 0 && codiAmt > 0)) &&
      (!needsCashInput || state.cashReceived >= cashAmt);

    const ctaText = isCash
      ? `Confirmar cobro en efectivo (${formatMoney(total)})`
      : isCodi
        ? `Generar QR CoDi (${formatMoney(total)})`
        : `Registrar efectivo y generar QR CoDi (${formatMoney(codiAmt)})`;

    root.innerHTML = `
      <div class="modal-backdrop" id="modal-checkout-bg">
        <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="checkout-title">
          <div class="modal-head">
            <div>
              <h2 id="checkout-title">¿Cómo te pagan?</h2>
              <p class="modal-sub">Total de la venta: <strong>${formatMoney(total)}</strong></p>
            </div>
            <button type="button" class="modal-close" data-close aria-label="Cerrar">×</button>
          </div>

          <div class="pay-method-grid">
            <button type="button" class="pay-method-card ${isCash ? "is-selected" : ""}" data-select-mode="EFECTIVO">
              <strong><span>$ Efectivo</span></strong>
              <span>Lo recibes en mano. Se confirma al instante y entra a tu corte.</span>
            </button>
            <button type="button" class="pay-method-card pay-method-card--codi ${isCodi ? "is-selected" : ""}" data-select-mode="CODI" style="${codiReady ? "" : "opacity: 0.78;"}">
              <strong>
                <span>QR CoDi</span>
                ${
                  codiReady
                    ? `<span class="tag tag--ok">0% comisión</span>`
                    : isBankValidatingInBanxico
                      ? `<span class="tag tag--warn">En validación Banxico</span>`
                      : `<span class="tag tag--warn">Sin validar en Pey</span>`
                }
              </strong>
              <span>
                ${
                  codiReady && linkedBank
                    ? `Directo a ${escapeHtml(linkedBank.banco || "Banco")} · ${escapeHtml(linkedBank.cuenta_enmascarada || "")}`
                    : isBankValidatingInBanxico
                      ? `${escapeHtml(linkedBank.banco)} · ${escapeHtml(linkedBank.cuenta_enmascarada)} en espera de alta Banxico (${escapeHtml(liveCodiStatus || "PENDING")}).`
                      : "Registra y valida tu CLABE ante Pey para cobrar con QR CoDi directo a tu cuenta."
                }
              </span>
            </button>
          </div>

          ${
            !codiReady
              ? `<div class="notice-bar notice-bar--warn" style="margin-bottom: 12px; align-items: flex-start; flex-direction: column; gap: 8px;">
                  <span>
                    ${
                      isBankValidatingInBanxico
                        ? `<strong>Cuenta registrada en Pey (${escapeHtml(linkedBank.proveedor_cuenta_id)}):</strong> Banxico aún está activando tu CLABE (${escapeHtml(liveCodiStatus || "PENDING")}, tarda hasta 5 días hábiles). Por seguridad, no generamos QR hacia otra cuenta mientras tanto.`
                        : `<strong>CoDi bloqueado hasta validar tu CLABE en Pey:</strong> este puesto todavía no tiene un <code>bankAccountId</code> activo en Pey. Por seguridad, nunca enviamos tus cobros a otra cuenta.`
                    }
                  </span>
                  <button type="button" id="btn-go-link-pey" class="btn-outline btn-xs">
                    ${isBankValidatingInBanxico ? "Ver estado real en Pey / cambiar cuenta →" : "Validar CLABE y vincular Pey →"}
                  </button>
                </div>`
              : ""
          }

          <div style="margin-bottom: 12px;">
            ${
              codiReady
                ? `<button type="button" id="btn-toggle-mixed" class="link-btn" style="font-size: 13px;">
                    ${isMixed ? "− Usar un solo método de pago" : "+ Dividir con otro método (Pago mixto: Efectivo + CoDi)"}
                  </button>`
                : `<span style="font-size: 12.5px; color: var(--tinta-suave);">El pago mixto (Efectivo + CoDi) se habilita al vincular tu cuenta Pey.</span>`
            }
          </div>

          ${
            isMixed
              ? `<div class="mixed-box">
                  <strong style="display:block; font-size:13px; margin-bottom:8px;">Distribución de pago mixto</strong>
                  <div class="form-grid">
                    <div class="form-group">
                      <label class="form-label" for="mix-cash">Monto en Efectivo (MXN)</label>
                      <input id="mix-cash" class="input-field" type="number" min="0.01" max="${total}" step="0.01" value="${cashAmt.toFixed(2)}" />
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="mix-codi">Monto en CoDi QR (MXN)</label>
                      <input id="mix-codi" class="input-field" type="number" min="0.01" max="${Math.min(total, CODI_MAX_MXN)}" step="0.01" value="${codiAmt.toFixed(2)}" />
                    </div>
                  </div>
                  <div class="bill-chips" style="margin-top:8px;">
                    <button type="button" class="bill-chip" data-mix-split="0.5">50% / 50%</button>
                    <button type="button" class="bill-chip" data-mix-cash="20">$20 efectivo</button>
                    <button type="button" class="bill-chip" data-mix-cash="50">$50 efectivo</button>
                    <button type="button" class="bill-chip" data-mix-cash="100">$100 efectivo</button>
                  </div>
                </div>`
              : ""
          }

          ${
            needsCashInput
              ? `<div class="form-group">
                  <label class="form-label" for="cash-received-input">¿Con cuánto paga en efectivo?</label>
                  <input id="cash-received-input" class="input-field" type="number" min="${cashAmt.toFixed(2)}" step="0.01" value="${round2(state.cashReceived).toFixed(2)}" />
                  <div class="bill-chips">
                    <button type="button" class="bill-chip" data-bill="${cashAmt.toFixed(2)}">Exacto</button>
                    <button type="button" class="bill-chip" data-bill="50">$50</button>
                    <button type="button" class="bill-chip" data-bill="100">$100</button>
                    <button type="button" class="bill-chip" data-bill="200">$200</button>
                    <button type="button" class="bill-chip" data-bill="500">$500</button>
                  </div>
                  <p class="form-help" id="cash-change-preview" style="margin-top:6px; font-weight:700; color:${state.cashReceived >= cashAmt ? "var(--nopal)" : "var(--terracota)"};">
                    ${
                      state.cashReceived >= cashAmt
                        ? `Cambio a entregar: ${formatMoney(change)}`
                        : `Faltan ${formatMoney(cashAmt - state.cashReceived)} para cubrir el efectivo.`
                    }
                  </p>
                </div>`
              : ""
          }

          ${
            codiTooHigh
              ? `<div class="notice-bar notice-bar--danger">
                  <span>El monto CoDi supera el límite rápido de Banxico ($8,000.00 MXN). Usa pago mixto para dividir el cobro.</span>
                </div>`
              : ""
          }

          <div class="checkout-totals-strip">
            <div>
              <small>Total</small>
              <strong>${formatMoney(total)}</strong>
            </div>
            <div>
              <small>Asignado</small>
              <strong>${formatMoney(assigned)}</strong>
            </div>
            <div>
              <small>Por asignar</small>
              <strong style="color: ${Math.abs(remaining) < 0.005 ? "var(--nopal)" : "var(--terracota)"};">${formatMoney(remaining)}</strong>
            </div>
          </div>

          <button type="button" id="btn-confirm-checkout" class="btn-primary" style="width: 100%;" ${valid ? "" : "disabled"}>
            ${ctaText}
          </button>
          <button type="button" class="cart-clear-btn" data-close>Volver al carrito</button>
        </div>
      </div>
    `;

    root.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", closeModal));
    root.querySelector("#modal-checkout-bg")?.addEventListener("click", (e) => {
      if (e.target.id === "modal-checkout-bg") closeModal();
    });

    root.querySelectorAll("[data-select-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetMode = btn.dataset.selectMode;
        if (targetMode === "CODI" && !codiReady) {
          state.showCodiSetupNotice = true;
          showToast("Primero vincula tu CLABE y autoriza Pey para cobrar con CoDi.", "error");
          return;
        }
        state.mode = targetMode;
        if (state.mode === "EFECTIVO") {
          state.cashReceived = total;
        }
        renderMethodSelection();
      });
    });

    root.querySelector("#btn-go-link-pey")?.addEventListener("click", () => {
      closeModal();
      window.location.hash = "#vinculacion-pey";
    });

    root.querySelector("#btn-toggle-mixed")?.addEventListener("click", () => {
      if (state.mode === "MIXTO") {
        state.mode = "CODI";
      } else {
        state.mode = "MIXTO";
        state.cashPart = round2(Math.min(total - 0.01, Math.max(0.01, total / 2)));
        state.codiPart = round2(total - state.cashPart);
        state.cashReceived = state.cashPart;
      }
      renderMethodSelection();
    });

    root.querySelector("#mix-cash")?.addEventListener("change", (e) => {
      const val = Math.max(0, Math.min(total, round2(e.target.value)));
      state.cashPart = val;
      state.codiPart = round2(total - val);
      state.cashReceived = Math.max(state.cashReceived, val);
      renderMethodSelection();
    });

    root.querySelector("#mix-codi")?.addEventListener("change", (e) => {
      const val = Math.max(0, Math.min(total, round2(e.target.value)));
      state.codiPart = val;
      state.cashPart = round2(total - val);
      state.cashReceived = Math.max(state.cashReceived, state.cashPart);
      renderMethodSelection();
    });

    root.querySelectorAll("[data-mix-split]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.cashPart = round2(total * Number(btn.dataset.mixSplit));
        state.codiPart = round2(total - state.cashPart);
        state.cashReceived = state.cashPart;
        renderMethodSelection();
      });
    });

    root.querySelectorAll("[data-mix-cash]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const c = Math.min(round2(total - 0.01), Number(btn.dataset.mixCash));
        if (c > 0) {
          state.cashPart = c;
          state.codiPart = round2(total - c);
          state.cashReceived = c;
          renderMethodSelection();
        }
      });
    });

    root.querySelector("#cash-received-input")?.addEventListener("input", (e) => {
      state.cashReceived = round2(e.target.value);
      const preview = root.querySelector("#cash-change-preview");
      const btn = root.querySelector("#btn-confirm-checkout");
      const diff = round2(state.cashReceived - cashAmt);
      if (preview) {
        preview.style.color = diff >= 0 ? "var(--nopal)" : "var(--terracota)";
        preview.textContent =
          diff >= 0
            ? `Cambio a entregar: ${formatMoney(diff)}`
            : `Faltan ${formatMoney(Math.abs(diff))} para cubrir el efectivo.`;
      }
      if (btn) {
        btn.disabled = !(Math.abs(remaining) < 0.005 && !codiTooHigh && diff >= 0);
      }
    });

    root.querySelectorAll("[data-bill]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.cashReceived = round2(btn.dataset.bill);
        renderMethodSelection();
      });
    });

    root.querySelector("#btn-confirm-checkout")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = codiAmt > 0 ? "Generando QR CoDi en Pey…" : "Registrando venta…";

      const payments = [];
      if (cashAmt > 0) payments.push({ metodo: "EFECTIVO", monto: cashAmt.toFixed(2) });
      if (codiAmt > 0) payments.push({ metodo: "CODI", monto: codiAmt.toFixed(2) });

      state.lastPaymentsSent = payments;
      state.lastCashReceived = state.cashReceived;
      state.lastChange = cashAmt > 0 ? Math.max(0, round2(state.cashReceived - cashAmt)) : 0;

      await submitSale(payments);
    });
  }

  async function submitSale(payments) {
    const payload = {
      items: items.map((it) => ({
        producto_id: it.producto_id || null,
        codigo_producto: it.codigo_producto || null,
        nombre_producto: it.name,
        cantidad: Number(it.quantity),
        precio_unitario: Number(it.unit_price).toFixed(2),
      })),
      payments,
      descuento: cleanDiscount.toFixed(2),
      notas: notes.trim() || null,
      codi_concept: `Venta ${businessName}`.slice(0, 40),
      codi_expiration_seconds: 600,
    };

    try {
      const res = await api.createSale(payload);
      state.lastSaleResponse = res;
      if (res.codi_payment) {
        renderCodiQrModal(res);
      } else {
        renderPaidModal({
          venta: res.venta,
          items: res.items,
          paymentRecord: null,
          inventoryMovements: res.inventory_movements || [],
        });
      }
    } catch (err) {
      showToast(err.message, "error");
      renderMethodSelection();
    }
  }

  /* ========================================================================
     VISTAS 20 y 21: QR CODI REAL + ESPERANDO CONFIRMACIÓN EN VIVO (SSE)
     ======================================================================== */
  function renderCodiQrModal(saleResponse) {
    cleanupLive();
    const { venta, codi_payment: pay, destination_account: destAccount } = saleResponse;
    const dest = destAccount || linkedBank || null;
    const isMixed = Number(pay.amount) < Number(venta.total);
    const expiresAtMs = pay.expires_at ? new Date(pay.expires_at).getTime() : Date.now() + 600000;
    const openedAtMs = Date.now();
    let settled = false;

    root.innerHTML = `
      <div class="modal-backdrop" id="modal-codi-bg">
        <div class="modal-box modal-box--sm" role="dialog" aria-modal="true" aria-labelledby="codi-qr-title">
          <div class="modal-head" style="margin-bottom: 6px;">
            <span class="tag tag--info">CoDi · 0% comisión</span>
            <button type="button" class="modal-close" id="btn-qr-x" aria-label="Cancelar cobro">×</button>
          </div>

          <div class="codi-ticket">
            <div class="codi-ticket-eyebrow" id="codi-qr-title">
              ${escapeHtml(businessName)}
              ${isMixed ? ` · PARTE CODI DE ${formatMoney(venta.total)}` : ""}
            </div>
            <div class="codi-ticket-amount">${formatMoney(pay.amount)}</div>

            <div class="codi-qr-frame">
              ${
                pay.qr_image_data_url
                  ? `<img src="${pay.qr_image_data_url}" alt="Código QR CoDi por ${formatMoney(pay.amount)}" />`
                  : `<div style="padding: 24px; font-size: 13px;">QR generado sin imagen</div>`
              }
            </div>

            <div>
              <div class="codi-live-status" id="codi-live-status">
                <span class="codi-live-dot" aria-hidden="true"></span>
                <span id="codi-status-text">Esperando pago del cliente…</span>
              </div>
            </div>

            <div class="codi-countdown" id="codi-countdown">El QR vence en 10:00</div>

            <div class="codi-ticket-meta">
              <div>PAGO DIRECTO VÍA SPEI · 0% COMISIÓN</div>
              <div>Ref. ${escapeHtml(pay.num_ref || "—")} · Venta ${escapeHtml(venta.folio)}</div>
              <div>ID QR: ${escapeHtml(pay.codi_qr_id)}</div>
              ${
                dest
                  ? `<div style="margin-top: 6px; padding-top: 6px; border-top: 1px dashed var(--borde-suave); color: var(--tinta); font-weight: 600;">
                      Depósito directo a: ${escapeHtml(dest.banco || "Banco")} · ${escapeHtml(dest.cuenta_enmascarada || "—")}
                    </div>
                    <div style="font-size: 11px; color: var(--tinta-suave);">
                      Titular: ${escapeHtml(dest.titular || "—")} · ID Pey: ${escapeHtml(dest.bank_account_id || pay.bank_account_id || "—")}
                    </div>`
                  : ""
              }
            </div>

            <div class="codi-ticket-actions">
              <button type="button" id="btn-check-codi-status" class="btn-outline btn-sm">Actualizar estado</button>
              <button type="button" id="btn-cancel-codi" class="btn-outline btn-sm" style="color: var(--terracota); border-color: var(--terracota);">
                Cancelar / cambiar método
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    const statusTextEl = root.querySelector("#codi-status-text");
    const countdownEl = root.querySelector("#codi-countdown");

    const handlePaymentUpdate = (record) => {
      if (settled || !record) return;
      if (record.status === "paid") {
        settled = true;
        cleanupLive();
        renderPaidModal({
          venta: { ...venta, estado: "pagada", pagada_en: record.paid_at || new Date().toISOString() },
          items: saleResponse.items,
          paymentRecord: record,
          inventoryMovements: [],
        });
      } else if (record.status === "expired" || record.status === "failed") {
        settled = true;
        cleanupLive();
        renderExpiredOrCanceledModal({
          reason: record.status === "expired" ? "expired" : "failed",
          folio: venta.folio,
        });
      }
    };

    // 1. Conexión SSE en tiempo real al servidor de Railway
    try {
      activeEventSource = new EventSource(api.paymentEventsUrl(pay.payment_id));
      activeEventSource.addEventListener("status", (ev) => {
        try {
          const parsed = JSON.parse(ev.data);
          handlePaymentUpdate(parsed);
        } catch {
          // noop
        }
      });
    } catch {
      // Fallback: botón Actualizar estado
    }

    // 2. Cuenta regresiva en vivo + transición visual a Vista 21 ("Sigue pendiente...")
    const tick = () => {
      const remSec = Math.ceil((expiresAtMs - Date.now()) / 1000);
      if (countdownEl) {
        countdownEl.textContent = `El QR vence en ${formatClock(remSec)}`;
      }
      if (Date.now() - openedAtMs > 15000 && statusTextEl && !settled) {
        statusTextEl.textContent = "Sigue pendiente. Esperando confirmación bancaria…";
      }
      if (remSec <= 0 && !settled) {
        // Verificar una última vez contra el servidor antes de marcar expirado
        api
          .getPayment(pay.payment_id)
          .then((rec) => {
            if (rec.status === "paid") {
              handlePaymentUpdate(rec);
            } else {
              settled = true;
              cleanupLive();
              renderExpiredOrCanceledModal({ reason: "expired", folio: venta.folio });
            }
          })
          .catch(() => {
            settled = true;
            cleanupLive();
            renderExpiredOrCanceledModal({ reason: "expired", folio: venta.folio });
          });
      }
    };
    tick();
    activeTimer = window.setInterval(tick, 1000);

    // 3. Botón manual "Actualizar estado" (consulta real al servidor, NUNCA simula pago)
    root.querySelector("#btn-check-codi-status")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = "Consultando…";
      try {
        const rec = await api.getPayment(pay.payment_id);
        if (rec.status === "paid" || rec.status === "expired" || rec.status === "failed") {
          handlePaymentUpdate(rec);
        } else {
          if (statusTextEl) {
            statusTextEl.textContent = "Sigue pendiente. Esperando confirmación bancaria…";
          }
          showToast("El banco aún no confirma el pago CoDi.", "ink");
        }
      } catch (err) {
        showToast(err.message, "error");
      } finally {
        if (!settled) {
          btn.disabled = false;
          btn.textContent = "Actualizar estado";
        }
      }
    });

    // 4. Cancelar cobro pendiente limpiamente en BD
    const cancelAndLeave = async () => {
      if (settled) return;
      settled = true;
      cleanupLive();
      try {
        await api.cancelSale(venta.id);
      } catch {
        // si ya expiró o se canceló, continuar
      }
      renderExpiredOrCanceledModal({ reason: "canceled", folio: venta.folio });
    };

    root.querySelector("#btn-cancel-codi")?.addEventListener("click", cancelAndLeave);
    root.querySelector("#btn-qr-x")?.addEventListener("click", cancelAndLeave);
  }

  /* ========================================================================
     VISTA 22: PAGO CONFIRMADO (SELLO PAGADO + RECIBO)
     ======================================================================== */
  function renderPaidModal({ venta, items: soldItems, paymentRecord, inventoryMovements }) {
    cleanupLive();
    const isCodi = Boolean(paymentRecord);
    const cashLine = state.lastPaymentsSent.find((p) => p.metodo === "EFECTIVO");
    const codiLine = state.lastPaymentsSent.find((p) => p.metodo === "CODI");

    root.innerHTML = `
      <div class="modal-backdrop" id="modal-paid-bg">
        <div class="modal-box modal-box--sm" role="dialog" aria-modal="true" aria-labelledby="paid-title">
          <div class="paid-result">
            <img src="./assets/sello-pagado.svg" alt="Sello Pagado" class="paid-stamp-img animate-stamp" />
            <h2 id="paid-title">¡Pagada!</h2>
            <div class="paid-amount">${formatMoney(venta.total)}</div>
            <p style="margin: 0; font-size: 13px; color: var(--tinta-sec);">
              ${
                isCodi
                  ? `Confirmado por el banco vía webhook (${formatDateTime(paymentRecord.paid_at)})`
                  : `Registrado en efectivo (${formatDateTime(venta.pagada_en || new Date().toISOString())})`
              }
            </p>

            <div class="paid-meta-box">
              <div class="paid-meta-line">
                <span>Folio</span>
                <strong>${escapeHtml(venta.folio)}</strong>
              </div>
              ${
                codiLine
                  ? `<div class="paid-meta-line">
                      <span>CoDi (0% comisión)</span>
                      <strong>${formatMoney(codiLine.monto)}</strong>
                    </div>`
                  : ""
              }
              ${
                paymentRecord?.transaction_id
                  ? `<div class="paid-meta-line">
                      <span>Ref. bancaria</span>
                      <strong>${escapeHtml(paymentRecord.transaction_id)}</strong>
                    </div>`
                  : ""
              }
              ${
                cashLine
                  ? `<div class="paid-meta-line">
                      <span>Efectivo</span>
                      <strong>${formatMoney(cashLine.monto)}${state.lastChange > 0 ? ` · cambio ${formatMoney(state.lastChange)}` : ""}</strong>
                    </div>`
                  : ""
              }
              <div class="paid-meta-line">
                <span>Inventario</span>
                <strong style="color: var(--nopal);">✓ Descontado automáticamente</strong>
              </div>
            </div>

            <button type="button" id="btn-new-sale" class="btn-primary" style="width: 100%; background: var(--nopal);">
              Nueva venta
            </button>
            <button type="button" id="btn-view-receipt" class="cart-clear-btn">
              Ver recibo detallado
            </button>
          </div>
        </div>
      </div>
    `;

    const finish = () => {
      closeModal();
      if (typeof onSaleCompleted === "function") onSaleCompleted();
    };

    root.querySelector("#btn-new-sale")?.addEventListener("click", finish);
    root.querySelector("#btn-view-receipt")?.addEventListener("click", () => {
      renderReceiptPreview({ venta, soldItems, paymentRecord, onDone: finish });
    });
  }

  function renderReceiptPreview({ venta, soldItems, paymentRecord, onDone }) {
    root.innerHTML = `
      <div class="modal-backdrop" id="modal-receipt-bg">
        <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="receipt-title">
          <div class="modal-head">
            <div>
              <h2 id="receipt-title">Recibo · ${escapeHtml(venta.folio)}</h2>
              <p class="modal-sub">${escapeHtml(businessName)} · ${formatDateTime(venta.pagada_en || venta.creada_en)}</p>
            </div>
            <span class="tag tag--ok">Pagada</span>
          </div>

          <div class="data-table-wrap" style="margin-bottom: 14px;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Cant.</th>
                  <th>Artículo</th>
                  <th>P. Unit</th>
                  <th>Importe</th>
                </tr>
              </thead>
              <tbody>
                ${(soldItems || [])
                  .map(
                    (it) => `
                  <tr>
                    <td style="font-family: var(--font-mono);">${formatQty(it.cantidad)}</td>
                    <td><strong>${escapeHtml(it.nombre_producto)}</strong></td>
                    <td style="font-family: var(--font-mono);">${formatMoney(it.precio_unitario)}</td>
                    <td style="font-family: var(--font-mono); font-weight: 700;">${formatMoney(it.importe)}</td>
                  </tr>
                `
                  )
                  .join("")}
              </tbody>
            </table>
          </div>

          <div class="paid-meta-box" style="margin-top: 0;">
            <div class="paid-meta-line">
              <span>Subtotal</span>
              <strong>${formatMoney(venta.subtotal)}</strong>
            </div>
            ${
              Number(venta.descuento || 0) > 0
                ? `<div class="paid-meta-line">
                    <span>Descuento</span>
                    <strong>−${formatMoney(venta.descuento)}</strong>
                  </div>`
                : ""
            }
            <div class="paid-meta-line" style="font-size: 15px; border-top: 1px dashed var(--borde-fuerte); padding-top: 6px;">
              <span style="color: var(--tinta); font-weight: 700;">Total pagado</span>
              <strong>${formatMoney(venta.total)}</strong>
            </div>
            ${
              paymentRecord?.transaction_id
                ? `<div class="paid-meta-line">
                    <span>Transaction ID (Pey/SPEI)</span>
                    <strong>${escapeHtml(paymentRecord.transaction_id)}</strong>
                  </div>`
                : ""
            }
          </div>

          <div style="display: flex; gap: 10px;">
            <button type="button" id="btn-print-receipt" class="btn-outline" style="flex: 1;">Imprimir</button>
            <button type="button" id="btn-receipt-done" class="btn-primary" style="flex: 1;">Listo · Nueva venta</button>
          </div>
        </div>
      </div>
    `;
    root.querySelector("#btn-print-receipt")?.addEventListener("click", () => window.print());
    root.querySelector("#btn-receipt-done")?.addEventListener("click", onDone);
  }

  /* ========================================================================
     VISTA 23: PAGO EXPIRADO / CANCELADO / RECHAZADO
     ======================================================================== */
  function renderExpiredOrCanceledModal({ reason, folio }) {
    cleanupLive();
    const isExpired = reason === "expired";
    const title = isExpired
      ? "QR expirado"
      : reason === "canceled"
        ? "Cobro cancelado"
        : "Pago no completado";
    const desc = isExpired
      ? "El cliente no pagó a tiempo. No se cobró nada y no se descontó inventario. El QR anterior queda sin efecto, así que nadie puede pagar doble."
      : "Cancelaste el cobro pendiente antes de que el banco lo confirmara. No se cobró nada y tu inventario sigue intacto.";

    root.innerHTML = `
      <div class="modal-backdrop" id="modal-expired-bg">
        <div class="modal-box modal-box--sm" role="dialog" aria-modal="true" aria-labelledby="expired-title">
          <div class="modal-head" style="justify-content: flex-end; margin-bottom: 0;">
            <button type="button" class="modal-close" data-close aria-label="Cerrar">×</button>
          </div>
          <div class="expired-result">
            <div class="expired-badge-icon">!</div>
            <h2 id="expired-title" style="margin: 0 0 8px; font-family: var(--font-display); font-size: 24px;">${title}</h2>
            <p style="margin: 0 0 10px; font-size: 13.5px; color: var(--tinta-sec);">${desc}</p>
            ${folio ? `<p class="form-help" style="margin-bottom: 16px;">Folio cancelado: <span class="sku-tag">${escapeHtml(folio)}</span></p>` : ""}

            <div style="display: flex; flex-direction: column; gap: 8px;">
              <button type="button" id="btn-retry-qr" class="btn-primary" style="width: 100%;">
                Generar nuevo QR
              </button>
              <button type="button" id="btn-change-method" class="btn-outline" style="width: 100%;">
                Cambiar método de pago
              </button>
              <button type="button" class="cart-clear-btn" data-close>
                Volver al carrito
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", closeModal));
    root.querySelector("#btn-change-method")?.addEventListener("click", renderMethodSelection);
    root.querySelector("#btn-retry-qr")?.addEventListener("click", async (e) => {
      e.currentTarget.disabled = true;
      e.currentTarget.textContent = "Generando nuevo QR…";
      const payments = state.lastPaymentsSent.length
        ? state.lastPaymentsSent
        : [{ metodo: "CODI", monto: total.toFixed(2) }];
      await submitSale(payments);
    });
  }

  renderMethodSelection();
}
