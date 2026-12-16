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
            CoDi es la plataforma de cobro digital de Banco de México al 0% de comisión. Pey actúa como proveedor tecnológico autorizado para emitir tus códigos QR dinámicos y notificar la confirmación bancaria a Ambulante.
          </p>
          <p style="margin: 0;">
            <strong style="color: var(--tinta);">2. Liquidación directa a tu CLABE:</strong>
            Los pagos confirmados se liquidan a la cuenta CLABE de 18 dígitos que registres. Ambulante nunca almacena tu CLABE completa en texto claro: únicamente conserva los últimos 4 dígitos visibles como referencia.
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

    const hasFiscal = Boolean(fiscal && fiscal.nombre_legal && fiscal.rfc);
    const hasBank = Boolean(primaryBank);
    const isLinked = Boolean(peyIntegration && peyIntegration.estado === "activo");
    const defaultTitular =
      primaryBank?.titular ||
      `${ctx.state?.user?.nombre || ""} ${ctx.state?.user?.apellido_paterno || ""} ${ctx.state?.user?.apellido_materno || ""}`.trim();

    const stepLabels = [
      { n: 1, label: "Requisitos", done: hasFiscal && hasBank },
      { n: 2, label: "Términos", done: wizard.acceptedTerms },
      { n: 3, label: "Autoriza en Pey", done: Boolean(peyIntegration) },
      { n: 4, label: "Resultado", done: isLinked },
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

              <li class="ob-req-item ${hasBank ? "is-done" : ""}">
                <span>${hasBank ? "✓" : "2."}</span>
                <div style="flex: 1;">
                  <div>Cuenta bancaria con CLABE de 18 dígitos</div>
                  <div style="font-size: 12.5px; font-weight: 500; color: var(--tinta-sec); margin-top: 2px;">
                    ${
                      hasBank
                        ? `${escapeHtml(primaryBank.banco)} · ${escapeHtml(primaryBank.cuenta_enmascarada)}`
                        : "La registrarás en el paso 3 para recibir tus depósitos CoDi."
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
            <h2 style="margin: 0 0 6px; font-family: var(--font-display); font-size: 21px;">3. Autoriza en Pey y confirma tu CLABE</h2>
            <p style="margin: 0 0 12px; font-size: 14px; color: var(--tinta-sec);">
              Registra o confirma la cuenta de depósito de 18 dígitos y autoriza a Ambulante para operar con Pey.
            </p>

            <div class="ob-flow-diagram" aria-label="Flujo de autorización con Pey">
              <span class="ob-flow-node">Ambulante</span>
              <span aria-hidden="true">→</span>
              <span class="ob-flow-node ob-flow-node--secure">Pey (sitio seguro)</span>
              <span aria-hidden="true">→</span>
              <span class="ob-flow-node">Regresas aquí</span>
            </div>

            <div class="notice-bar ${setup.pey_platform_ready ? "notice-bar--ok" : "notice-bar--warn"}" style="margin-bottom: 16px;">
              <span>
                Plataforma Pey (${escapeHtml(setup.pey_base_url || "servidor")}):
                <strong>${setup.pey_platform_ready ? "Credenciales y webhook activos" : "Pendiente configurar llaves en Railway"}</strong>
              </span>
            </div>

            <div id="step3-error" class="ob-error" hidden></div>

            <form id="form-pey-step3" novalidate>
              <div class="ob-grid-2">
                <div class="form-group">
                  <label class="form-label" for="pey-banco">Banco *</label>
                  <input id="pey-banco" class="input-field" required value="${escapeHtml(primaryBank?.banco || "")}" placeholder="Ej. BBVA, Banorte, Nu, Mercado Pago" />
                </div>

                <div class="form-group">
                  <label class="form-label" for="pey-titular">Titular de la cuenta *</label>
                  <input id="pey-titular" class="input-field" required value="${escapeHtml(defaultTitular)}" placeholder="Nombre completo del titular" />
                </div>

                <div class="form-group ob-span-2">
                  <label class="form-label" for="pey-clabe">
                    CLABE interbancaria (18 dígitos) ${hasBank ? "(opcional si conservas la actual)" : "*"}
                  </label>
                  <input
                    id="pey-clabe"
                    class="input-field"
                    style="font-family: var(--font-mono);"
                    inputmode="numeric"
                    maxlength="18"
                    placeholder="${hasBank ? `Actual: ${escapeHtml(primaryBank.cuenta_enmascarada)} — escribe 18 dígitos para cambiar` : "012180001234567890"}"
                  />
                  <p class="form-help">Se enmascara automáticamente antes de guardarse en la base de datos.</p>
                </div>

                <div class="form-group ob-span-2">
                  <label class="form-label" for="pey-merchant">Identificador de comercio en Pey (opcional)</label>
                  <input
                    id="pey-merchant"
                    class="input-field"
                    style="font-family: var(--font-mono);"
                    value="${escapeHtml(peyIntegration?.identificador_comercio || "")}"
                    placeholder="Ej. pey_com_ambulante01"
                  />
                </div>
              </div>

              <div class="ob-btn-row">
                <button type="button" id="btn-step3-prev" class="btn-outline" style="min-height: 48px;">
                  ← Atrás
                </button>
                <button type="submit" id="btn-step3-submit" class="btn-primary" style="min-height: 48px;">
                  Abrir Pey y autorizar →
                </button>
              </div>
            </form>
          `
                  : `
            <h2 style="margin: 0 0 6px; font-family: var(--font-display); font-size: 21px;">4. Resultado de la vinculación</h2>
            <p style="margin: 0 0 14px; font-size: 14px; color: var(--tinta-sec);">
              Resumen en tiempo real de tu integración con Pey y CoDi en el servidor de producción.
            </p>

            <div class="ob-callout ${isLinked ? "ob-callout--ok" : "ob-callout--warn"}">
              <p class="ob-callout-title">
                ${isLinked ? "✓ Cuenta Pey vinculada y activa" : "Vinculación registrada · En revisión"}
              </p>
              <p style="margin: 0;">
                ${
                  isLinked
                    ? "Tu puesto ya puede generar códigos QR CoDi al 0% de comisión con confirmación automática por webhook."
                    : "Tu autorización quedó guardada en PostgreSQL. En cuanto las credenciales de plataforma estén listas, CoDi pasará a estado activo."
                }
              </p>
            </div>

            <div class="ob-kv-table">
              <div class="ob-kv-row">
                <span class="ob-kv-key">Estado de integración</span>
                <span class="ob-kv-val">
                  <span class="tag ${isLinked ? "tag--ok" : "tag--warn"}">
                    ${escapeHtml(peyIntegration?.estado || "Pendiente")}
                  </span>
                </span>
              </div>
              <div class="ob-kv-row">
                <span class="ob-kv-key">Identificador de comercio en Pey</span>
                <span class="ob-kv-val" style="font-family: var(--font-mono);">
                  ${escapeHtml(peyIntegration?.identificador_comercio || "Asignado por plataforma")}
                </span>
              </div>
              <div class="ob-kv-row">
                <span class="ob-kv-key">Cuenta de depósito</span>
                <span class="ob-kv-val" style="font-family: var(--font-mono);">
                  ${
                    primaryBank
                      ? `${escapeHtml(primaryBank.banco)} · ${escapeHtml(primaryBank.cuenta_enmascarada)}`
                      : "Sin registrar"
                  }
                </span>
              </div>
              <div class="ob-kv-row">
                <span class="ob-kv-key">Verificación Standard Webhooks</span>
                <span class="ob-kv-val">
                  ${peyIntegration?.webhook_configurado || setup.pey_webhook_configured ? "Configurado" : "Pendiente"}
                </span>
              </div>
              <div class="ob-kv-row">
                <span class="ob-kv-key">Última actualización</span>
                <span class="ob-kv-val" style="font-family: var(--font-mono);">
                  ${escapeHtml(formatDateTime(peyIntegration?.actualizado_en || peyIntegration?.fecha_autorizacion))}
                </span>
              </div>
              <div class="ob-kv-row">
                <span class="ob-kv-key">Llaves API de Pey</span>
                <span class="ob-kv-val">Viven en el servidor (Railway)</span>
              </div>
            </div>

            <div class="ob-btn-row">
              <button type="button" id="btn-step4-refresh" class="btn-outline" style="min-height: 48px;">
                Consultar estado
              </button>
              <a href="#cobros-pagos" class="btn-primary" style="min-height: 48px; align-items: center; display: inline-flex;">
                Volver a Cobros y pagos
              </a>
            </div>
          `
          }
        </div>
      </div>
    `;

    bindStepEvents(hasBank);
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

    container.querySelector("#form-pey-step3")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = container.querySelector("#step3-error");
      errBox.hidden = true;

      const banco = container.querySelector("#pey-banco").value.trim();
      const titular = container.querySelector("#pey-titular").value.trim();
      const clabe = container.querySelector("#pey-clabe").value.trim();
      const identificador_comercio = container.querySelector("#pey-merchant").value.trim();

      if (!hasBank || clabe) {
        if (banco.length < 2 || titular.length < 2) {
          errBox.textContent = "Ingresa el banco y el titular de la cuenta bancaria.";
          errBox.hidden = false;
          return;
        }
        if (!/^\d{18}$/.test(clabe)) {
          errBox.textContent = "La CLABE debe contener exactamente 18 dígitos numéricos.";
          errBox.hidden = false;
          return;
        }
      }

      const btn = container.querySelector("#btn-step3-submit");
      btn.disabled = true;
      btn.textContent = "Autorizando con Pey…";
      try {
        if (clabe) {
          await api.saveBankAccount({ banco, titular, clabe });
        }
        await api.authorizePey({
          version_terminos: "v1.0-hackaton-2026",
          aceptado: true,
          identificador_comercio: identificador_comercio || null,
          evidencia: "Autorizado en el asistente de vinculación Pey (07a-07d)",
        });
        showToast("Autorización con Pey registrada", "ok");
        wizard.step = 4;
        await loadLiveData();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.hidden = false;
        showToast(err.message, "error");
        btn.disabled = false;
        btn.textContent = "Abrir Pey y autorizar →";
      }
    });

    container.querySelector("#btn-step4-refresh")?.addEventListener("click", async () => {
      showToast("Consultando estado actualizado en el servidor…");
      await loadLiveData();
    });
  }

  await loadLiveData();
}
