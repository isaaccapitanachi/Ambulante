/**
 * Vistas 27a, 28a, 28b, 29, 30a y 30b:
 * - 30a / 30b: Panel de ventas y gráficas (Hoy / 7 días / 30 días), ventas por hora,
 *              lo más vendido, desglose por método de pago y cortes guardados.
 * - 27a: Modal Horario del negocio (GET/PUT /api/business/schedule)
 * - 28a / 28b: Modal Cerrar negocio y guardar corte de caja con confirmación
 * - 29: Modal Detalle de corte guardado (GET /api/shifts/cortes/{id})
 */

import { api, escapeHtml, formatDateTime, formatMoney, formatQty } from "../api.js";
import { showToast } from "../components/toast.js";

const DAY_NAMES = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const HALF_HOUR_SLOTS = Array.from({ length: 48 }, (_, i) => {
  const hh = String(Math.floor(i / 2)).padStart(2, "0");
  const mm = i % 2 === 0 ? "00" : "30";
  return `${hh}:${mm}`;
});

function formatTime12h(hhmm) {
  const [hStr, mStr] = (hhmm || "09:00").split(":");
  const h24 = Number(hStr);
  const period = h24 >= 12 ? "pm" : "am";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${mStr} ${period}`;
}

function buildTimeOptionsHtml(selectedVal) {
  const norm = /^\d{2}:\d{2}$/.test(selectedVal) ? selectedVal : "09:00";
  const slots = HALF_HOUR_SLOTS.includes(norm)
    ? HALF_HOUR_SLOTS
    : [...HALF_HOUR_SLOTS, norm].sort();
  return slots
    .map((val) => `<option value="${val}" ${val === norm ? "selected" : ""}>${formatTime12h(val)}</option>`)
    .join("");
}

export async function renderVentasView(container, ctx) {
  const state = {
    range: "hoy", // "hoy" | "7d" | "30d"
    showHourlyTable: false,
    dailyReport: null,
    allSales: [],
    currentShift: null,
    shiftsHistory: [],
  };

  container.innerHTML = `
    <div class="view-header"><h1 class="view-title">Ventas</h1></div>
    <div class="empty-box">Cargando panel de ventas y cortes desde PostgreSQL…</div>
  `;

  async function loadAll() {
    const [daily, allSales, currentShift, shiftsHistory] = await Promise.all([
      api.getDailyReport(),
      api.listSales({ limit: 500 }),
      api.getCurrentShift().catch(() => ({ jornada: null, resumen: null })),
      api.listShiftsHistory(30).catch(() => []),
    ]);
    state.dailyReport = daily;
    state.allSales = allSales;
    state.currentShift = currentShift;
    state.shiftsHistory = shiftsHistory;
  }

  try {
    await loadAll();
  } catch (err) {
    container.innerHTML = `
      <div class="view-header"><h1 class="view-title">Ventas</h1></div>
      <div class="notice-bar notice-bar--danger">
        <span>Error al cargar ventas: ${escapeHtml(err.message)}</span>
        <button type="button" id="btn-retry-ventas" class="btn-outline btn-xs">Reintentar</button>
      </div>
    `;
    container.querySelector("#btn-retry-ventas")?.addEventListener("click", () =>
      renderVentasView(container, ctx)
    );
    return;
  }

  function computeMetrics() {
    if (state.range === "hoy" && state.dailyReport) {
      const k = state.dailyReport.kpis || {};
      const byMethod = state.dailyReport.por_metodo || [];
      const codiRow = byMethod.find((m) => m.codigo === "CODI");
      const cashRow = byMethod.find((m) => m.codigo === "EFECTIVO");
      return {
        heading: "Ventas de hoy",
        total: Number(k.total_ingresos || 0),
        orders: Number(k.total_ordenes || 0),
        avgTicket: Number(k.ticket_promedio || 0),
        pending: Number(k.pendientes || 0),
        codiTotal: Number(codiRow?.total || 0),
        codiOps: Number(codiRow?.operaciones || 0),
        cashTotal: Number(cashRow?.total || 0),
        cashOps: Number(cashRow?.operaciones || 0),
        byHour: state.dailyReport.por_hora || [],
        topProducts: state.dailyReport.top_productos || [],
      };
    }

    const days = state.range === "7d" ? 7 : 30;
    const cutoff = Date.now() - days * 86400 * 1000;
    const scoped = state.allSales.filter((s) => s.creada_en && new Date(s.creada_en).getTime() >= cutoff);
    const paid = scoped.filter((s) => s.estado === "pagada");
    const pending = scoped.filter((s) => s.estado === "pendiente").length;
    const total = paid.reduce((acc, s) => acc + Number(s.total || 0), 0);
    const orders = paid.length;
    const avgTicket = orders > 0 ? total / orders : 0;

    // Aproximación por método desde metodos_pago para rangos multi-día
    let codiTotal = 0;
    let codiOps = 0;
    let cashTotal = 0;
    let cashOps = 0;
    const hourMap = new Map();

    for (const s of paid) {
      const methods = s.metodos_pago || [];
      const amt = Number(s.total || 0);
      if (methods.includes("CODI") && !methods.includes("EFECTIVO")) {
        codiTotal += amt;
        codiOps += 1;
      } else if (methods.includes("EFECTIVO") && !methods.includes("CODI")) {
        cashTotal += amt;
        cashOps += 1;
      } else if (methods.length > 1) {
        codiTotal += amt / 2;
        cashTotal += amt / 2;
        codiOps += 1;
        cashOps += 1;
      }
      const h = new Date(s.pagada_en || s.creada_en).getHours();
      const prev = hourMap.get(h) || { hora: h, total: 0, ventas: 0 };
      prev.total += amt;
      prev.ventas += 1;
      hourMap.set(h, prev);
    }

    return {
      heading: state.range === "7d" ? "Ventas · últimos 7 días" : "Ventas · últimos 30 días",
      total,
      orders,
      avgTicket,
      pending,
      codiTotal,
      codiOps,
      cashTotal,
      cashOps,
      byHour: Array.from(hourMap.values()).sort((a, b) => a.hora - b.hora),
      topProducts: state.dailyReport?.top_productos || [],
    };
  }

  function render() {
    const m = computeMetrics();
    const openShift = state.currentShift?.jornada || null;
    const closedCortes = state.shiftsHistory.filter((sh) => sh.corte_id);

    // Preparar barras horarias (8h a 22h o rango con datos)
    const hourMap = new Map(m.byHour.map((r) => [Number(r.hora), Number(r.total || 0)]));
    const minH = m.byHour.length ? Math.min(8, ...m.byHour.map((r) => Number(r.hora))) : 8;
    const maxH = m.byHour.length ? Math.max(21, ...m.byHour.map((r) => Number(r.hora))) : 21;
    const hours = [];
    for (let h = minH; h <= maxH; h += 1) {
      hours.push({ hora: h, total: hourMap.get(h) || 0 });
    }
    const peakTotal = Math.max(0, ...hours.map((h) => h.total));
    const peakHour = hours.find((h) => h.total === peakTotal && peakTotal > 0);

    const maxTopIngresos = Math.max(1, ...m.topProducts.map((p) => Number(p.ingresos || 0)));

    container.innerHTML = `
      <div class="view-header">
        <div>
          <h1 class="view-title">${escapeHtml(m.heading)}</h1>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
          <div class="filter-strip" style="margin:0;">
            <button type="button" class="filter-btn ${state.range === "hoy" ? "is-active" : ""}" data-range="hoy">Hoy</button>
            <button type="button" class="filter-btn ${state.range === "7d" ? "is-active" : ""}" data-range="7d">7 días</button>
            <button type="button" class="filter-btn ${state.range === "30d" ? "is-active" : ""}" data-range="30d">30 días</button>
          </div>
          <button type="button" id="btn-open-schedule" class="btn-outline btn-sm">Horario</button>
          ${
            openShift
              ? `<button type="button" id="btn-close-shift" class="btn-primary btn-sm">Cerrar negocio y hacer corte</button>`
              : `<button type="button" id="btn-open-new-shift" class="btn-ink btn-sm">Abrir jornada</button>`
          }
        </div>
      </div>

      <!-- Hero KPIs -->
      <section class="sales-hero-grid">
        <div class="hero-revenue-card">
          <div class="hero-revenue-banner">
            <small>Total vendido confirmado</small>
            <strong>${formatMoney(m.total)}</strong>
          </div>
          <div class="hero-sub-tags">
            <span class="tag tag--ok">CoDi confirmado: ${formatMoney(m.codiTotal)}</span>
            <span class="tag tag--muted">Efectivo: ${formatMoney(m.cashTotal)}</span>
          </div>
          <p class="form-help" style="margin-top: 6px;">
            Ingresos confirmados: CoDi verificado por el banco vía webhook + efectivo registrado al cobrar.
          </p>
        </div>

        <div class="panel-card" style="display:flex; flex-direction:column; justify-content:space-between;">
          <div>
            <div class="kpi-label">Ventas completadas</div>
            <div class="kpi-value" style="font-size:34px; margin-top:4px;">${m.orders}</div>
          </div>
          <div style="border-top:1px dashed var(--borde-suave); padding-top:10px; margin-top:10px; display:flex; justify-content:space-between; font-size:13px;">
            <span>Pendientes de pago</span>
            <strong style="font-family:var(--font-mono); color:${m.pending > 0 ? "#8c5608" : "var(--nopal)"};">${m.pending}</strong>
          </div>
        </div>
      </section>

      <section class="sales-mini-kpis">
        <article class="kpi-card">
          <div class="kpi-label">Ticket promedio</div>
          <div class="kpi-value">${formatMoney(m.avgTicket)}</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label">Cobros CoDi (0% comisión)</div>
          <div class="kpi-value">${m.codiOps}</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label">Cobros en efectivo</div>
          <div class="kpi-value">${m.cashOps}</div>
        </article>
      </section>

      <!-- Gráficas: Por hora + Lo más vendido -->
      <section class="charts-two-col">
        <article class="panel-card">
          <div style="display:flex; justify-content:space-between; align-items:baseline; margin-bottom:8px;">
            <div>
              <strong style="font-family:var(--font-display); font-size:16px;">Ventas por hora</strong>
              <span class="form-help" style="display:block;">Pesos cobrados en cada hora del día</span>
            </div>
            <button type="button" id="btn-toggle-hour-table" class="link-btn" style="font-size:12px;">
              ${state.showHourlyTable ? "Ver gráfica" : "Ver en tabla"}
            </button>
          </div>

          ${
            state.showHourlyTable
              ? `<div class="data-table-wrap">
                  <table class="data-table">
                    <thead><tr><th>Hora</th><th>Ventas</th><th>Total</th></tr></thead>
                    <tbody>
                      ${
                        m.byHour.length
                          ? m.byHour
                              .map(
                                (r) =>
                                  `<tr><td style="font-family:var(--font-mono);">${String(r.hora).padStart(2, "0")}:00</td><td>${r.ventas}</td><td style="font-family:var(--font-mono); font-weight:700;">${formatMoney(r.total)}</td></tr>`
                              )
                              .join("")
                          : `<tr><td colspan="3" style="color:var(--tinta-suave);">Sin ventas registradas todavía.</td></tr>`
                      }
                    </tbody>
                  </table>
                </div>`
              : `<div class="bar-chart-wrap" aria-label="Gráfica de ventas por hora">
                  ${hours
                    .map((h) => {
                      const pct = peakTotal > 0 ? Math.max(4, Math.round((h.total / peakTotal) * 100)) : 4;
                      const isPeak = peakHour && h.hora === peakHour.hora;
                      return `
                        <div class="bar-col" title="${String(h.hora).padStart(2, "0")}:00 — ${formatMoney(h.total)}">
                          <span class="bar-val">${h.total > 0 ? `$${Math.round(h.total)}` : ""}</span>
                          <div class="bar-rect ${isPeak ? "bar-rect--peak" : ""}" style="height: ${h.total > 0 ? pct : 3}%;"></div>
                          <span class="bar-hour">${h.hora}h</span>
                        </div>
                      `;
                    })
                    .join("")}
                </div>
                <p class="form-help">
                  ${
                    peakHour
                      ? `Hora pico: <strong>${String(peakHour.hora).padStart(2, "0")}:00</strong> (${formatMoney(peakHour.total)})`
                      : "Aún no hay ventas confirmadas en este periodo."
                  }
                </p>`
          }
        </article>

        <article class="panel-card">
          <div style="margin-bottom:12px;">
            <strong style="font-family:var(--font-display); font-size:16px;">Lo más vendido hoy</strong>
            <span class="form-help" style="display:block;">Ingresos y unidades confirmadas por producto</span>
          </div>

          ${
            m.topProducts.length === 0
              ? `<p style="color:var(--tinta-suave); font-size:13.5px; margin:16px 0;">Todavía no hay productos vendidos hoy.</p>`
              : `<div class="top-prod-list">
                  ${m.topProducts
                    .slice(0, 6)
                    .map((tp) => {
                      const pct = Math.max(8, Math.round((Number(tp.ingresos || 0) / maxTopIngresos) * 100));
                      return `
                        <div class="top-prod-row">
                          <div class="top-prod-head">
                            <strong>${escapeHtml(tp.nombre_producto)}</strong>
                            <span style="font-family:var(--font-mono); font-size:12.5px;">${formatQty(tp.unidades)} u. · <strong>${formatMoney(tp.ingresos)}</strong></span>
                          </div>
                          <div class="top-prod-bar-bg">
                            <div class="top-prod-bar-fill" style="width:${pct}%;"></div>
                          </div>
                        </div>
                      `;
                    })
                    .join("")}
                </div>`
          }
        </article>
      </section>

      <!-- Desglose por método + Cortes de caja guardados -->
      <section class="charts-two-col">
        <article class="panel-card">
          <strong style="font-family:var(--font-display); font-size:16px; display:block; margin-bottom:12px;">
            Desglose por método de pago
          </strong>
          <div style="display:flex; flex-direction:column; gap:10px;">
            <div style="display:flex; justify-content:space-between; align-items:center; padding:10px 12px; border:1px solid #b7d8c2; background:var(--nopal-tint); border-radius:6px;">
              <div>
                <strong style="color:var(--nopal);">CoDi (vía Pey · 0% comisión)</strong>
                <span class="form-help" style="display:block;">${m.codiOps} operaciones confirmadas por banco</span>
              </div>
              <strong style="font-family:var(--font-mono); font-size:18px; color:var(--nopal);">${formatMoney(m.codiTotal)}</strong>
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; padding:10px 12px; border:1px solid var(--borde-suave); background:var(--papel-base); border-radius:6px;">
              <div>
                <strong>Efectivo en caja</strong>
                <span class="form-help" style="display:block;">${m.cashOps} operaciones registradas en efectivo</span>
              </div>
              <strong style="font-family:var(--font-mono); font-size:18px;">${formatMoney(m.cashTotal)}</strong>
            </div>
          </div>
        </article>

        <article class="panel-card">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
            <strong style="font-family:var(--font-display); font-size:16px;">Cortes de caja</strong>
            <span class="sku-tag">${closedCortes.length} guardados</span>
          </div>
          ${
            closedCortes.length === 0
              ? `<p style="color:var(--tinta-suave); font-size:13.5px; margin:0;">
                  Aún no hay cortes cerrados. Al terminar tu día pulsa <strong>Cerrar negocio y hacer corte</strong>.
                </p>`
              : `<div class="corte-list">
                  ${closedCortes
                    .slice(0, 8)
                    .map((sh) => {
                      const diff = Number(sh.diferencia || 0);
                      const diffTag =
                        Math.abs(diff) < 0.005
                          ? `<span class="tag tag--ok">Cuadra exacto</span>`
                          : diff > 0
                            ? `<span class="tag tag--warn">+${formatMoney(diff)}</span>`
                            : `<span class="tag tag--danger">${formatMoney(diff)}</span>`;
                      return `
                        <button type="button" class="corte-row-btn" data-open-corte="${sh.corte_id}">
                          <div>
                            <strong>${escapeHtml(formatDateTime(sh.realizado_en || sh.cerrada_en))}</strong>
                            <small>Efectivo ${formatMoney(sh.total_efectivo)} · CoDi ${formatMoney(sh.total_digital)}</small>
                          </div>
                          <div style="text-align:right;">
                            <strong style="font-family:var(--font-mono);">${formatMoney(sh.total_ventas)}</strong>
                            <div style="margin-top:3px;">${diffTag}</div>
                          </div>
                        </button>
                      `;
                    })
                    .join("")}
                </div>`
          }
        </article>
      </section>
    `;

    container.querySelectorAll("[data-range]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.range = btn.dataset.range;
        render();
      });
    });

    container.querySelector("#btn-toggle-hour-table")?.addEventListener("click", () => {
      state.showHourlyTable = !state.showHourlyTable;
      render();
    });

    container.querySelector("#btn-open-schedule")?.addEventListener("click", () => {
      openScheduleModal();
    });

    container.querySelector("#btn-close-shift")?.addEventListener("click", () => {
      openCloseShiftModal(async () => {
        await loadAll();
        render();
      });
    });

    container.querySelector("#btn-open-new-shift")?.addEventListener("click", async () => {
      try {
        await api.openShift({ efectivo_inicial: "300.00", notas: "Jornada iniciada desde Ventas" });
        showToast("Nueva jornada abierta con fondo inicial de $300.00", "ok");
        await loadAll();
        render();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    container.querySelectorAll("[data-open-corte]").forEach((btn) => {
      btn.addEventListener("click", () => openSavedCorteModal(Number(btn.dataset.openCorte)));
    });
  }

  render();
}

/* ==========================================================================
   VISTA 27a: MODAL HORARIO DEL NEGOCIO (Reutilizable desde Vender y Ventas)
   ========================================================================== */
export async function openScheduleModal() {
  const root = document.getElementById("modal-root");
  root.innerHTML = `
    <div class="modal-backdrop" id="modal-sched-bg">
      <div class="modal-box" role="dialog" aria-modal="true">
        <div class="modal-head"><h2>Horario del negocio</h2><button type="button" class="modal-close" data-close>×</button></div>
        <p>Cargando horario…</p>
      </div>
    </div>
  `;
  const close = () => {
    root.innerHTML = "";
  };
  root.querySelector("[data-close]")?.addEventListener("click", close);

  let rows = [];
  try {
    const res = await api.getSchedule();
    rows = res.horarios || [];
  } catch (err) {
    close();
    showToast(err.message, "error");
    return;
  }

  const byDay = new Map(rows.map((r) => [Number(r.dia_semana), r]));
  const orderedDays = [1, 2, 3, 4, 5, 6, 0]; // Lunes a Domingo

  root.innerHTML = `
    <div class="modal-backdrop" id="modal-sched-bg">
      <div class="modal-box modal-box--schedule" role="dialog" aria-modal="true" aria-labelledby="sched-title">
        <div class="modal-head">
          <div>
            <h2 id="sched-title">Horario del negocio</h2>
            <p class="modal-sub">Define tus días de operación y horarios de apertura y cierre.</p>
          </div>
          <button type="button" class="modal-close" data-close aria-label="Cerrar">×</button>
        </div>

        <form id="form-schedule">
          <div class="schedule-toolbar">
            <span class="schedule-toolbar-title">Días y horarios de atención</span>
            <button type="button" id="btn-copy-monday" class="link-btn">Copiar horario de Lunes</button>
          </div>
          <div class="schedule-sheet">
            ${orderedDays
              .map((d) => {
                const rec = byDay.get(d);
                const open = rec ? !rec.cerrado : d !== 0;
                const openTime = (rec?.hora_apertura || "09:00").slice(0, 5);
                const closeTime = (rec?.hora_cierre || "18:00").slice(0, 5);
                return `
                  <div class="schedule-row ${open ? "" : "is-closed"}" data-day="${d}">
                    <div class="schedule-day-head">
                      <strong class="schedule-day-name">${DAY_NAMES[d]}</strong>
                      <label class="schedule-toggle-lbl">
                        <input type="checkbox" class="toggle-input" data-day-open="${d}" ${open ? "checked" : ""} />
                        <span>${open ? "Abierto" : "Cerrado"}</span>
                      </label>
                    </div>
                    <div class="schedule-times">
                      <span class="schedule-time-prep">De</span>
                      <select class="schedule-time-select" aria-label="Apertura ${DAY_NAMES[d]}" data-day-start="${d}" ${open ? "" : "disabled"}>
                        ${buildTimeOptionsHtml(openTime)}
                      </select>
                      <span class="schedule-time-prep">a</span>
                      <select class="schedule-time-select" aria-label="Cierre ${DAY_NAMES[d]}" data-day-end="${d}" ${open ? "" : "disabled"}>
                        ${buildTimeOptionsHtml(closeTime)}
                      </select>
                    </div>
                  </div>
                `;
              })
              .join("")}
          </div>
          <button type="submit" class="btn-primary" style="width:100%;">Guardar horario</button>
        </form>
      </div>
    </div>
  `;

  root.querySelector("[data-close]")?.addEventListener("click", close);
  root.querySelector("#modal-sched-bg")?.addEventListener("click", (e) => {
    if (e.target.id === "modal-sched-bg") close();
  });

  root.querySelector("#btn-copy-monday")?.addEventListener("click", () => {
    const monStart = root.querySelector('[data-day-start="1"]')?.value || "09:00";
    const monEnd = root.querySelector('[data-day-end="1"]')?.value || "18:00";
    let copied = 0;
    orderedDays.forEach((d) => {
      if (d === 1) return;
      if (!root.querySelector(`[data-day-open="${d}"]`)?.checked) return;
      const startSel = root.querySelector(`[data-day-start="${d}"]`);
      const endSel = root.querySelector(`[data-day-end="${d}"]`);
      if (startSel && endSel) {
        startSel.value = monStart;
        endSel.value = monEnd;
        copied += 1;
      }
    });
    showToast(
      copied > 0 ? "Horario de Lunes aplicado a los días abiertos" : "Activa otro día para copiar el horario",
      copied > 0 ? "ok" : ""
    );
  });

  root.querySelectorAll("[data-day-open]").forEach((chk) => {
    chk.addEventListener("change", () => {
      const d = chk.dataset.dayOpen;
      const row = chk.closest(".schedule-row");
      const start = root.querySelector(`[data-day-start="${d}"]`);
      const end = root.querySelector(`[data-day-end="${d}"]`);
      const lbl = chk.parentElement.querySelector("span");
      if (chk.checked) {
        start.disabled = false;
        end.disabled = false;
        lbl.textContent = "Abierto";
        row?.classList.remove("is-closed");
      } else {
        start.disabled = true;
        end.disabled = true;
        lbl.textContent = "Cerrado";
        row?.classList.add("is-closed");
      }
    });
  });

  root.querySelector("#form-schedule")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button[type='submit']");
    btn.disabled = true;
    const horarios = orderedDays.map((d) => {
      const open = root.querySelector(`[data-day-open="${d}"]`).checked;
      return {
        dia_semana: d,
        cerrado: !open,
        hora_apertura: open ? root.querySelector(`[data-day-start="${d}"]`).value : null,
        hora_cierre: open ? root.querySelector(`[data-day-end="${d}"]`).value : null,
      };
    });
    try {
      await api.updateSchedule(horarios);
      close();
      showToast("Horario del negocio guardado", "ok");
    } catch (err) {
      showToast(err.message, "error");
      btn.disabled = false;
    }
  });
}

/* ==========================================================================
   VISTAS 28a y 28b: MODAL CERRAR NEGOCIO Y HACER CORTE DE CAJA
   ========================================================================== */
export async function openCloseShiftModal(onClosed = null) {
  const root = document.getElementById("modal-root");
  root.innerHTML = `
    <div class="modal-backdrop" id="modal-corte-bg">
      <div class="modal-box" role="dialog" aria-modal="true">
        <div class="modal-head"><h2>Calculando corte de caja…</h2><button type="button" class="modal-close" data-close>×</button></div>
      </div>
    </div>
  `;
  const close = () => {
    root.innerHTML = "";
  };
  root.querySelector("[data-close]")?.addEventListener("click", close);

  let preview;
  try {
    preview = await api.previewCloseShift();
  } catch (err) {
    close();
    showToast(err.message, "error");
    return;
  }

  const { jornada, resumen } = preview;
  const esperado = Number(resumen.efectivo_esperado || 0);
  let counted = esperado;
  let notes = "";
  let confirming = false;

  function renderModal() {
    const diff = Math.round((counted - esperado) * 100) / 100;
    const diffStr =
      Math.abs(diff) < 0.005
        ? "$0.00 · Cuadra exacto"
        : diff > 0
          ? `+${formatMoney(diff)} · sobra`
          : `${formatMoney(diff)} · falta`;
    const diffColor = Math.abs(diff) < 0.005 ? "var(--nopal)" : diff > 0 ? "#8c5608" : "var(--terracota)";

    root.innerHTML = `
      <div class="modal-backdrop" id="modal-corte-bg">
        <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="corte-title">
          <div class="modal-head">
            <div>
              <h2 id="corte-title">${confirming ? "Cerrar jornada y guardar corte" : "Cerrar negocio"}</h2>
              <p class="modal-sub">Turno abierto desde ${escapeHtml(formatDateTime(jornada.abierta_en))}</p>
            </div>
            <button type="button" class="modal-close" data-close aria-label="Cerrar">×</button>
          </div>

          ${
            confirming
              ? `<div class="notice-bar notice-bar--warn">
                  <span>
                    Total cobrado <strong>${formatMoney(resumen.total_ventas)}</strong>.
                    Efectivo contado <strong>${formatMoney(counted)}</strong> (diferencia: <strong>${diffStr}</strong>).
                    El corte guardado ya no se puede modificar.
                  </span>
                </div>
                <div style="display:flex; gap:10px;">
                  <button type="button" id="btn-back-corte" class="btn-outline" style="flex:1;">Cancelar</button>
                  <button type="button" id="btn-final-save-corte" class="btn-primary" style="flex:1;">Cerrar y guardar</button>
                </div>`
              : `
                <div class="corte-top-kpis">
                  <div class="corte-kpi-box">
                    <small>CoDi confirmado</small>
                    <strong>${formatMoney(resumen.total_digital)}</strong>
                  </div>
                  <div class="corte-kpi-box">
                    <small>Efectivo</small>
                    <strong>${formatMoney(resumen.total_efectivo)}</strong>
                  </div>
                  <div class="corte-kpi-box corte-kpi-box--ink">
                    <small>Total del turno</small>
                    <strong>${formatMoney(resumen.total_ventas)}</strong>
                  </div>
                </div>

                <div class="paid-meta-box" style="margin-top:0;">
                  <strong style="margin-bottom:4px;">Efectivo en caja</strong>
                  <div class="paid-meta-line"><span>Fondo inicial</span><strong>${formatMoney(resumen.efectivo_inicial)}</strong></div>
                  <div class="paid-meta-line"><span>Ventas en efectivo</span><strong>${formatMoney(resumen.total_efectivo)}</strong></div>
                  <div class="paid-meta-line" style="border-top:1px dashed var(--borde-fuerte); padding-top:6px;">
                    <span style="color:var(--tinta); font-weight:700;">Efectivo esperado</span>
                    <strong>${formatMoney(esperado)}</strong>
                  </div>
                </div>

                <div class="form-group">
                  <label class="form-label" for="corte-counted">Efectivo contado en caja (MXN)</label>
                  <input id="corte-counted" class="input-field" type="number" min="0" step="0.01" value="${counted.toFixed(2)}" required />
                  <p class="form-help" id="corte-diff-preview" style="font-weight:700; color:${diffColor};">Diferencia: ${diffStr}</p>
                </div>

                <div class="form-group">
                  <label class="form-label" for="corte-notes">Notas (opcional)</label>
                  <input id="corte-notes" class="input-field" maxlength="500" value="${escapeHtml(notes)}" placeholder="Ej. Todo en orden" />
                </div>

                <div class="notice-bar notice-bar--ok">
                  <span><strong>CoDi confirmado por el banco:</strong> ${formatMoney(resumen.total_digital)} (${resumen.ventas_pagadas} ventas pagadas · 0% comisión)</span>
                </div>

                <button type="button" id="btn-ask-confirm-corte" class="btn-primary" style="width:100%;">
                  Cerrar negocio y guardar corte
                </button>
              `
          }
        </div>
      </div>
    `;

    root.querySelector("[data-close]")?.addEventListener("click", close);
    root.querySelector("#modal-corte-bg")?.addEventListener("click", (e) => {
      if (e.target.id === "modal-corte-bg") close();
    });

    root.querySelector("#corte-counted")?.addEventListener("input", (e) => {
      counted = Math.max(0, Number(e.target.value || 0));
      const d = Math.round((counted - esperado) * 100) / 100;
      const el = root.querySelector("#corte-diff-preview");
      if (el) {
        el.style.color = Math.abs(d) < 0.005 ? "var(--nopal)" : d > 0 ? "#8c5608" : "var(--terracota)";
        el.textContent = `Diferencia: ${
          Math.abs(d) < 0.005 ? "$0.00 · Cuadra exacto" : d > 0 ? `+${formatMoney(d)} · sobra` : `${formatMoney(d)} · falta`
        }`;
      }
    });

    root.querySelector("#corte-notes")?.addEventListener("input", (e) => {
      notes = e.target.value;
    });

    root.querySelector("#btn-ask-confirm-corte")?.addEventListener("click", () => {
      confirming = true;
      renderModal();
    });

    root.querySelector("#btn-back-corte")?.addEventListener("click", () => {
      confirming = false;
      renderModal();
    });

    root.querySelector("#btn-final-save-corte")?.addEventListener("click", async (e) => {
      e.currentTarget.disabled = true;
      try {
        const res = await api.closeShift({
          efectivo_contado: counted.toFixed(2),
          notas: notes.trim() || null,
        });
        close();
        showToast(`Corte guardado: total ${formatMoney(res.corte.total_ventas)}`, "ok");
        if (onClosed) await onClosed();
      } catch (err) {
        showToast(err.message, "error");
        e.currentTarget.disabled = false;
      }
    });
  }

  renderModal();
}

/* ==========================================================================
   VISTA 29: MODAL DETALLE DE CORTE GUARDADO
   ========================================================================== */
async function openSavedCorteModal(corteId) {
  const root = document.getElementById("modal-root");
  root.innerHTML = `
    <div class="modal-backdrop" id="modal-saved-corte-bg">
      <div class="modal-box" role="dialog" aria-modal="true">
        <div class="modal-head"><h2>Cargando corte…</h2><button type="button" class="modal-close" data-close>×</button></div>
      </div>
    </div>
  `;
  const close = () => {
    root.innerHTML = "";
  };
  root.querySelector("[data-close]")?.addEventListener("click", close);

  try {
    const { corte, detalle } = await api.getCorteDetail(corteId);
    const diff = Number(corte.diferencia || 0);

    root.innerHTML = `
      <div class="modal-backdrop" id="modal-saved-corte-bg">
        <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="saved-corte-title">
          <div class="modal-head">
            <div>
              <h2 id="saved-corte-title">Corte de caja #${corte.id}</h2>
              <p class="modal-sub">Cerrado el ${escapeHtml(formatDateTime(corte.realizado_en))}</p>
            </div>
            <button type="button" class="modal-close" data-close aria-label="Cerrar">×</button>
          </div>

          <div class="corte-top-kpis">
            <div class="corte-kpi-box">
              <small>CoDi confirmado</small>
              <strong>${formatMoney(corte.total_digital)}</strong>
            </div>
            <div class="corte-kpi-box">
              <small>Efectivo</small>
              <strong>${formatMoney(corte.total_efectivo)}</strong>
            </div>
            <div class="corte-kpi-box corte-kpi-box--ink">
              <small>Total ventas</small>
              <strong>${formatMoney(corte.total_ventas)}</strong>
            </div>
          </div>

          <div class="paid-meta-box" style="margin-top:0;">
            <strong style="margin-bottom:4px;">Arqueo de efectivo</strong>
            <div class="paid-meta-line"><span>Fondo inicial</span><strong>${formatMoney(corte.efectivo_inicial)}</strong></div>
            <div class="paid-meta-line"><span>Efectivo esperado</span><strong>${formatMoney(corte.efectivo_esperado)}</strong></div>
            <div class="paid-meta-line"><span>Efectivo contado</span><strong>${formatMoney(corte.efectivo_contado)}</strong></div>
            <div class="paid-meta-line">
              <span>Diferencia</span>
              <strong style="color:${Math.abs(diff) < 0.005 ? "var(--nopal)" : "var(--terracota)"};">${diff >= 0 ? "+" : ""}${formatMoney(diff)}</strong>
            </div>
            ${corte.notas ? `<div class="paid-meta-line"><span>Observaciones</span><strong>${escapeHtml(corte.notas)}</strong></div>` : ""}
          </div>

          <strong style="display:block; font-size:13px; margin-bottom:6px;">Detalle por método de pago</strong>
          <div class="data-table-wrap" style="margin-bottom:14px;">
            <table class="data-table">
              <thead><tr><th>Método</th><th>Pagos</th><th>Total confirmado</th></tr></thead>
              <tbody>
                ${detalle
                  .map(
                    (d) => `
                  <tr>
                    <td><strong>${escapeHtml(d.metodo_nombre)}</strong></td>
                    <td style="font-family:var(--font-mono);">${d.cantidad_pagos}</td>
                    <td style="font-family:var(--font-mono); font-weight:700;">${formatMoney(d.total_confirmado)}</td>
                  </tr>
                `
                  )
                  .join("")}
              </tbody>
            </table>
          </div>

          <button type="button" id="btn-print-corte" class="btn-outline" style="width:100%;">Imprimir corte</button>
        </div>
      </div>
    `;

    root.querySelector("[data-close]")?.addEventListener("click", close);
    root.querySelector("#modal-saved-corte-bg")?.addEventListener("click", (e) => {
      if (e.target.id === "modal-saved-corte-bg") close();
    });
    root.querySelector("#btn-print-corte")?.addEventListener("click", () => window.print());
  } catch (err) {
    close();
    showToast(err.message, "error");
  }
}
