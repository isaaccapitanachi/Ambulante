/**
 * Vistas 07a–07d · Asistente de vinculación Pey (4 pasos) (#vinculacion-pey)
 * Conectado a:
 *  - GET /api/business/payment-setup
 *  - GET /api/business/fiscal
 *  - PUT /api/business/payment-setup/bank-account
 *  - POST /api/business/payment-setup/authorize
 */

import { api, escapeHtml, formatDateTime } from "../api.js";
import { showToast } from "../components/toast.js";

function isValidMexicanClabe(clabe) {
  if (!/^\d{18}$/.test(clabe)) return false;
  const weights = [3, 7, 1];
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    sum += (Number(clabe[i]) * weights[i % 3]) % 10;
  }
  const expected = (10 - (sum % 10)) % 10;
  return Number(clabe[17]) === expected;
}

function openPeyTermsModal(onAccept) {
  const root = document.getElementById("modal-root");
  root.innerHTML = `
    <div class="modal-backdrop" id="modal-pey-terms-bg">
      <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="pey-terms-title">
        <div class="modal-head">
          <div>
            <h2 id="pey-terms-title">Términos del servicio de Pey</h2>
            <p class="modal-sub">Versión v1.0-hackaton-2026 · Emisión de QR CoDi y liquidación SPEI.</p>
          </div>
          <button type="button" class="modal-close" data-close aria-label="Cerrar">×</button>
        </div>

        <div style="display: flex; flex-direction: column; gap: 11px; font-size: 14px; line-height: 1.55; color: var(--tinta-sec);">
          <p style="margin: 0;">
            <strong style="color: var(--tinta);">1. Rol de Pey y CoDi:</strong>
            CoDi es la plataforma de cobro digital de Banco de México al 0% de comisión. Pey actúa como proveedor tecnológico autorizado para emitir tus códigos QR dinámicos y notificar la confirmación bancaria a Amboolante.
          </p>
          <p style="margin: 0;">
            <strong style="color: var(--tinta);">2. Liquidación directa a tu CLABE:</strong>
            Los pagos confirmados se liquidan a la cuenta CLABE de 18 dígitos que registres. Amboolante nunca almacena tu CLABE completa en texto claro: únicamente conserva los últimos 4 dígitos visibles como referencia.
          </p>
          <p style="margin: 0;">
            <strong style="color: var(--tinta);">3. Confirmación por webhook oficial:</strong>
            Cada pago digital se marca como pagado únicamente al recibirse el webhook de Pey con firma criptográfica válida (Standard Webhooks).
          </p>
          <p style="margin: 0;">
            <strong style="color: var(--tinta);">4. Resguardo de llaves:</strong>
            Las llaves API y secretos criptográficos de Pey viven exclusivamente en las variables cifradas del servidor (Railway) y nunca se exponen en el navegador.
          </p>
        </div>

        <div class="ob-btn-row" style="justify-content: flex-end;">
          <button type="button" class="btn-outline" data-close>Cerrar</button>
          <button type="button" id="btn-accept-pey-terms" class="btn-primary">Acepto los términos</button>
        </div>
      </div>
    </div>
  `;

  const close = () => {
    root.innerHTML = "";
  };
  root.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", close));
  root.querySelector("#modal-pey-terms-bg")?.addEventListener("click", (e) => {
    if (e.target.id === "modal-pey-terms-bg") close();
  });
  root.querySelector("#btn-accept-pey-terms")?.addEventListener("click", () => {
    onAccept();
    close();
  });
}

export async function renderVinculacionPeyView(container, ctx, stepParam) {
  const wizard = {
    step: [1, 2, 3, 4].includes(Number(stepParam)) ? Number(stepParam) : 1,
    setup: null,
    fiscal: null,
    acceptedTerms: false,
    idReady: true,
  };

  async function loadLiveData() {
    container.innerHTML = `
      <div class="ob-workspace-wrap">
        <a href="#cobros-pagos" class="ob-back-link">← Cobros y pagos</a>
        <div class="panel-card">Cargando estado de vinculación con Pey…</div>
      </div>
    `;
    try {
      const [setup, fiscalRes] = await Promise.all([api.getPaymentSetup(), api.getFiscal()]);
      wizard.setup = setup;
      wizard.fiscal = fiscalRes?.fiscal || null;
      const alreadyAuth = (setup.autorizaciones || []).some((a) => a.aceptado);
      if (alreadyAuth) wizard.acceptedTerms = true;
      renderStep();
    } catch (err) {
      container.innerHTML = `
        <div class="ob-workspace-wrap">
          <a href="#cobros-pagos" class="ob-back-link">← Cobros y pagos</a>
          <div class="ob-error">No se pudo consultar la configuración de Pey: ${escapeHtml(err.message)}</div>
        </div>
      `;
    }
  }

  function renderStep() {
    const setup = wizard.setup || {};
    const fiscal = wizard.fiscal;
    const primaryBank = (setup.cuentas_bancarias || []).find((c) => c.es_principal) || (setup.cuentas_bancarias || [])[0] || null;
    const peyIntegration = (setup.integraciones || []).find((i) => i.proveedor_codigo === "PEY") || (setup.integraciones || [])[0] || null;
    const livePey = setup.pey_live_bank || null;
    const liveStatus = (livePey?.codiStatus || (primaryBank?.estado === "activa" ? "ACTIVE" : primaryBank?.estado === "rechazada" ? "ERROR" : primaryBank?.proveedor_cuenta_id ? "PENDING" : "")).toUpperCase();

    const hasFiscal = Boolean(fiscal && fiscal.nombre_legal && fiscal.rfc);
    const hasVerifiedPeyBank = Boolean(primaryBank && primaryBank.proveedor_cuenta_id);
    const isBankActive = Boolean(hasVerifiedPeyBank && primaryBank.estado === "activa");
    const isBankPending = Boolean(hasVerifiedPeyBank && ["pendiente", "validando"].includes(primaryBank.estado));
    const isBankError = Boolean(hasVerifiedPeyBank && primaryBank.estado === "rechazada");
    const isLinked = Boolean(setup.codi_enabled && isBankActive && peyIntegration && peyIntegration.estado === "activo");
    const defaultTitular =
      primaryBank?.titular ||
      `${ctx.state?.user?.nombre || ""} ${ctx.state?.user?.apellido_paterno || ""} ${ctx.state?.user?.apellido_materno || ""}`.trim();
    const defaultTipoPersona = fiscal?.tipo_persona === "moral" ? "moral" : "fisica";
    const defaultRfc = fiscal?.rfc || "";

    const stepLabels = [
      { n: 1, label: "Requisitos", done: hasFiscal && hasVerifiedPeyBank },
      { n: 2, label: "Términos", done: wizard.acceptedTerms },
      { n: 3, label: "Valida en Pey", done: hasVerifiedPeyBank && Boolean(peyIntegration) },
      { n: 4, label: "Estado real", done: isLinked },
    ];

    container.innerHTML = `
      <div class="ob-workspace-wrap">
        <a href="#cobros-pagos" class="ob-back-link">← Cobros y pagos</a>

        <div class="view-header">
          <div>
            <h1 class="view-title">Vincula tu cuenta Pey</h1>
            <p class="view-subtitle">
              Completa estos 4 pasos para activar tus códigos QR CoDi al 0% de comisión.
            </p>
          </div>
        </div>

        <nav class="ob-stepper" aria-label="Pasos de vinculación Pey">
          ${stepLabels
            .map(
              (s) => `
            <button
              type="button"
              class="ob-step-btn ${wizard.step === s.n ? "is-active" : s.done ? "is-done" : ""}"
              data-goto-step="${s.n}"
            >
              <span class="ob-step-num">${s.done && wizard.step !== s.n ? "✓" : s.n}</span>
              <span>${escapeHtml(s.label)}</span>
            </button>
          `
            )
            .join("")}
        </nav>

        <div class="panel-card" id="pey-step-body">
          ${
            wizard.step === 1
              ? `
            <h2 style="margin: 0 0 6px; font-family: var(--font-display); font-size: 21px;">1. Verifica tus requisitos</h2>
            <p style="margin: 0 0 12px; font-size: 14px; color: var(--tinta-sec);">
              Revisa qué tienes listo antes de autorizar tu conexión con Pey.
            </p>

            <ul class="ob-req-list">
              <li class="ob-req-item ${hasFiscal ? "is-done" : ""}">
                <span>${hasFiscal ? "✓" : "1."}</span>
                <div style="flex: 1;">
                  <div>Datos fiscales completos</div>
                  <div style="font-size: 12.5px; font-weight: 500; color: var(--tinta-sec); margin-top: 2px;">
                    ${
                      hasFiscal
                        ? `${escapeHtml(fiscal.nombre_legal)} · RFC ${escapeHtml(fiscal.rfc)}`
                        : "Falta capturar tu nombre legal y RFC."
                    }
                  </div>
                </div>
                <a href="#mi-comercio/datos-fiscales" class="btn-outline btn-xs">
                  ${hasFiscal ? "Editar" : "Capturar"}
                </a>
              </li>

              <li class="ob-req-item ${hasVerifiedPeyBank ? "is-done" : ""}">
                <span>${hasVerifiedPeyBank ? "✓" : "2."}</span>
                <div style="flex: 1;">
                  <div>Cuenta bancaria con CLABE de 18 dígitos validada en Pey</div>
                  <div style="font-size: 12.5px; font-weight: 500; color: var(--tinta-sec); margin-top: 2px;">
                    ${
                      hasVerifiedPeyBank
                        ? `${escapeHtml(primaryBank.banco)} · ${escapeHtml(primaryBank.cuenta_enmascarada)} · ID Pey ${escapeHtml(primaryBank.proveedor_cuenta_id)} (${escapeHtml(liveStatus || primaryBank.estado)})`
                        : "La registrarás y validarás directamente contra la API de Pey en el paso 3."
                    }
                  </div>
                </div>
              </li>

              <li class="ob-req-item is-done">
                <span>✓</span>
                <div style="flex: 1;">
                  <div>Identificación oficial vigente a la mano (INE o pasaporte)</div>
                  <div style="font-size: 12.5px; font-weight: 500; color: var(--tinta-sec); margin-top: 2px;">
                    Útil en caso de que Pey solicite validación adicional del titular.
                  </div>
                </div>
              </li>
            </ul>

            <div class="ob-callout ob-callout--kraft">
              <p class="ob-callout-title" style="color: var(--tinta);">CoDi + Pey sin letras chiquitas</p>
              <p style="margin: 0; color: var(--tinta-sec);">
                <strong>CoDi</strong> es el riel de cobro de Banco de México (0% comisión) y <strong>Pey</strong> es el proveedor tecnológico que genera tus QR y confirma cada pago en automático.
              </p>
            </div>

            <div class="ob-btn-row">
              <button type="button" id="btn-step1-next" class="btn-primary" style="min-height: 48px;">
                Continuar →
              </button>
            </div>
          `
              : wizard.step === 2
                ? `
            <h2 style="margin: 0 0 6px; font-family: var(--font-display); font-size: 21px;">2. Términos de Pey</h2>
            <p style="margin: 0 0 14px; font-size: 14px; color: var(--tinta-sec);">
              Antes de autorizar la emisión de códigos QR CoDi, revisa y acepta los términos del proveedor.
            </p>

            <div class="ob-callout ob-callout--kraft" style="margin-bottom: 16px;">
              <p class="ob-callout-title" style="color: var(--tinta);">Resumen de autorización</p>
              <ul style="margin: 6px 0 10px 18px; padding: 0; color: var(--tinta-sec);">
                <li>Emisión de códigos QR CoDi al 0% de comisión con vigencia de 10 minutos.</li>
                <li>Confirmación automática de pagos vía Standard Webhooks (nunca manual).</li>
                <li>Resguardo de llaves API únicamente en el servidor de producción.</li>
              </ul>
              <button type="button" id="btn-read-pey-terms" class="ob-link-blue">
                Leer términos completos
              </button>
            </div>

            <div id="step2-error" class="ob-error" hidden></div>

            <label class="ob-check-row" style="margin-bottom: 8px;">
              <input type="checkbox" id="chk-pey-terms" ${wizard.acceptedTerms ? "checked" : ""} />
              <span>Acepto los términos y condiciones del proveedor de cobros Pey (v1.0-hackaton-2026).</span>
            </label>

            <div class="ob-btn-row">
              <button type="button" id="btn-step2-prev" class="btn-outline" style="min-height: 48px;">
                ← Atrás
              </button>
              <button type="button" id="btn-step2-next" class="btn-primary" style="min-height: 48px;">
                Continuar →
              </button>
            </div>
          `
                : wizard.step === 3
                  ? `
            <h2 style="margin: 0 0 6px; font-family: var(--font-display); font-size: 21px;">3. Registra y valida tu CLABE en Pey</h2>
            <p style="margin: 0 0 12px; font-size: 14px; color: var(--tinta-sec);">
              Enviamos tu CLABE de 18 dígitos directamente a <code>POST https://api.pey.mx/bank-account</code>. Pey valida el dígito verificador y confirma que tu banco opere con CoDi en Banxico para asignar tu <code>bankAccountId</code> exclusivo.
            </p>

            <div class="ob-flow-diagram" aria-label="Flujo de validación real con Pey">
              <span class="ob-flow-node">Tu CLABE (18 dígitos)</span>
              <span aria-hidden="true">→</span>
              <span class="ob-flow-node ob-flow-node--secure">Validación Pey / Banxico</span>
              <span aria-hidden="true">→</span>
              <span class="ob-flow-node">QR directo a tu cuenta</span>
            </div>

            <div class="notice-bar ${setup.pey_platform_ready ? "notice-bar--ok" : "notice-bar--warn"}" style="margin-bottom: 12px;">
              <span>
                API Pey (${escapeHtml(setup.pey_base_url || "servidor")}):
                <strong>${setup.pey_platform_ready ? "Conectada · Validación real de CLABE activa" : "Pendiente configurar llaves en Railway"}</strong>
              </span>
            </div>

            <div class="ob-callout ob-callout--kraft" style="margin-bottom: 14px;">
              <p class="ob-callout-title" style="color: var(--tinta);">Tiempos reales de Banxico (CoDi)</p>
              <p style="margin: 4px 0 8px; color: var(--tinta-sec); font-size: 13px;">
                Cuando registras una CLABE bancaria real, Pey la envía a Banxico y el alta en CoDi tarda <strong>hasta 5 días hábiles</strong> (<code>PENDING → ACTIVE</code>). Mientras está pendiente, bloqueamos CoDi para que tus cobros <strong>nunca</strong> caigan en otra cuenta. Si quieres probar cobros reales CoDi hoy mismo en el hackatón, Pey ofrece una cuenta oficial de pruebas de activación inmediata (<code>012180015826225713</code>, titular <em>Ramón Orraca Lascurain</em>; usar solo montos como $0.01 MXN).
              </p>
              <button type="button" id="btn-fill-pey-test-clabe" class="btn-outline btn-xs">
                Usar cuenta oficial de pruebas de Pey (activación inmediata)
              </button>
            </div>

            <div id="step3-error" class="ob-error" hidden></div>

            <form id="form-pey-step3" novalidate>
              <div class="ob-grid-2">
                <div class="form-group">
                  <label class="form-label" for="pey-banco">Banco / Alias <span class="ob-required" aria-hidden="true">*</span></label>
                  <input id="pey-banco" class="input-field" required value="${escapeHtml(primaryBank?.banco || "")}" placeholder="Ej. BBVA, Banorte, Santander, Citibanamex" />
                </div>

                <div class="form-group">
                  <label class="form-label" for="pey-titular">Nombre legal del titular <span class="ob-required" aria-hidden="true">*</span></label>
                  <input id="pey-titular" class="input-field" required value="${escapeHtml(defaultTitular)}" placeholder="Nombre completo tal como aparece en tu banco" />
                </div>

                <div class="form-group">
                  <label class="form-label" for="pey-entity">Tipo de titular <span class="ob-required" aria-hidden="true">*</span></label>
                  <select id="pey-entity" class="select-field">
                    <option value="fisica" ${defaultTipoPersona === "fisica" ? "selected" : ""}>Persona física (PERSON)</option>
                    <option value="moral" ${defaultTipoPersona === "moral" ? "selected" : ""}>Persona moral / Empresa (BUSINESS)</option>
                  </select>
                </div>

                <div class="form-group">
                  <label class="form-label" for="pey-rfc">RFC (opcional, 12 o 13 caracteres)</label>
                  <input id="pey-rfc" class="input-field" style="font-family: var(--font-mono); text-transform: uppercase;" maxlength="13" value="${escapeHtml(defaultRfc)}" placeholder="Ej. XAXX010101000" />
                </div>

                <div class="form-group ob-span-2">
                  <label class="form-label" for="pey-clabe">
                    CLABE interbancaria (18 dígitos) ${hasVerifiedPeyBank ? "(opcional si conservas la actual en Pey)" : "*"}
                  </label>
                  <input
                    id="pey-clabe"
                    class="input-field"
                    style="font-family: var(--font-mono);"
                    inputmode="numeric"
                    maxlength="18"
                    placeholder="${hasVerifiedPeyBank ? `Actual en Pey: ${escapeHtml(primaryBank.cuenta_enmascarada)} — escribe 18 dígitos para cambiar` : "Ingresa tu CLABE real de 18 dígitos"}"
                  />
                  <p class="form-help">Se valida el dígito verificador de Banxico y se registra en Pey para obtener tu <code>bankAccountId</code> real. En nuestra base de datos solo guardamos los últimos 4 dígitos visibles.</p>
                </div>
              </div>

              <div class="ob-btn-row">
                <button type="button" id="btn-step3-prev" class="btn-outline" style="min-height: 48px;">
                  ← Atrás
                </button>
                <button type="submit" id="btn-step3-submit" class="btn-primary" style="min-height: 48px;">
                  Validar CLABE en Pey y autorizar →
                </button>
              </div>
            </form>
          `
                  : `
            <h2 style="margin: 0 0 6px; font-family: var(--font-display); font-size: 21px;">4. Estado real en Pey / Banxico</h2>
            <p style="margin: 0 0 14px; font-size: 14px; color: var(--tinta-sec);">
              Consultado en tiempo real desde <code>GET /bank-account/:id</code> en Pey.
            </p>

            <div class="ob-callout ${isLinked ? "ob-callout--ok" : isBankError ? "ob-callout--danger" : "ob-callout--warn"}">
              <p class="ob-callout-title">
                ${
                  isLinked
                    ? "✓ Cuenta validada y ACTIVA en Banxico/Pey"
                    : isBankError
                      ? "✗ Pey / Banxico rechazó esta cuenta bancaria"
                      : isBankPending
                        ? `Cuenta registrada en Pey · Esperando activación de Banxico (${escapeHtml(liveStatus || "PENDING")})`
                        : "Falta registrar y validar tu CLABE ante Pey"
                }
              </p>
              <p style="margin: 4px 0 0;">
                ${
                  isLinked
                    ? "Cada código QR CoDi que generes envía tu bankAccountId real a Pey para que los pagos lleguen directamente a tu cuenta registrada (0% comisión)."
                    : isBankError
                      ? escapeHtml(livePey?.errorMessage || "Banxico rechazó el alta CoDi para esta CLABE. Registra una cuenta de un banco participante en CoDi.")
                      : isBankPending
                        ? "Tu CLABE ya fue aceptada por Pey y está en trámite con Banxico (tarda hasta 5 días hábiles). Por seguridad, los cobros CoDi permanecen bloqueados hasta que Banxico la marque ACTIVE (nunca desviamos tus cobros a otra cuenta). En cuanto se active, Pey nos notificará automáticamente vía webhook."
                        : "Regresa al paso 3 e ingresa tu CLABE de 18 dígitos para registrarla directamente en Pey."
                }
              </p>
            </div>

            <div class="ob-kv-table">
              <div class="ob-kv-row">
                <span class="ob-kv-key">Estado real en Pey / Banxico</span>
                <span class="ob-kv-val">
                  <span class="tag ${isLinked ? "tag--ok" : isBankError ? "tag--danger" : "tag--warn"}">
                    ${escapeHtml(liveStatus || peyIntegration?.estado || "SIN REGISTRAR")}
                  </span>
                </span>
              </div>
              <div class="ob-kv-row">
                <span class="ob-kv-key">ID real de cuenta en Pey (bankAccountId)</span>
                <span class="ob-kv-val" style="font-family: var(--font-mono);">
                  ${escapeHtml(primaryBank?.proveedor_cuenta_id || "Sin registrar en Pey")}
                </span>
              </div>
              <div class="ob-kv-row">
                <span class="ob-kv-key">Cuenta de depósito</span>
                <span class="ob-kv-val" style="font-family: var(--font-mono);">
                  ${
                    primaryBank
                      ? `${escapeHtml(primaryBank.banco)} · ${escapeHtml(primaryBank.cuenta_enmascarada)} (${escapeHtml(primaryBank.titular)})`
                      : "Sin registrar"
                  }
                </span>
              </div>
              <div class="ob-kv-row">
                <span class="ob-kv-key">Cobros QR CoDi habilitados</span>
                <span class="ob-kv-val">
                  ${isLinked ? "Sí · Directo a tu bankAccountId" : "No · Bloqueado hasta estado ACTIVE"}
                </span>
              </div>
              <div class="ob-kv-row">
                <span class="ob-kv-key">Webhook bank.account.updated</span>
                <span class="ob-kv-val">
                  ${peyIntegration?.webhook_configurado || setup.pey_webhook_configured ? "Configurado (Standard Webhooks)" : "Pendiente"}
                </span>
              </div>
              <div class="ob-kv-row">
                <span class="ob-kv-key">Última actualización</span>
                <span class="ob-kv-val" style="font-family: var(--font-mono);">
                  ${escapeHtml(formatDateTime(peyIntegration?.actualizado_en || primaryBank?.actualizado_en))}
                </span>
              </div>
            </div>

            <div class="ob-btn-row">
              <button type="button" id="btn-step4-refresh" class="btn-outline" style="min-height: 48px;">
                Consultar estado real en Pey
              </button>
              ${
                !isLinked
                  ? `<button type="button" id="btn-step4-change-clabe" class="btn-outline" style="min-height: 48px;">Registrar otra CLABE</button>`
                  : ""
              }
              <a href="#cobros-pagos" class="btn-primary" style="min-height: 48px; align-items: center; display: inline-flex;">
                Volver a Cobros y pagos
              </a>
            </div>
          `
          }
        </div>
      </div>
    `;

    bindStepEvents(hasVerifiedPeyBank);
  }

  function bindStepEvents(hasBank) {
    container.querySelectorAll("[data-goto-step]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = Number(btn.dataset.gotoStep);
        if (target >= 3 && !wizard.acceptedTerms) {
          showToast("Primero acepta los términos de Pey en el paso 2.", "error");
          wizard.step = 2;
        } else {
          wizard.step = target;
        }
        renderStep();
      });
    });

    container.querySelector("#btn-step1-next")?.addEventListener("click", () => {
      wizard.step = 2;
      renderStep();
    });

    container.querySelector("#btn-read-pey-terms")?.addEventListener("click", () => {
      openPeyTermsModal(() => {
        wizard.acceptedTerms = true;
        const chk = container.querySelector("#chk-pey-terms");
        if (chk) chk.checked = true;
      });
    });

    container.querySelector("#chk-pey-terms")?.addEventListener("change", (e) => {
      wizard.acceptedTerms = e.target.checked;
    });

    container.querySelector("#btn-step2-prev")?.addEventListener("click", () => {
      wizard.step = 1;
      renderStep();
    });

    container.querySelector("#btn-step2-next")?.addEventListener("click", () => {
      const errBox = container.querySelector("#step2-error");
      if (!wizard.acceptedTerms) {
        errBox.textContent = "Debes aceptar los términos del proveedor Pey para continuar.";
        errBox.hidden = false;
        return;
      }
      wizard.step = 3;
      renderStep();
    });

    container.querySelector("#btn-step3-prev")?.addEventListener("click", () => {
      wizard.step = 2;
      renderStep();
    });

    container.querySelector("#btn-fill-pey-test-clabe")?.addEventListener("click", () => {
      const bancoEl = container.querySelector("#pey-banco");
      const titularEl = container.querySelector("#pey-titular");
      const clabeEl = container.querySelector("#pey-clabe");
      const entityEl = container.querySelector("#pey-entity");
      if (bancoEl) bancoEl.value = "BBVA (Prueba oficial Pey)";
      if (titularEl) titularEl.value = "Ramón Orraca Lascurain";
      if (clabeEl) clabeEl.value = "012180015826225713";
      if (entityEl) entityEl.value = "fisica";
      showToast("Datos de la cuenta oficial de pruebas de Pey cargados. Usa solo montos pequeños (ej. $0.01).", "ok");
    });

    container.querySelector("#form-pey-step3")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = container.querySelector("#step3-error");
      errBox.hidden = true;

      const banco = container.querySelector("#pey-banco").value.trim();
      const titular = container.querySelector("#pey-titular").value.trim();
      const tipo_persona = container.querySelector("#pey-entity")?.value || "fisica";
      const rfc = (container.querySelector("#pey-rfc")?.value || "").trim().toUpperCase();
      const clabe = container.querySelector("#pey-clabe").value.trim();

      if (!hasBank || clabe) {
        if (banco.length < 2 || titular.length < 2) {
          errBox.textContent = "Ingresa el banco y el nombre legal del titular de la cuenta.";
          errBox.hidden = false;
          return;
        }
        if (!/^\d{18}$/.test(clabe)) {
          errBox.textContent = "La CLABE debe contener exactamente 18 dígitos numéricos.";
          errBox.hidden = false;
          return;
        }
        if (!isValidMexicanClabe(clabe)) {
          errBox.textContent = "La CLABE no es válida: el dígito verificador de Banxico no coincide. Revisa los 18 dígitos.";
          errBox.hidden = false;
          return;
        }
      }
      if (rfc && !/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(rfc)) {
        errBox.textContent = "El RFC debe tener 12 caracteres (persona moral) o 13 (persona física).";
        errBox.hidden = false;
        return;
      }

      const btn = container.querySelector("#btn-step3-submit");
      btn.disabled = true;
      btn.textContent = "Validando CLABE en Pey…";
      try {
        let bankRes = null;
        if (clabe) {
          bankRes = await api.saveBankAccount({
            banco,
            titular,
            clabe,
            tipo_persona,
            rfc: rfc || null,
          });
        }
        await api.authorizePey({
          version_terminos: "v1.0-hackaton-2026",
          aceptado: true,
          identificador_comercio: bankRes?.pey_bank_account?.id || null,
          evidencia: "Autorizado y validado contra POST /bank-account de Pey",
        });
        const realStatus = bankRes?.pey_bank_account?.codiStatus;
        showToast(
          realStatus === "ACTIVE"
            ? "Cuenta validada y ACTIVA en Pey/Banxico"
            : "CLABE registrada en Pey · En espera de activación de Banxico",
          "ok"
        );
        wizard.step = 4;
        await loadLiveData();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.hidden = false;
        showToast(err.message, "error");
        btn.disabled = false;
        btn.textContent = "Validar CLABE en Pey y autorizar →";
      }
    });

    container.querySelector("#btn-step4-refresh")?.addEventListener("click", async () => {
      showToast("Consultando estado real en GET /bank-account/:id de Pey…");
      await loadLiveData();
    });

    container.querySelector("#btn-step4-change-clabe")?.addEventListener("click", () => {
      wizard.step = 3;
      renderStep();
    });
  }

  await loadLiveData();
}
