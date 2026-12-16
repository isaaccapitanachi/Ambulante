/**
 * Vista 03 · Inicio de sesión (#login)
 * Conectada a POST /api/auth/login en Railway + acceso rápido a cuenta demo.
 */

import { api, escapeHtml } from "../api.js";
import { DEMO_CREDENTIALS } from "../config.js";
import { showToast } from "../components/toast.js";

const REMEMBER_EMAIL_KEY = "ambulante_remembered_email";

export function renderLoginView(container, ctx) {
  const rememberedEmail = localStorage.getItem(REMEMBER_EMAIL_KEY) || "";

  container.innerHTML = `
    <div class="ob-auth-shell">
      <aside class="ob-auth-rail">
        <a href="#bienvenida" aria-label="Volver a Bienvenida" style="display: inline-flex; align-items: center; gap: 8px;">
          <img src="./assets/logo-ambulante-primary.svg" alt="Amboolante" style="height: 36px; width: auto;" />
        </a>
        <a href="#bienvenida" class="ob-back-link" style="margin: 0;">← Inicio</a>
      </aside>

      <div class="ob-auth-stage">
        <section class="ob-auth-card ob-auth-card--narrow" aria-labelledby="login-heading">
          <h1 id="login-heading" class="ob-auth-title">Inicia sesión</h1>
          <p class="ob-auth-sub">
            Entra a tu puesto para vender, controlar tu inventario y cobrar con CoDi.
          </p>

          <div id="login-error" class="ob-error" hidden></div>

          <form id="form-login" novalidate>
            <div class="form-group">
              <label class="form-label" for="login-correo">Correo electrónico</label>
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
              <label class="form-label" for="login-password">Contraseña</label>
              <div class="ob-pw-wrap">
                <input
                  id="login-password"
                  class="input-field"
                  type="password"
                  required
                  autocomplete="current-password"
                  placeholder="Tu contraseña"
                />
                <button type="button" class="ob-pw-toggle" id="btn-toggle-login-pw">Ver</button>
              </div>
            </div>

            <div class="ob-row-between">
              <label class="ob-check-row" style="font-size: 13px;">
                <input type="checkbox" id="login-remember" ${rememberedEmail ? "checked" : ""} />
                <span>Recordarme en este equipo</span>
              </label>

              <a href="#recuperar" class="ob-link-blue" style="font-size: 13px;">
                ¿Olvidaste tu contraseña?
              </a>
            </div>

            <button type="submit" id="btn-login-submit" class="btn-primary" style="width: 100%; min-height: 48px;">
              Entrar
            </button>
          </form>

          <div style="border-top: 1px dashed var(--borde-suave); margin-top: 18px; padding-top: 14px;">
            <button type="button" id="btn-login-demo" class="btn-outline" style="width: 100%; min-height: 48px;">
              Acceso rápido Demo · Antojitos La Esquina
            </button>
            <p style="margin: 8px 0 0; text-align: center; font-size: 12px; color: var(--tinta-sec);">
              Demo: <code style="font-family: var(--font-mono);">${escapeHtml(DEMO_CREDENTIALS.correo)}</code>
            </p>
          </div>

          <div class="ob-link-stack">
            <a href="#registro" class="ob-link-accent">¿No tienes cuenta? Crear cuenta</a>
          </div>
        </section>
      </div>
    </div>
  `;

  const errBox = container.querySelector("#login-error");
  const showError = (msg) => {
    errBox.textContent = msg;
    errBox.hidden = !msg;
  };

  container.querySelector("#btn-toggle-login-pw")?.addEventListener("click", (e) => {
    const input = container.querySelector("#login-password");
    const showing = input.type === "text";
    input.type = showing ? "password" : "text";
    e.currentTarget.textContent = showing ? "Ver" : "Ocultar";
  });

  container.querySelector("#form-login")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    showError("");
    const correo = container.querySelector("#login-correo").value.trim().toLowerCase();
    const password = container.querySelector("#login-password").value;
    const remember = container.querySelector("#login-remember").checked;

    if (!correo || !password) {
      showError("Ingresa tu correo electrónico y tu contraseña.");
      return;
    }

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

  container.querySelector("#btn-login-demo")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = "Conectando cuenta demo…";
    try {
      await ctx.onDemoLogin();
    } catch (err) {
      showError(err.message);
      btn.disabled = false;
      btn.textContent = "Acceso rápido Demo · Antojitos La Esquina";
    }
  });
}
