/**
 * Vistas 04a y 04b · Recuperar contraseña y confirmación / restablecimiento (#recuperar)
 * Conectado a POST /api/auth/forgot-password y POST /api/auth/reset-password en Railway.
 */

import { authTop, authHeading, setupPasswordToggles, setupValidation } from "../components/authForm.js";
import { api, escapeHtml } from "../api.js";
import { showToast } from "../components/toast.js";

export function renderRecuperarView(container) {
  const state = {
    sent: false,
    email: "",
    message: "",
    demoToken: "",
  };

  function render() {
    container.innerHTML = `
      <div class="ob-register ob-login">
        ${authTop}
        <section class="ob-auth-card" aria-labelledby="rec-heading">
            ${
              !state.sent
                ? `
              ${authHeading("rec-heading", "Recupera tu acceso")}
              <p class="ob-auth-sub">
                Escribe el correo con el que registraste tu negocio y generaremos un enlace seguro para cambiar tu contraseña.
              </p>

              <div id="rec-error" class="ob-error" role="alert" hidden></div>

              <form id="form-forgot" novalidate>
                <div class="form-group">
                  <label class="form-label" for="rec-correo">Correo electrónico <span class="ob-required" aria-hidden="true">*</span></label>
                  <input
                    id="rec-correo"
                    class="input-field"
                    type="email"
                    required
                    autocomplete="email"
                    placeholder="tu@correo.com"
                    value="${escapeHtml(state.email)}"
                  />
                </div>

                <button type="submit" id="btn-forgot-submit" class="btn-primary ob-register-submit">
                  Enviar enlace
                </button>
              </form>

              <div class="ob-link-stack">
                <a href="#login" class="ob-link-blue">Volver a iniciar sesión</a>
              </div>
            `
                : `
              ${authHeading("rec-heading", "Revisa tu correo")}
              <p class="ob-auth-sub">
                Procesamos tu solicitud para <strong>${escapeHtml(state.email)}</strong>.
              </p>

              <div class="ob-callout ob-callout--ok" style="margin-bottom: 18px;">
                <p class="ob-callout-title">✓ Solicitud enviada</p>
                <p style="margin: 0 0 6px;">${escapeHtml(state.message)}</p>
                <p style="margin: 0; font-family: var(--font-mono); font-size: 12px; font-weight: 700;">
                  Vence en 30 minutos
                </p>
              </div>

              ${
                state.demoToken
                  ? `
                <div class="ob-callout ob-callout--kraft" style="margin-bottom: 18px;">
                  <p class="ob-callout-title" style="color: var(--tinta);">Restablece tu contraseña aquí (modo demo sin correo)</p>
                  <p style="margin: 0 0 12px; font-size: 13px; color: var(--tinta-sec);">
                    El servidor entregó un código temporal para completar el flujo de inmediato.
                  </p>

                  <div id="reset-error" class="ob-error" role="alert" hidden></div>

                  <form id="form-reset" novalidate>
                    <div class="form-group">
                      <label class="form-label" for="reset-token">Código de recuperación <span class="ob-required" aria-hidden="true">*</span></label>
                      <input id="reset-token" class="input-field" style="font-family: var(--font-mono);" required value="${escapeHtml(state.demoToken)}" />
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="reset-pw">Nueva contraseña (mínimo 6 caracteres) <span class="ob-required" aria-hidden="true">*</span></label>
                      <div class="ob-pw-wrap">
                        <input id="reset-pw" class="input-field" type="password" required minlength="6" autocomplete="new-password" placeholder="Nueva contraseña" />
                        <button type="button" class="ob-pw-toggle" data-toggle-pw="reset-pw" aria-controls="reset-pw" aria-label="Mostrar nueva contraseña"><img src="./assets/oculto.png" width="21" height="21" alt="" /></button>
                      </div>
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="reset-pw2">Confirma tu nueva contraseña <span class="ob-required" aria-hidden="true">*</span></label>
                      <div class="ob-pw-wrap">
                        <input id="reset-pw2" class="input-field" type="password" required minlength="6" autocomplete="new-password" placeholder="Repite la nueva contraseña" />
                        <button type="button" class="ob-pw-toggle" data-toggle-pw="reset-pw2" aria-controls="reset-pw2" aria-label="Mostrar confirmación de contraseña"><img src="./assets/oculto.png" width="21" height="21" alt="" /></button>
                      </div>
                    </div>
                    <button type="submit" id="btn-reset-submit" class="btn-primary ob-register-submit">
                      Guardar nueva contraseña
                    </button>
                  </form>
                </div>
              `
                  : ""
              }

              <div class="ob-btn-row" style="flex-direction: column;">
                <a href="#login" class="btn-outline" style="align-self: center; min-height: 44px;">
                  Volver a iniciar sesión
                </a>
                <button type="button" id="btn-retry-forgot" class="ob-link-blue" style="align-self: center;">
                  Probar con otro correo
                </button>
              </div>
            `
            }
        </section>
      </div>
    `;

    bindEvents();
  }

  function bindEvents() {
    setupPasswordToggles(container);
    const forgot = container.querySelector("#form-forgot");
    const email = container.querySelector("#rec-correo");
    const validate = forgot && setupValidation(forgot, [email]);

    container.querySelector("#form-forgot")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = container.querySelector("#rec-error");
      const correo = container.querySelector("#rec-correo").value.trim().toLowerCase();
      errBox.hidden = true;

      if (!validate(email)) {
        email.focus();
        return;
      }

      const btn = container.querySelector("#btn-forgot-submit");
      btn.disabled = true;
      btn.textContent = "Enviando…";
      try {
        const res = await api.forgotPassword(correo);
        state.sent = true;
        state.email = correo;
        state.message =
          res?.message ||
          "Si el correo está registrado, recibirás un código de recuperación válido por 30 minutos.";
        state.demoToken = res?.demo_recovery_token || "";
        showToast("Solicitud de recuperación enviada", "ok");
        render();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.hidden = false;
        showToast(err.message, "error");
        btn.disabled = false;
        btn.textContent = "Enviar enlace";
      }
    });

    container.querySelector("#btn-retry-forgot")?.addEventListener("click", () => {
      state.sent = false;
      state.demoToken = "";
      render();
    });

    container.querySelector("#form-reset")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = container.querySelector("#reset-error");
      errBox.hidden = true;
      const token = container.querySelector("#reset-token").value.trim();
      const pw = container.querySelector("#reset-pw").value;
      const pw2 = container.querySelector("#reset-pw2").value;

      if (pw.length < 6) {
        errBox.textContent = "La nueva contraseña debe tener al menos 6 caracteres.";
        errBox.hidden = false;
        return;
      }
      if (pw !== pw2) {
        errBox.textContent = "Las contraseñas no coinciden.";
        errBox.hidden = false;
        return;
      }

      const btn = container.querySelector("#btn-reset-submit");
      btn.disabled = true;
      btn.textContent = "Actualizando…";
      try {
        await api.resetPassword(token, pw);
        showToast("Contraseña actualizada. Ya puedes iniciar sesión.", "ok");
        window.location.hash = "#login";
      } catch (err) {
        errBox.textContent = err.message;
        errBox.hidden = false;
        showToast(err.message, "error");
        btn.disabled = false;
        btn.textContent = "Guardar nueva contraseña";
      }
    });
  }

  render();
}
