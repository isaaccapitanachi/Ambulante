/**
 * Vistas 02a y 02b · Registro de comerciante + Modal de Términos y Aviso de Privacidad (#registro)
 * Conectado a POST /api/auth/register en Railway.
 */

import { api, escapeHtml } from "../api.js";
import { mountGiro } from "../components/giro.js";
import { showToast } from "../components/toast.js";

const passwordRules = [
  ["Al menos 8 caracteres", value => [...value].length >= 8],
  ["Una mayúscula", value => /\p{Lu}/u.test(value)],
  ["Una minúscula", value => /\p{Ll}/u.test(value)],
  ["Un número", value => /\p{Nd}/u.test(value)],
  ["Un símbolo (ej. !, #, $)", value => /[\p{P}\p{S}]/u.test(value)],
];

function openPrivacyModal(onAccept) {
  const root = document.getElementById("modal-root");
  root.innerHTML = `
    <div class="modal-backdrop" id="modal-terms-bg">
      <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="terms-modal-title">
        <div class="modal-head">
          <div>
            <h2 id="terms-modal-title">Términos y Aviso de Privacidad</h2>
            <p class="modal-sub">Resumen claro para comerciantes de Amboolante.</p>
          </div>
          <button type="button" class="modal-close" data-close aria-label="Cerrar">×</button>
        </div>

        <div style="display: flex; flex-direction: column; gap: 12px; font-size: 14px; line-height: 1.55; color: var(--tinta-sec);">
          <p style="margin: 0;">
            <strong style="color: var(--tinta);">1. Datos que resguardamos:</strong>
            Solicitamos únicamente tus datos de propietario (nombre, correo y teléfono opcional) y los datos básicos de tu puesto para crear tu catálogo, registrar ventas y gestionar tu inventario.
          </p>
          <p style="margin: 0;">
            <strong style="color: var(--tinta);">2. Cobros CoDi sin comisiones vía Pey:</strong>
            Amboolante utiliza CoDi como método de cobro de Banco de México (0% comisión) y Pey como proveedor tecnológico de emisión de QR y notificaciones de pago. Tus pagos se confirman únicamente cuando el banco y Pey validan la transacción mediante firma criptográfica.
          </p>
          <p style="margin: 0;">
            <strong style="color: var(--tinta);">3. Seguridad de tus credenciales:</strong>
            Tu contraseña se almacena cifrada en la base de datos y las llaves del proveedor de pagos viven exclusivamente en el servidor. Si registras tu CLABE bancaria para depósitos, solo se conservan visibles los últimos 4 dígitos.
          </p>
          <p style="margin: 0;">
            <strong style="color: var(--tinta);">4. Control de tu cuenta:</strong>
            Tu negocio opera bajo un propietario único. Puedes actualizar tu perfil, modificar tus datos fiscales, cambiar tu contraseña y revocar sesiones activas en cualquier momento desde «Mi comercio».
          </p>
        </div>

        <div class="ob-btn-row" style="justify-content: flex-end;">
          <button type="button" class="btn-outline" data-close>Cerrar</button>
          <button type="button" id="btn-accept-terms" class="btn-primary">Acepto</button>
        </div>
      </div>
    </div>
  `;

  const close = () => {
    root.innerHTML = "";
  };
  root.querySelectorAll("[data-close]").forEach((btn) => btn.addEventListener("click", close));
  root.querySelector("#modal-terms-bg")?.addEventListener("click", (e) => {
    if (e.target.id === "modal-terms-bg") close();
  });
  root.querySelector("#btn-accept-terms")?.addEventListener("click", () => {
    onAccept();
    close();
  });
}

export function renderRegistroView(container, ctx) {
  container.innerHTML = `
    <div class="ob-register">
      <div class="ob-register-top">
        <a href="#bienvenida" class="ob-back-link">← Inicio</a>
        <a href="#bienvenida" class="ob-brand-row">
          <img src="./assets/isotipo-ambulante.svg" alt="" class="ob-brand-icon" />
          <span class="ob-brand-word">AMBOOLANTE</span>
        </a>
      </div>
      <section class="ob-auth-card" aria-labelledby="reg-heading">
          <div class="ob-register-heading">
            <h1 id="reg-heading" class="ob-auth-title">Registra tu negocio</h1>
            <a href="#bienvenida" class="ob-register-badge">
              <img src="./assets/logo-ambulante-arched.svg" alt="Amboolante" width="260" height="274" />
            </a>
          </div>
          <p class="ob-auth-sub">Administra tu inventario y cobra con CoDi al 0% de comisión.</p>

          <div id="reg-error" class="ob-error" role="alert" hidden></div>

          <form id="form-registro" novalidate>
            <fieldset>
              <legend>Datos personales</legend>
              <div class="ob-register-fields">
                <div class="form-group">
                  <label class="form-label" for="reg-nombre">Nombre(s) <span class="ob-required" aria-hidden="true">*</span></label>
                  <input id="reg-nombre" class="input-field" type="text" required autocomplete="given-name" placeholder="Ej. María" />
                </div>
                <div class="form-group">
                  <label class="form-label" for="reg-ap-paterno">Primer apellido <span class="ob-required" aria-hidden="true">*</span></label>
                  <input id="reg-ap-paterno" class="input-field" type="text" required autocomplete="family-name" placeholder="Ej. López" />
                </div>
                <div class="form-group">
                  <label class="form-label" for="reg-ap-materno">Segundo apellido</label>
                  <input id="reg-ap-materno" class="input-field" type="text" placeholder="Ej. Hernández (opcional)" />
                </div>
                <div class="form-group">
                  <label class="form-label" for="reg-correo">Correo electrónico <span class="ob-required" aria-hidden="true">*</span></label>
                  <input id="reg-correo" class="input-field" type="email" required autocomplete="email" placeholder="tu@correo.com" />
                </div>
                <div class="form-group">
                  <label class="form-label" for="reg-telefono">Celular (10 dígitos)</label>
                  <input id="reg-telefono" class="input-field" type="tel" inputmode="numeric" maxlength="10" pattern="[0-9]{10}" autocomplete="tel-national" placeholder="4421234567" />
                </div>
              </div>
            </fieldset>

            <fieldset>
              <legend>Tu negocio</legend>
              <div class="ob-register-fields">
                <div class="form-group">
                  <label class="form-label" for="reg-comercio">Nombre comercial <span class="ob-required" aria-hidden="true">*</span></label>
                  <input id="reg-comercio" class="input-field" type="text" required autocomplete="organization" placeholder="Ej. Antojitos La Esquina" />
                </div>
                <div class="form-group" id="giro-field"></div>
              </div>
            </fieldset>

            <fieldset>
              <legend>Seguridad</legend>
              <div class="ob-register-fields">
                <div class="form-group">
                  <label class="form-label" for="reg-pass">Contraseña <span class="ob-required" aria-hidden="true">*</span></label>
                  <div class="ob-pw-wrap">
                    <input id="reg-pass" class="input-field" type="password" required minlength="8" autocomplete="new-password" placeholder="Crea tu contraseña" />
                    <button type="button" class="ob-pw-toggle" data-toggle-pw="reg-pass" aria-controls="reg-pass" aria-label="Mostrar contraseña">
                      <img src="./assets/oculto.png" width="21" height="21" alt="" />
                    </button>
                  </div>
                  <ul id="reg-rules" aria-label="Requisitos de contraseña" aria-live="polite" hidden>
                    ${passwordRules.map(([label]) => `<li><span></span>${label}</li>`).join("")}
                  </ul>
                </div>
                <div class="form-group">
                  <label class="form-label" for="reg-pass2">Confirma tu contraseña <span class="ob-required" aria-hidden="true">*</span></label>
                  <div class="ob-pw-wrap">
                    <input id="reg-pass2" class="input-field" type="password" required minlength="8" autocomplete="new-password" placeholder="Repite tu contraseña" />
                    <button type="button" class="ob-pw-toggle" data-toggle-pw="reg-pass2" aria-controls="reg-pass2" aria-label="Mostrar confirmación de contraseña">
                      <img src="./assets/oculto.png" width="21" height="21" alt="" />
                    </button>
                  </div>
                </div>
              </div>
            </fieldset>

            <div style="margin: 14px 0 18px;">
              <label class="ob-check-row">
                <input type="checkbox" id="reg-terms" required />
                <span>
                  Acepto los
                  <button type="button" id="btn-open-terms" class="ob-link-blue" style="font-size: inherit;">
                    términos y el aviso de privacidad
                  </button> <span class="ob-required" aria-hidden="true">*</span>
                </span>
              </label>
            </div>

            <button type="submit" id="btn-reg-submit" class="btn-primary ob-register-submit">
              Crear cuenta
            </button>
          </form>

          <div class="ob-link-stack">
            <a href="#login" class="ob-link-accent">Ya tengo cuenta: iniciar sesión</a>
          </div>
      </section>
    </div>
  `;

  const errBox = container.querySelector("#reg-error");
  const showError = (msg) => {
    errBox.textContent = msg;
    errBox.hidden = !msg;
  };

  // Toggle ver/ocultar contraseña
  container.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
    const label = btn.getAttribute("aria-label");
    btn.dataset.tooltip = "Mostrar";
    btn.addEventListener("click", () => {
      const input = container.querySelector(`#${btn.dataset.togglePw}`);
      if (!input) return;
      const showing = input.type === "text";
      input.type = showing ? "password" : "text";
      btn.dataset.tooltip = showing ? "Mostrar" : "Ocultar";
      btn.setAttribute("aria-label", showing ? label : label.replace("Mostrar", "Ocultar"));
      btn.querySelector("img").src = showing ? "./assets/oculto.png" : "./assets/ojo.png";
    });
  });

  const passInput = container.querySelector("#reg-pass");
  const rules = container.querySelector("#reg-rules");
  function updateRules() {
    const results = passwordRules.map(([, test]) => test(passInput.value));
    results.forEach((met, index) => {
      const item = rules.children[index];
      const marker = item.firstElementChild;
      const icon = met ? "✓" : "○";
      if (marker.textContent === icon) return;
      item.classList.toggle("is-met", met);
      marker.textContent = icon;
      marker.setAttribute("role", "img");
      marker.setAttribute("aria-label", met ? "Cumplido" : "Pendiente");
    });
    rules.hidden = results.every(Boolean);
  }
  passInput.addEventListener("focus", updateRules);
  passInput.addEventListener("input", () => {
    if (!rules.hidden || document.activeElement === passInput) updateRules();
  });

  const form = container.querySelector("#form-registro");
  const giro = mountGiro(form.querySelector("#giro-field"));
  const phone = form.querySelector("#reg-telefono");
  const confirmPass = form.querySelector("#reg-pass2");
  const terms = form.querySelector("#reg-terms");
  const fields = [...form.querySelectorAll("input[required], #reg-telefono")];

  // Limpia el número antes de que maxlength recorte un teléfono pegado con formato.
  phone.addEventListener("paste", (event) => {
    event.preventDefault();
    let digits = event.clipboardData.getData("text").replace(/\D/g, "");
    if (/^52\d{10}$/.test(digits)) digits = digits.slice(2);
    const { selectionStart, selectionEnd, value } = phone;
    const space = 10 - value.length + selectionEnd - selectionStart;
    phone.setRangeText(digits.slice(0, space), selectionStart, selectionEnd, "end");
    phone.dispatchEvent(new Event("input", { bubbles: true }));
  });
  phone.addEventListener("input", () => {
    const digits = phone.value.replace(/\D/g, "").slice(0, 10);
    if (digits !== phone.value) phone.value = digits;
  });

  function fieldError(field) {
    const value = field.value.trim();
    if (field === terms) return terms.checked ? "" : "Acepta los términos y el aviso de privacidad.";
    if (field.required && !value) return "Este campo debe llenarse.";
    if (field.type === "email" && (field.validity.typeMismatch ||
        !/^[^.\s@]+(?:\.[^.\s@]+)*@[^\s@]+\.[a-z]{2,}$/i.test(value))) {
      return "Ingresa un correo válido.";
    }
    if (field === phone && value && !/^\d{10}$/.test(value)) {
      return "Ingresa 10 dígitos sin el código de país.";
    }
    if (field === passInput && !passwordRules.every(([, test]) => test(field.value))) {
      return "Completa los requisitos de la contraseña.";
    }
    if (field === confirmPass && field.value !== passInput.value) return "Las contraseñas no coinciden.";
    return "";
  }

  function validate(field) {
    const message = fieldError(field);
    const error = form.querySelector(`#${field.id}-error`);
    if (error.textContent !== message) error.textContent = message;
    if (message) field.setAttribute("aria-invalid", "true");
    else field.removeAttribute("aria-invalid");
    return !message;
  }

  fields.forEach((field) => {
    const error = document.createElement("span");
    error.id = `${field.id}-error`;
    error.className = "ob-field-error";
    error.setAttribute("role", "alert");
    field.setAttribute("aria-describedby", field === passInput ? `reg-rules ${error.id}` : error.id);
    if (field === terms) field.closest("label").after(error);
    else field.closest(".form-group").append(error);
    field.addEventListener("blur", () => validate(field));
    field.addEventListener("input", () => {
      if (field.hasAttribute("aria-invalid")) validate(field);
      if (field === passInput && confirmPass.value) validate(confirmPass);
    });
  });

  // Modal de términos y privacidad (02b)
  container.querySelector("#btn-open-terms")?.addEventListener("click", (e) => {
    e.preventDefault();
    openPrivacyModal(() => {
      terms.checked = true;
      validate(terms);
    });
  });

  // Envío real a POST /api/auth/register
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    showError("");

    const nombre = container.querySelector("#reg-nombre").value.trim();
    const apellido_paterno = container.querySelector("#reg-ap-paterno").value.trim();
    const apellido_materno = container.querySelector("#reg-ap-materno").value.trim();
    const nombre_comercial = container.querySelector("#reg-comercio").value.trim();
    const correo = container.querySelector("#reg-correo").value.trim().toLowerCase();
    const telefono = container.querySelector("#reg-telefono").value.trim();
    const password = container.querySelector("#reg-pass").value;
    const invalid = fields.filter((field) => !validate(field));
    const invalidGiro = giro.validate();
    if (invalid.length || invalidGiro) {
      form.querySelector('[aria-invalid="true"]').focus();
      return;
    }

    const btn = container.querySelector("#btn-reg-submit");
    btn.disabled = true;
    btn.textContent = "Creando cuenta…";
    try {
      const res = await api.register({
        nombre,
        apellido_paterno,
        apellido_materno: apellido_materno || null,
        correo,
        telefono: telefono || null,
        password,
        nombre_comercial,
        ...giro.payload(),
      });
      await ctx.onAuthSuccess(res, `¡Cuenta creada con éxito, ${res.user.nombre}!`, { redirect: false });
      const card = container.querySelector(".ob-auth-card");
      if (card) {
        const ownerFullName = [res.user.nombre, res.user.apellido_paterno, res.user.apellido_materno]
          .filter(Boolean)
          .join(" ");
        const bizName = res.business?.nombre_comercial || nombre_comercial;
        card.innerHTML = `
          <div class="ob-callout ob-callout--ok" style="margin-top: 0; margin-bottom: 18px;">
            <p class="ob-callout-title" style="font-size: 16px;">✓ ¡Cuenta y puesto creados con éxito!</p>
            <p style="margin: 4px 0 0;">
              Tu sesión ya está activa y tu puesto quedó registrado en PostgreSQL.
            </p>
          </div>

          <h1 class="ob-auth-title" style="margin-bottom: 6px;">Bienvenido, ${escapeHtml(res.user.nombre)}</h1>
          <p class="ob-auth-sub" style="margin-bottom: 16px;">
            Aquí tienes el resumen de tu registro:
          </p>

          <div class="ob-kv-table" style="margin-bottom: 16px;">
            <div class="ob-kv-row">
              <span class="ob-kv-key">Propietario</span>
              <span class="ob-kv-val">${escapeHtml(ownerFullName)}</span>
            </div>
            <div class="ob-kv-row">
              <span class="ob-kv-key">Puesto / Comercio</span>
              <span class="ob-kv-val">${escapeHtml(bizName)}</span>
            </div>
            <div class="ob-kv-row">
              <span class="ob-kv-key">Correo registrado</span>
              <span class="ob-kv-val" style="font-family: var(--font-mono);">${escapeHtml(res.user.correo)}</span>
            </div>
            <div class="ob-kv-row">
              <span class="ob-kv-key">Estado de cuenta</span>
              <span class="ob-kv-val"><span class="tag tag--ok">Activa · Sesión iniciada</span></span>
            </div>
          </div>

          <div class="ob-callout ob-callout--kraft" style="margin-bottom: 14px;">
            <p class="ob-callout-title" style="color: var(--tinta);">¿Por qué no llega un correo externo?</p>
            <p style="margin: 4px 0 0; color: var(--tinta-sec);">
              En esta versión de hackatón activamos tu cuenta al instante sin esperar correo de confirmación, y guardamos tu aviso de bienvenida en el buzón de notificaciones.
            </p>
          </div>

          <div class="ob-callout ob-callout--warn" style="margin-bottom: 20px;">
            <p class="ob-callout-title">Siguiente paso para cobrar con QR CoDi</p>
            <p style="margin: 4px 0 0;">
              Ya puedes vender en <strong>efectivo</strong> de inmediato. Para generar códigos <strong>QR CoDi (0% comisión)</strong>, primero vincula tu cuenta bancaria (CLABE de 18 dígitos) y autoriza Pey para saber exactamente a qué cuenta quedan asociados tus cobros.
            </p>
          </div>

          <div style="display: flex; flex-direction: column; gap: 10px;">
            <button type="button" id="btn-post-reg-pey" class="btn-primary" style="width: 100%; min-height: 48px;">
              Vincular cuenta bancaria y Pey (CoDi) →
            </button>
            <button type="button" id="btn-post-reg-vender" class="btn-outline" style="width: 100%; min-height: 46px;">
              Ir directo a Vender (Efectivo por ahora)
            </button>
          </div>
        `;
        card.querySelector("#btn-post-reg-pey")?.addEventListener("click", () => {
          window.location.hash = "#vinculacion-pey";
        });
        card.querySelector("#btn-post-reg-vender")?.addEventListener("click", () => {
          window.location.hash = "#vender";
        });
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        window.location.hash = "#vender";
      }
    } catch (err) {
      showError(err.message);
      showToast(err.message, "error");
      btn.disabled = false;
      btn.textContent = "Crear cuenta";
    }
  });
}
