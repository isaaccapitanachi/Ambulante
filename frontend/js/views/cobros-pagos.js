/**
 * Vistas 08, 09 y 09b: Configuración de CoDi y cobros + Estado de activación de pagos.
 * Conectado en vivo a GET /health, GET /api/business/payment-setup,
 * GET/PUT /api/business/fiscal, PUT /api/business/payment-setup/bank-account
 * y POST /api/business/payment-setup/authorize.
 */

import { api, escapeHtml } from "../api.js";
import { showToast } from "../components/toast.js";

function statusTag(state) {
  if (state === "activo" || state === "activa") {
    return `<span class="tag tag--ok">Activo</span>`;
  }
  if (state === "validando" || state === "en_revision") {
    return `<span class="tag tag--warn">En revisión</span>`;
  }
  return `<span class="tag tag--warn">Pendiente</span>`;
}

function cardTone(state) {
  if (state === "activo" || state === "activa") return "method-card--ok";
  if (state === "validando" || state === "en_revision") return "method-card--info";
  return "method-card--warn";
}

export async function renderCobrosPagosView(container, ctx) {
  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Cobros y pagos</h1>
        <p class="view-subtitle">Qué medios de cobro tienes listos y qué falta para activarlos.</p>
      </div>
      <button type="button" id="btn-test-conn" class="btn-outline">Probar conexión</button>
    </div>
    <div class="empty-box">Cargando configuración de cobros desde el servidor…</div>
  `;

  let setup = null;
  let fiscal = null;
  let health = null;

  async function loadData() {
    const [h, s, f] = await Promise.all([
      api.health().catch(() => null),
      api.getPaymentSetup(),
      api.getFiscal().catch(() => ({ fiscal: null })),
    ]);
    health = h;
    setup = s;
    fiscal = f?.fiscal || null;
  }

  try {
    await loadData();
  } catch (err) {
    container.innerHTML = `
      <div class="view-header">
        <div>
          <h1 class="view-title">Cobros y pagos</h1>
          <p class="view-subtitle">Qué medios de cobro tienes listos y qué falta para activarlos.</p>
        </div>
      </div>
      <div class="notice-bar notice-bar--danger">
        <span>No se pudo cargar la configuración de pagos: ${escapeHtml(err.message)}</span>
        <button type="button" id="btn-retry-payments" class="btn-outline btn-xs">Reintentar</button>
      </div>
    `;
    container.querySelector("#btn-retry-payments")?.addEventListener("click", () =>
      renderCobrosPagosView(container, ctx)
    );
    return;
  }

  const peyIntegration = (setup.integraciones || []).find((i) => i.proveedor_codigo === "PEY") || null;
  const primaryBank = (setup.cuentas_bancarias || []).find((b) => b.es_principal) || setup.cuentas_bancarias?.[0] || null;

  const hasFiscal = Boolean(fiscal && fiscal.rfc);
  const hasBankRegisteredInPey = Boolean(primaryBank && primaryBank.proveedor_cuenta_id);
  const hasBankAccount = Boolean(hasBankRegisteredInPey && primaryBank.estado === "activa");
  const hasPeyLinked = Boolean(peyIntegration && peyIntegration.estado === "activo" && hasBankAccount);
  const serverHasPeyKey = Boolean(setup.pey_platform_ready);

  const allCodiReady = Boolean(setup.codi_enabled);
  const peyState = allCodiReady
    ? "activo"
    : primaryBank && ["pendiente", "validando"].includes(primaryBank.estado) && hasBankRegisteredInPey
      ? "validando"
      : peyIntegration
        ? peyIntegration.estado
        : "pendiente";
  const codiState = allCodiReady ? "activo" : peyState === "validando" ? "validando" : "pendiente";

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Cobros y pagos</h1>
        <p class="view-subtitle">Qué medios de cobro tienes listos y qué falta para activarlos.</p>
      </div>
      <button type="button" id="btn-test-conn" class="btn-outline">Probar conexión</button>
    </div>

    ${
      health && health.status === "ok"
        ? `<div class="notice-bar notice-bar--ok">
            <span><strong>Servidor activo (${escapeHtml(health.database_backend)}):</strong> API de producción de pey (${escapeHtml(health.pey_base_url)}) lista con verificación Standard Webhooks.</span>
            <span class="tag tag--ok">0% comisión CoDi</span>
          </div>`
        : `<div class="notice-bar notice-bar--warn">
            <span>Verifica la conexión con el servidor para generar códigos QR CoDi reales.</span>
          </div>`
    }

    <!-- Vista 09 / 09b: Panel Estado de activación de pagos -->
    <h2 class="section-heading">Estado de activación</h2>
    <section class="activation-grid" aria-label="Estado de activación de medios de pago">
      <!-- Tarjeta 1: Efectivo -->
      <article class="method-card method-card--ok">
        <div class="method-card-head">
          <div class="method-title-wrap">
            <span class="method-icon" aria-hidden="true">$</span>
            <h3>Efectivo</h3>
          </div>
          ${statusTag("activo")}
        </div>
        <p class="method-desc">
          Siempre disponible. Se registra al cobrar y entra al corte de caja como efectivo esperado.
        </p>
      </article>

      <!-- Tarjeta 2: CoDi -->
      <article class="method-card ${cardTone(codiState)}">
        <div class="method-card-head">
          <div class="method-title-wrap">
            <span class="method-icon" aria-hidden="true">QR</span>
            <h3>CoDi</h3>
          </div>
          ${statusTag(codiState)}
        </div>
        <p class="method-desc">
          ${
            allCodiReady
              ? "Listo para generar códigos QR CoDi sin comisiones y confirmar pagos al instante."
              : "Completa los requisitos para cobrar con QR real de Banxico vía Pey."
          }
        </p>
        <ul class="req-mini-list">
          <li class="req-mini-item ${hasFiscal ? "is-done" : ""}">
            <span>${hasFiscal ? "✓" : "○"}</span>
            <span>Datos fiscales capturados</span>
          </li>
          <li class="req-mini-item ${hasPeyLinked ? "is-done" : ""}">
            <span>${hasPeyLinked ? "✓" : "○"}</span>
            <span>Cuenta Pey vinculada</span>
          </li>
          <li class="req-mini-item ${hasBankAccount ? "is-done" : ""}">
            <span>${hasBankAccount ? "✓" : "○"}</span>
            <span>Cuenta de depósito registrada con el proveedor</span>
          </li>
          <li class="req-mini-item ${serverHasPeyKey ? "is-done" : ""}">
            <span>${serverHasPeyKey ? "✓" : "○"}</span>
            <span>Servidor con llave de Pey y webhook verificado</span>
          </li>
        </ul>
        <div class="method-card-actions">
          ${
            allCodiReady
              ? `<button type="button" id="btn-go-vender" class="btn-outline">Ir a cobrar con CoDi</button>`
              : `<button type="button" id="btn-continue-pending" class="btn-primary">Continuar con lo pendiente</button>`
          }
        </div>
      </article>

      <!-- Tarjeta 3: Pey (Proveedor fintech) -->
      <article class="method-card ${cardTone(peyState)}">
        <div class="method-card-head">
          <div class="method-title-wrap">
            <span class="method-icon" aria-hidden="true">P</span>
            <h3>Pey</h3>
          </div>
          ${statusTag(peyState)}
        </div>
        <p class="method-desc">
          ${
            peyState === "activo"
              ? "Integración activa. Pey emite tus QR CoDi y envía notificaciones firmadas al instante."
              : peyState === "validando"
                ? "Pey recibió tu solicitud y la está validando. Puedes consultar el estado aquí."
                : "Aún no vinculas tu cuenta de comercio con el proveedor Pey."
          }
        </p>
        ${
          peyIntegration?.identificador_comercio
            ? `<p class="form-help">ID comercio: <span class="sku-tag">${escapeHtml(peyIntegration.identificador_comercio)}</span></p>`
            : ""
        }
        <div class="method-card-actions">
          <button type="button" id="btn-pey-action" class="${peyState === "activo" ? "btn-outline" : "btn-primary"}">
            ${peyState === "activo" ? "Consultar estado" : peyState === "validando" ? "Consultar estado" : "Vincular Pey"}
          </button>
        </div>
      </article>
    </section>

    <!-- Vista 08: Configuración de CoDi + Acordeón de Ayuda -->
    <section class="payments-two-col">
      <div>
        <h2 class="section-heading" style="margin-top: 0;">Configuración de CoDi</h2>
        <div class="panel-card">
          <div class="form-group">
            <label class="form-label" for="codi-provider-select">Proveedor / modalidad</label>
            <select id="codi-provider-select" class="select-field">
              <option value="PEY" selected>CoDi a través de Pey (QR de cobro · 0% comisión)</option>
            </select>
          </div>

          <strong style="display: block; font-size: 13.5px; margin-top: 14px;">Requisitos</strong>
          <div class="req-step-list">
            <!-- Paso 1: Datos fiscales -->
            <div class="req-step ${hasFiscal ? "is-done" : ""}">
              <div class="req-step-left">
                <span class="req-num">${hasFiscal ? "✓" : "1"}</span>
                <div>
                  <strong>Datos fiscales capturados</strong>
                  <span>
                    ${
                      hasFiscal
                        ? `RFC ${escapeHtml(fiscal.rfc)} · ${escapeHtml(fiscal.nombre_legal)}`
                        : "RFC, nombre legal y código postal del propietario"
                    }
                  </span>
                </div>
              </div>
              <button type="button" id="btn-edit-fiscal" class="btn-outline btn-xs">
                ${hasFiscal ? "Editar" : "Capturar"}
              </button>
            </div>

            <!-- Paso 2: Cuenta Pey vinculada -->
            <div class="req-step ${hasPeyLinked ? "is-done" : ""}">
              <div class="req-step-left">
                <span class="req-num">${hasPeyLinked ? "✓" : "2"}</span>
                <div>
                  <strong>Cuenta Pey vinculada</strong>
                  <span>
                    ${
                      hasPeyLinked
                        ? `Estado: ${escapeHtml(peyState)} · Webhook ${peyIntegration?.webhook_configurado ? "configurado" : "pendiente"}`
                        : "Autoriza a Amboolante para emitir QR CoDi con Pey"
                    }
                  </span>
                </div>
              </div>
              <button type="button" id="btn-link-pey" class="btn-outline btn-xs">
                ${hasPeyLinked ? "Ver estado" : "Vincular"}
              </button>
            </div>

            <!-- Paso 3: Cuenta de depósito -->
            <div class="req-step ${hasBankAccount ? "is-done" : ""}">
              <div class="req-step-left">
                <span class="req-num">${hasBankAccount ? "✓" : "3"}</span>
                <div>
                  <strong>Cuenta de depósito registrada con el proveedor</strong>
                  <span>
                    ${
                      hasBankAccount
                        ? `${escapeHtml(primaryBank.banco || "Banco")} · CLABE ${escapeHtml(primaryBank.cuenta_enmascarada)} (${escapeHtml(primaryBank.titular)})`
                        : "Registra la CLABE de 18 dígitos donde recibes tus cobros CoDi"
                    }
                  </span>
                </div>
              </div>
              <button type="button" id="btn-edit-bank" class="btn-outline btn-xs">
                ${hasBankAccount ? "Actualizar" : "Registrar"}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div>
        <h2 class="section-heading" style="margin-top: 0;">Ayuda</h2>
        <div class="faq-list">
          <details class="faq-item" open>
            <summary>¿CoDi se activa con los mismos datos de Pey?</summary>
            <div class="faq-body">
              Sí. <strong>CoDi</strong> es el riel de cobro de Banco de México (sin comisiones) y <strong>Pey</strong> es el proveedor tecnológico que genera tus códigos QR y notifica cuando tu cliente paga. Al vincular Pey y tu cuenta de depósito, CoDi queda activo automáticamente.
            </div>
          </details>
          <details class="faq-item">
            <summary>¿Cuándo se marca una venta como pagada?</summary>
            <div class="faq-body">
              En cobros digitales CoDi, Amboolante <strong>nunca</strong> marca una venta como pagada de forma manual ni simulada: solo pasa a «Pagada» cuando llega el webhook oficial de Pey con firma criptográfica válida (Standard Webhooks) y en ese mismo instante descuenta tu inventario.
            </div>
          </details>
          <details class="faq-item">
            <summary>¿Dónde quedan mis llaves de Pey?</summary>
            <div class="faq-body">
              Las llaves API y el secreto de webhooks de Pey viven únicamente en las variables cifradas del servidor (Railway). Nunca se guardan en el navegador ni en la base de datos.
            </div>
          </details>
        </div>
      </div>
    </section>
  `;

  // Eventos de la vista
  container.querySelector("#btn-test-conn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = "Probando…";
    try {
      const h = await api.health();
      ctx.refreshConnection?.();
      showToast(
        `Conexión OK · BD: ${h.database_backend} · Pey: ${h.pey_api_key_configured ? "activo" : "pendiente"}`,
        "ok"
      );
      await renderCobrosPagosView(container, ctx);
    } catch (err) {
      showToast(`Error de conexión: ${err.message}`, "error");
      btn.disabled = false;
      btn.textContent = "Probar conexión";
    }
  });

  container.querySelector("#btn-go-vender")?.addEventListener("click", () => {
    window.location.hash = "#vender";
  });

  const openNextPending = () => {
    if (!hasFiscal) {
      openFiscalModal(fiscal, () => renderCobrosPagosView(container, ctx));
    } else if (!hasBankAccount) {
      openBankModal(primaryBank, () => renderCobrosPagosView(container, ctx));
    } else {
      openAuthorizePeyModal(peyIntegration, setup, () => renderCobrosPagosView(container, ctx));
    }
  };

  container.querySelector("#btn-continue-pending")?.addEventListener("click", openNextPending);
  container.querySelector("#btn-edit-fiscal")?.addEventListener("click", () =>
    openFiscalModal(fiscal, () => renderCobrosPagosView(container, ctx))
  );
  container.querySelector("#btn-edit-bank")?.addEventListener("click", () =>
    openBankModal(primaryBank, () => renderCobrosPagosView(container, ctx))
  );
  container.querySelector("#btn-link-pey")?.addEventListener("click", () => {
    window.location.hash = hasPeyLinked ? "#vinculacion-pey/4" : "#vinculacion-pey";
  });
  container.querySelector("#btn-pey-action")?.addEventListener("click", () => {
    window.location.hash = peyState === "activo" || peyState === "validando" ? "#vinculacion-pey/4" : "#vinculacion-pey";
  });
}

function openFiscalModal(fiscal, onSaved) {
  const root = document.getElementById("modal-root");
  root.innerHTML = `
    <div class="modal-backdrop" id="modal-fiscal-bg">
      <div class="modal-box modal-box--sm" role="dialog" aria-modal="true" aria-labelledby="fiscal-modal-title">
        <div class="modal-head">
          <div>
            <h2 id="fiscal-modal-title">Datos fiscales</h2>
            <p class="modal-sub">Requeridos por el proveedor de cobros CoDi.</p>
          </div>
          <button type="button" class="modal-close" data-close aria-label="Cerrar">×</button>
        </div>
        <form id="form-fiscal">
          <div class="form-group">
            <label class="form-label" for="fis-tipo">Tipo de persona</label>
            <select id="fis-tipo" class="select-field" required>
              <option value="fisica" ${(!fiscal || fiscal.tipo_persona === "fisica") ? "selected" : ""}>Persona física</option>
              <option value="moral" ${fiscal?.tipo_persona === "moral" ? "selected" : ""}>Persona moral</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="fis-nombre">Nombre legal o razón social</label>
            <input id="fis-nombre" class="input-field" required value="${escapeHtml(fiscal?.nombre_legal || "")}" placeholder="Ej. María López Hernández" />
          </div>
          <div class="form-grid">
            <div class="form-group">
              <label class="form-label" for="fis-rfc">RFC</label>
              <input id="fis-rfc" class="input-field" maxlength="13" required value="${escapeHtml(fiscal?.rfc || "")}" placeholder="LOHM900101AB1" />
            </div>
            <div class="form-group">
              <label class="form-label" for="fis-cp">Código postal</label>
              <input id="fis-cp" class="input-field" maxlength="10" value="${escapeHtml(fiscal?.codigo_postal || "")}" placeholder="76000" />
            </div>
          </div>
          <div class="form-group" style="margin-top: 12px;">
            <label class="form-label" for="fis-regimen">Régimen fiscal (opcional)</label>
            <input id="fis-regimen" class="input-field" value="${escapeHtml(fiscal?.regimen_fiscal || "")}" placeholder="626 - RESICO" />
          </div>
          <button type="submit" class="btn-primary" style="width: 100%; margin-top: 6px;">Guardar datos fiscales</button>
        </form>
      </div>
    </div>
  `;

  const close = () => {
    root.innerHTML = "";
  };
  root.querySelector("[data-close]")?.addEventListener("click", close);
  root.querySelector("#modal-fiscal-bg")?.addEventListener("click", (e) => {
    if (e.target.id === "modal-fiscal-bg") close();
  });

  root.querySelector("#form-fiscal")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button[type='submit']");
    btn.disabled = true;
    try {
      await api.saveFiscal({
        tipo_persona: root.querySelector("#fis-tipo").value,
        nombre_legal: root.querySelector("#fis-nombre").value.trim(),
        rfc: root.querySelector("#fis-rfc").value.trim().toUpperCase(),
        codigo_postal: root.querySelector("#fis-cp").value.trim() || null,
        regimen_fiscal: root.querySelector("#fis-regimen").value.trim() || null,
      });
      close();
      showToast("Datos fiscales guardados", "ok");
      onSaved();
    } catch (err) {
      showToast(err.message, "error");
      btn.disabled = false;
    }
  });
}

function openBankModal(bank, onSaved) {
  const root = document.getElementById("modal-root");
  root.innerHTML = `
    <div class="modal-backdrop" id="modal-bank-bg">
      <div class="modal-box modal-box--sm" role="dialog" aria-modal="true" aria-labelledby="bank-modal-title">
        <div class="modal-head">
          <div>
            <h2 id="bank-modal-title">Cuenta de depósito CoDi</h2>
            <p class="modal-sub">Solo guardamos los últimos 4 dígitos visibles por seguridad.</p>
          </div>
          <button type="button" class="modal-close" data-close aria-label="Cerrar">×</button>
        </div>
        <form id="form-bank">
          <div class="form-group">
            <label class="form-label" for="bank-name">Banco</label>
            <input id="bank-name" class="input-field" required value="${escapeHtml(bank?.banco || "")}" placeholder="Ej. BBVA, Banorte, Mercado Pago, Nu" />
          </div>
          <div class="form-group">
            <label class="form-label" for="bank-holder">Titular de la cuenta</label>
            <input id="bank-holder" class="input-field" required value="${escapeHtml(bank?.titular || "")}" placeholder="Nombre completo del titular" />
          </div>
          <div class="form-group">
            <label class="form-label" for="bank-clabe">CLABE interbancaria (18 dígitos)</label>
            <input id="bank-clabe" class="input-field" inputmode="numeric" pattern="\\d{18}" maxlength="18" required placeholder="012180001234567890" />
            <p class="form-help">Se enmascara automáticamente antes de guardarse en la base de datos.</p>
          </div>
          <button type="submit" class="btn-primary" style="width: 100%; margin-top: 6px;">Registrar cuenta</button>
        </form>
      </div>
    </div>
  `;

  const close = () => {
    root.innerHTML = "";
  };
  root.querySelector("[data-close]")?.addEventListener("click", close);
  root.querySelector("#modal-bank-bg")?.addEventListener("click", (e) => {
    if (e.target.id === "modal-bank-bg") close();
  });

  root.querySelector("#form-bank")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button[type='submit']");
    btn.disabled = true;
    try {
      const res = await api.saveBankAccount({
        banco: root.querySelector("#bank-name").value.trim(),
        titular: root.querySelector("#bank-holder").value.trim(),
        clabe: root.querySelector("#bank-clabe").value.trim(),
      });
      close();
      const st = res?.pey_bank_account?.codiStatus || "PENDING";
      showToast(
        st === "ACTIVE"
          ? `Cuenta validada y ACTIVA en Pey (${res.pey_bank_account.id})`
          : `Cuenta registrada en Pey (${res?.pey_bank_account?.id || ""}) · Estado Banxico: ${st}`,
        "ok"
      );
      onSaved();
    } catch (err) {
      showToast(err.message, "error");
      btn.disabled = false;
    }
  });
}

function openAuthorizePeyModal(integration, setup, onSaved) {
  const root = document.getElementById("modal-root");
  const isLinked = Boolean(integration && integration.estado === "activo");
  root.innerHTML = `
    <div class="modal-backdrop" id="modal-pey-bg">
      <div class="modal-box modal-box--sm" role="dialog" aria-modal="true" aria-labelledby="pey-modal-title">
        <div class="modal-head">
          <div>
            <h2 id="pey-modal-title">${isLinked ? "Estado de vinculación Pey" : "Vincular cuenta Pey"}</h2>
            <p class="modal-sub">Proveedor de emisión QR CoDi y verificación Standard Webhooks.</p>
          </div>
          <button type="button" class="modal-close" data-close aria-label="Cerrar">×</button>
        </div>

        <div class="notice-bar ${setup.pey_platform_ready ? "notice-bar--ok" : "notice-bar--warn"}">
          <span>Servidor Pey (${escapeHtml(setup.pey_base_url)}): <strong>${setup.pey_platform_ready ? "Credenciales y webhook activos" : "Pendiente configurar llaves"}</strong></span>
        </div>

        <form id="form-pey">
          <div class="form-group">
            <label class="form-label" for="pey-merchant-id">Identificador de comercio en Pey (opcional)</label>
            <input id="pey-merchant-id" class="input-field" value="${escapeHtml(integration?.identificador_comercio || "")}" placeholder="Ej. pey_com_ambulante01" />
          </div>
          <label class="switch-row" style="cursor: pointer;">
            <div>
              <strong>Acepto los términos del servicio de Pey</strong>
              <span>Autorizo emitir códigos QR CoDi y recibir confirmación bancaria por webhook.</span>
            </div>
            <input type="checkbox" id="pey-accept" class="toggle-input" checked required />
          </label>
          <button type="submit" class="btn-primary" style="width: 100%;">
            ${isLinked ? "Actualizar autorización Pey" : "Autorizar y activar Pey"}
          </button>
        </form>
      </div>
    </div>
  `;

  const close = () => {
    root.innerHTML = "";
  };
  root.querySelector("[data-close]")?.addEventListener("click", close);
  root.querySelector("#modal-pey-bg")?.addEventListener("click", (e) => {
    if (e.target.id === "modal-pey-bg") close();
  });

  root.querySelector("#form-pey")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button[type='submit']");
    btn.disabled = true;
    try {
      const res = await api.authorizePey({
        version_terminos: "v1.0-hackaton-2026",
        aceptado: root.querySelector("#pey-accept").checked,
        identificador_comercio: root.querySelector("#pey-merchant-id").value.trim() || null,
      });
      close();
      showToast(
        res?.integracion?.estado === "activo"
          ? "Integración con Pey activa"
          : `Autorización guardada · Estado actual: ${res?.integracion?.estado || "validando"}`,
        "ok"
      );
      onSaved();
    } catch (err) {
      showToast(err.message, "error");
      btn.disabled = false;
    }
  });
}
