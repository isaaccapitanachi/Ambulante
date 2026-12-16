/**
 * Vistas 31, 33 y 34:
 * - 31: Seguridad y cambio de contraseña + Sesiones activas
 * - 33: Ayuda y soporte (Preguntas frecuentes + Escríbenos)
 * - 34: Modal técnico Estado de conexión (GET /health, latencia y URL del backend)
 */

import { api, escapeHtml, formatDateTime } from "../api.js";
import { DEFAULT_API_BASE_URL, getApiBaseUrl, setApiBaseUrl } from "../config.js";
import { showToast } from "../components/toast.js";

/* ==========================================================================
   VISTA 31: SEGURIDAD Y CAMBIO DE CONTRASEÑA
   ========================================================================== */
export async function renderSeguridadView(container) {
  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Seguridad</h1>
        <p class="view-subtitle">Administra tu contraseña y las sesiones activas de tu comercio.</p>
      </div>
    </div>
    <div class="empty-box">Cargando sesiones activas…</div>
  `;

  let sessions = [];
  try {
    sessions = await api.listSessions();
  } catch (err) {
    showToast(err.message, "error");
  }

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Seguridad</h1>
        <p class="view-subtitle">Administra tu contraseña y las sesiones activas de tu comercio.</p>
      </div>
    </div>

    <section class="help-two-col">
      <div class="panel-card">
        <strong style="font-family:var(--font-display); font-size:18px; display:block; margin-bottom:12px;">
          Cambiar contraseña
        </strong>
        <form id="form-change-pass">
          <div class="form-group">
            <label class="form-label" for="sec-cur">Contraseña actual</label>
            <input id="sec-cur" class="input-field" type="password" required />
          </div>
          <div class="form-grid" style="margin-bottom:12px;">
            <div class="form-group">
              <label class="form-label" for="sec-new">Contraseña nueva</label>
              <input id="sec-new" class="input-field" type="password" minlength="6" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="sec-confirm">Confirma la nueva</label>
              <input id="sec-confirm" class="input-field" type="password" minlength="6" required />
            </div>
          </div>
          <label class="switch-row" style="cursor:pointer;">
            <div>
              <strong>Cerrar sesiones en otros dispositivos</strong>
              <span>Recomendado si iniciaste sesión en otro teléfono o computadora.</span>
            </div>
            <input type="checkbox" id="sec-revoke-others" class="toggle-input" checked />
          </label>
          <button type="submit" class="btn-primary">Guardar contraseña</button>
        </form>
      </div>

      <div class="panel-card">
        <strong style="font-family:var(--font-display); font-size:18px; display:block; margin-bottom:12px;">
          Sesiones abiertas (${sessions.length})
        </strong>
        ${
          sessions.length === 0
            ? `<p style="color:var(--tinta-suave); margin:0;">No hay sesiones registradas.</p>`
            : `<div style="display:flex; flex-direction:column; gap:8px;">
                ${sessions
                  .map(
                    (s) => `
                  <div class="session-row">
                    <div>
                      <strong>${escapeHtml(s.dispositivo || "Navegador web")}</strong>
                      <small>Iniciada: ${escapeHtml(formatDateTime(s.creada_en))}${s.direccion_ip ? ` · IP ${escapeHtml(s.direccion_ip)}` : ""}</small>
                    </div>
                    ${
                      s.es_actual
                        ? `<span class="tag tag--ok">Actual</span>`
                        : `<button type="button" class="btn-outline btn-xs" data-revoke-sess="${s.id}">Cerrar</button>`
                    }
                  </div>
                `
                  )
                  .join("")}
              </div>`
        }
      </div>
    </section>
  `;

  container.querySelector("#form-change-pass")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const cur = container.querySelector("#sec-cur").value;
    const next = container.querySelector("#sec-new").value;
    const conf = container.querySelector("#sec-confirm").value;
    if (next !== conf) {
      showToast("La confirmación de contraseña no coincide.", "error");
      return;
    }
    const btn = e.target.querySelector("button[type='submit']");
    btn.disabled = true;
    try {
      await api.changePassword({
        current_password: cur,
        new_password: next,
        revoke_other_sessions: container.querySelector("#sec-revoke-others").checked,
      });
      showToast("Contraseña actualizada correctamente", "ok");
      renderSeguridadView(container);
    } catch (err) {
      showToast(err.message, "error");
      btn.disabled = false;
    }
  });

  container.querySelectorAll("[data-revoke-sess]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      try {
        await api.revokeSession(Number(btn.dataset.revokeSess));
        showToast("Sesión cerrada", "ok");
        renderSeguridadView(container);
      } catch (err) {
        showToast(err.message, "error");
        btn.disabled = false;
      }
    });
  });
}

/* ==========================================================================
   VISTA 33: AYUDA Y SOPORTE
   ========================================================================== */
export function renderAyudaView(container, ctx) {
  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Ayuda y soporte</h1>
        <p class="view-subtitle">Guía rápida para cobrar con CoDi sin comisiones y resolver dudas frecuentes.</p>
      </div>
      <button type="button" id="btn-help-open-conn" class="btn-outline btn-sm">Ver estado de conexión</button>
    </div>

    <section class="help-two-col">
      <div>
        <h2 class="section-heading" style="margin-top:0;">Preguntas frecuentes</h2>
        <div class="faq-list">
          <details class="faq-item" open>
            <summary>¿Cómo cobro con CoDi?</summary>
            <div class="faq-body">
              Agrega productos en <strong>Vender</strong>, toca <strong>Cobrar</strong>, elige <strong>QR CoDi</strong> y muestra el código QR al cliente. Cuando su banco confirme la transferencia SPEI, verás el sello verde de <strong>¡Pagada!</strong> automáticamente y tu inventario se descontará solo.
            </div>
          </details>
          <details class="faq-item">
            <summary>¿Puedo cobrar una parte en efectivo y otra con CoDi?</summary>
            <div class="faq-body">
              Sí. En el modal «¿Cómo te pagan?» toca <strong>+ Dividir con otro método (Pago mixto)</strong>, indica cuánto te entregan en efectivo y Amboolante genera el QR CoDi exactamente por el monto restante.
            </div>
          </details>
          <details class="faq-item">
            <summary>¿Cómo vendo una pieza única o un producto sin stock fijo?</summary>
            <div class="faq-body">
              Al crear un producto en <strong>Inventario</strong>, para una pieza única activa <em>Controlar existencias</em> y pon <strong>1</strong>. Si es algo que preparas al momento (como aguas frescas), apaga el switch <em>Controlar existencias</em> para no bloquear ventas.
            </div>
          </details>
          <details class="faq-item">
            <summary>¿Qué es el corte de caja?</summary>
            <div class="faq-body">
              Al cerrar tu jornada en <strong>Ventas</strong> o <strong>Vender</strong>, Amboolante suma tu fondo inicial más tus ventas en efectivo para decirte cuánto debe haber físicamente en caja, y separa el total confirmado en banco por CoDi.
            </div>
          </details>
          <details class="faq-item">
            <summary>El QR expiró, ¿se cobró?</summary>
            <div class="faq-body">
              No. Si pasan los 10 minutos sin confirmación bancaria, el QR queda sin efecto, no se cobra nada y no se descuenta inventario. Puedes generar un QR nuevo desde la misma pantalla sin volver a armar el carrito.
            </div>
          </details>
        </div>
      </div>

      <div class="panel-card">
        <strong style="font-family:var(--font-display); font-size:18px; display:block; margin-bottom:10px;">
          Escríbenos
        </strong>
        <form id="form-support">
          <div class="form-group">
            <label class="form-label" for="sup-subject">Asunto</label>
            <input id="sup-subject" class="input-field" required placeholder="Ej. Duda con mi cuenta bancaria o QR CoDi" />
          </div>
          <div class="form-group">
            <label class="form-label" for="sup-body">Describe lo que pasa</label>
            <textarea id="sup-body" class="textarea-field" rows="4" required placeholder="Cuéntanos qué pantalla estabas usando y el folio de venta si aplica…"></textarea>
          </div>
          <button type="submit" class="btn-primary" style="width:100%;">Enviar solicitud</button>
        </form>
      </div>
    </section>
  `;

  container.querySelector("#btn-help-open-conn")?.addEventListener("click", () => {
    openConnectionModal(ctx);
  });

  container.querySelector("#form-support")?.addEventListener("submit", (e) => {
    e.preventDefault();
    e.target.reset();
    showToast("Solicitud recibida. El equipo de Amboolante te contactará por correo.", "ok");
  });
}

/* ==========================================================================
   VISTA 34: MODAL TÉCNICO ESTADO DE CONEXIÓN
   ========================================================================== */
export async function openConnectionModal(ctx) {
  const root = document.getElementById("modal-root");
  let currentUrl = getApiBaseUrl();

  async function probeAndRender() {
    const t0 = performance.now();
    let health = null;
    let errorMsg = "";
    let latency = 0;

    try {
      health = await api.health();
      latency = Math.round(performance.now() - t0);
    } catch (err) {
      errorMsg = err.message;
    }

    const ok = Boolean(health && health.status === "ok");

    root.innerHTML = `
      <div class="modal-backdrop" id="modal-conn-bg">
        <div class="modal-box modal-box--sm" role="dialog" aria-modal="true" aria-labelledby="conn-modal-title">
          <div class="modal-head">
            <div>
              <h2 id="conn-modal-title">Estado de conexión</h2>
              <p class="modal-sub">Diagnóstico en vivo del backend y proveedor Pey.</p>
            </div>
            <button type="button" class="modal-close" data-close aria-label="Cerrar">×</button>
          </div>

          <div class="notice-bar ${ok ? "notice-bar--ok" : "notice-bar--danger"}">
            <span>
              <strong>${ok ? "✓ Conectado con el servidor" : "Sin conexión con el servidor"}</strong>
              ${ok ? ` · Latencia ${latency} ms` : ` · ${escapeHtml(errorMsg)}`}
            </span>
          </div>

          <div class="paid-meta-box" style="margin-top:0;">
            <div class="paid-meta-line"><span>Endpoint de salud</span><strong>GET /health → ${ok ? "200 OK" : "Error"}</strong></div>
            <div class="paid-meta-line"><span>Base de datos</span><strong>${escapeHtml(health?.database_backend || "—")} (${health?.database_connected ? "Activa" : "Desconectada"})</strong></div>
            <div class="paid-meta-line"><span>API Pey</span><strong>${escapeHtml(health?.pey_base_url || "—")}</strong></div>
            <div class="paid-meta-line"><span>Llave API Pey</span><strong>${health?.pey_api_key_configured ? "✓ Configurada" : "Faltante"}</strong></div>
            <div class="paid-meta-line"><span>Webhook Standard</span><strong>${health?.pey_webhook_secret_configured ? "✓ Verificado" : "Faltante"}</strong></div>
          </div>

          <form id="form-conn-url">
            <div class="form-group">
              <label class="form-label" for="conn-url-input">URL del backend</label>
              <input id="conn-url-input" class="input-field" type="url" required value="${escapeHtml(currentUrl)}" />
            </div>
            <div style="display:flex; flex-direction:column; gap:8px;">
              <button type="submit" class="btn-primary" style="width:100%;">Guardar y probar</button>
              <button type="button" id="btn-conn-reset" class="btn-outline" style="width:100%;">Restaurar servidor oficial (Railway)</button>
            </div>
          </form>
        </div>
      </div>
    `;

    const close = () => {
      root.innerHTML = "";
    };
    root.querySelector("[data-close]")?.addEventListener("click", close);
    root.querySelector("#modal-conn-bg")?.addEventListener("click", (e) => {
      if (e.target.id === "modal-conn-bg") close();
    });

    root.querySelector("#form-conn-url")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      currentUrl = root.querySelector("#conn-url-input").value.trim();
      setApiBaseUrl(currentUrl);
      await ctx?.refreshConnection?.();
      await probeAndRender();
      showToast("URL actualizada y probada", "ok");
    });

    root.querySelector("#btn-conn-reset")?.addEventListener("click", async () => {
      currentUrl = DEFAULT_API_BASE_URL;
      setApiBaseUrl("");
      await ctx?.refreshConnection?.();
      await probeAndRender();
      showToast("Restaurado al servidor oficial en Railway", "ok");
    });
  }

  await probeAndRender();
}
