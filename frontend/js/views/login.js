/**
 * Vista 03 · Inicio de sesión (#login)
 * Conectada a POST /api/auth/login en Railway.
 */

import { api, escapeHtml } from "../api.js";
import { authTop, authHeading, setupPasswordToggles, setupValidation } from "../components/authForm.js";
import { showToast } from "../components/toast.js";

const REMEMBER_EMAIL_KEY = "ambulante_remembered_email";

export function renderLoginView(container, ctx) {
  const rememberedEmail = localStorage.getItem(REMEMBER_EMAIL_KEY) || "";

  container.innerHTML = `
    <div class="ob-register ob-login">
      ${authTop}
      <section class="ob-auth-card" aria-labelledby="login-heading">
          ${authHeading("login-heading", "Inicia sesión")}
          <p class="ob-auth-sub">Accede a tu negocio para gestionar tu inventario y cobrar con CoDi.</p>
          <div id="login-error" class="ob-error" role="alert" hidden></div>

          <form id="form-login" novalidate>
            <div class="form-group">
              <label class="form-label" for="login-correo">Correo electrónico <span class="ob-required" aria-hidden="true">*</span></label>
              <input
                id="login-correo"
                class="input-field"
                type="email"
                required
                autocomplete="email"
                placeholder="tu@correo.com"
                value="${escapeHtml(rememberedEmail)}"
              />
            </div>

            <div class="form-group">
              <label class="form-label" for="login-password">Contraseña <span class="ob-required" aria-hidden="true">*</span></label>
              <div class="ob-pw-wrap">
                <input
                  id="login-password"
                  class="input-field"
                  type="password"
                  required
                  autocomplete="current-password"
                  placeholder="Tu contraseña"
                />
                <button type="button" class="ob-pw-toggle" data-toggle-pw="login-password"
                        aria-controls="login-password" aria-label="Mostrar contraseña">
                  <img src="./assets/oculto.png" width="21" height="21" alt="" />
                </button>
              </div>
            </div>

            <div class="ob-row-between">
              <label class="ob-check-row">
                <input type="checkbox" id="login-remember" ${rememberedEmail ? "checked" : ""} />
                <span>Recordar mi correo</span>
              </label>

              <a href="#recuperar" class="ob-link-blue">
                ¿Olvidaste tu contraseña?
              </a>
            </div>

            <button type="submit" id="btn-login-submit" class="btn-primary ob-register-submit">
              Entrar
            </button>
          </form>

          <div class="ob-link-stack">
            <a href="#registro" class="ob-link-accent">¿No tienes cuenta? Crear cuenta</a>
          </div>
      </section>
    </div>
  `;

  const errBox = container.querySelector("#login-error");
  const showError = (msg) => {
    errBox.textContent = msg;
    errBox.hidden = !msg;
  };

  setupPasswordToggles(container);
  const form = container.querySelector("#form-login");
  const fields = [...form.querySelectorAll("input[required]")];
  const validate = setupValidation(form, fields);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    showError("");
    const invalid = fields.filter(field => !validate(field));
    if (invalid.length) {
      invalid[0].focus();
      return;
    }
    const correo = container.querySelector("#login-correo").value.trim().toLowerCase();
    const password = container.querySelector("#login-password").value;
    const remember = container.querySelector("#login-remember").checked;

    const btn = container.querySelector("#btn-login-submit");
    btn.disabled = true;
    btn.textContent = "Entrando…";
    try {
      const res = await api.login(correo, password);
      if (remember) {
        localStorage.setItem(REMEMBER_EMAIL_KEY, correo);
      } else {
        localStorage.removeItem(REMEMBER_EMAIL_KEY);
      }
      await ctx.onAuthSuccess(res, `Bienvenido, ${res.user.nombre}`);
    } catch (err) {
      showError(err.message);
      showToast(err.message, "error");
      btn.disabled = false;
      btn.textContent = "Entrar";
    }
  });
}
