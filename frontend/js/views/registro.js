/**
 * Vistas 02a y 02b · Registro de comerciante + Modal de Términos y Aviso de Privacidad (#registro)
 * Conectado a POST /api/auth/register en Railway.
 */

import { api, escapeHtml } from "../api.js";
import { showToast } from "../components/toast.js";

function evaluatePasswordStrength(pw) {
  if (!pw) return { score: 0, label: "", cls: "" };
  let score = 0;
  if (pw.length >= 6) score += 1;
  if (pw.length >= 10) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw) || /[^A-Za-z0-9]/.test(pw)) score += 1;

  if (score <= 1) return { score: 1, label: "Débil", cls: "is-weak" };
  if (score === 2) return { score: 2, label: "Regular", cls: "is-mid" };
  if (score === 3) return { score: 3, label: "Buena", cls: "is-strong" };
  return { score: 4, label: "Fuerte", cls: "is-strong" };
}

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
    <div class="ob-auth-shell">
      <aside class="ob-auth-rail">
        <a href="#bienvenida" aria-label="Volver a Bienvenida" style="display: inline-flex; align-items: center; gap: 8px;">
          <img src="./assets/logo-ambulante-primary.svg" alt="Amboolante" style="height: 36px; width: auto;" />
        </a>
        <a href="#bienvenida" class="ob-back-link" style="margin: 0;">← Inicio</a>
      </aside>

      <div class="ob-auth-stage">
        <section class="ob-auth-card" aria-labelledby="reg-heading">
          <h1 id="reg-heading" class="ob-auth-title">Registra tu puesto</h1>
          <p class="ob-auth-sub">
            Crea tu cuenta como propietario único para llevar tu inventario y cobrar con CoDi al 0% de comisión.
          </p>

          <div id="reg-error" class="ob-error" hidden></div>

          <form id="form-registro" novalidate>
            <div class="ob-grid-2">
              <div class="form-group">
                <label class="form-label" for="reg-nombre">Nombre(s) *</label>
                <input id="reg-nombre" class="input-field" type="text" required autocomplete="given-name" placeholder="Ej. María" />
              </div>

              <div class="form-group">
                <label class="form-label" for="reg-ap-paterno">Apellido paterno *</label>
                <input id="reg-ap-paterno" class="input-field" type="text" required autocomplete="family-name" placeholder="Ej. López" />
              </div>

              <div class="form-group">
                <label class="form-label" for="reg-ap-materno">Apellido materno</label>
                <input id="reg-ap-materno" class="input-field" type="text" placeholder="Ej. Hernández (opcional)" />
              </div>

              <div class="form-group">
                <label class="form-label" for="reg-comercio">Nombre comercial de tu puesto *</label>
                <input id="reg-comercio" class="input-field" type="text" required placeholder="Ej. Antojitos La Esquina" />
              </div>

              <div class="form-group">
                <label class="form-label" for="reg-correo">Correo electrónico *</label>
                <input id="reg-correo" class="input-field" type="email" required autocomplete="email" placeholder="tu@correo.com" />
              </div>

              <div class="form-group">
                <label class="form-label" for="reg-telefono">Celular (10 dígitos)</label>
                <input id="reg-telefono" class="input-field" type="tel" inputmode="numeric" maxlength="15" autocomplete="tel" placeholder="4421234567" />
              </div>

              <div class="form-group ob-span-2">
                <label class="form-label" for="reg-giro">Giro del negocio</label>
                <input id="reg-giro" class="input-field" type="text" placeholder="Ej. Antojitos y bebidas, Abarrotes, Ropa" value="Comercio independiente" />
              </div>

              <div class="form-group ob-span-2">
                <label class="form-label" for="reg-pass">Contraseña * (mínimo 6 caracteres)</label>
                <div class="ob-pw-wrap">
                  <input id="reg-pass" class="input-field" type="password" required minlength="6" autocomplete="new-password" placeholder="Crea una contraseña segura" />
                  <button type="button" class="ob-pw-toggle" data-toggle-pw="reg-pass">Ver</button>
                </div>
                <div class="ob-strength" id="reg-strength" hidden>
                  <div class="ob-strength-bars">
                    <span class="ob-strength-seg" data-seg="1"></span>
                    <span class="ob-strength-seg" data-seg="2"></span>
                    <span class="ob-strength-seg" data-seg="3"></span>
                    <span class="ob-strength-seg" data-seg="4"></span>
                  </div>
                  <span class="ob-strength-lbl" id="reg-strength-lbl"></span>
                </div>
              </div>

              <div class="form-group ob-span-2">
                <label class="form-label" for="reg-pass2">Confirma tu contraseña *</label>
                <div class="ob-pw-wrap">
                  <input id="reg-pass2" class="input-field" type="password" required minlength="6" autocomplete="new-password" placeholder="Repite tu contraseña" />
                  <button type="button" class="ob-pw-toggle" data-toggle-pw="reg-pass2">Ver</button>
                </div>
              </div>
            </div>

            <div style="margin: 14px 0 18px;">
              <label class="ob-check-row">
                <input type="checkbox" id="reg-terms" />
                <span>
                  Acepto los
                  <button type="button" id="btn-open-terms" class="ob-link-blue" style="font-size: inherit;">
                    términos y el aviso de privacidad
                  </button>
                </span>
              </label>
            </div>

            <button type="submit" id="btn-reg-submit" class="btn-primary" style="width: 100%; min-height: 48px;">
              Crear cuenta
            </button>
          </form>

          <div class="ob-link-stack">
            <a href="#login" class="ob-link-accent">Ya tengo cuenta: iniciar sesión</a>
            <button type="button" id="btn-reg-demo" class="ob-link-blue">
              Probar sin registrarme (Cuenta demo)
            </button>
          </div>
        </section>
      </div>
    </div>
  `;

  const errBox = container.querySelector("#reg-error");
  const showError = (msg) => {
    errBox.textContent = msg;
    errBox.hidden = !msg;
  };

  // Toggle ver/ocultar contraseña
  container.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const input = container.querySelector(`#${btn.dataset.togglePw}`);
      if (!input) return;
      const showing = input.type === "text";
      input.type = showing ? "password" : "text";
      btn.textContent = showing ? "Ver" : "Ocultar";
    });
  });

  // Medidor de fortaleza de contraseña
  const passInput = container.querySelector("#reg-pass");
  const strengthWrap = container.querySelector("#reg-strength");
  const strengthLbl = container.querySelector("#reg-strength-lbl");
  passInput?.addEventListener("input", () => {
    const val = passInput.value;
    if (!val) {
      strengthWrap.hidden = true;
      return;
    }
    const res = evaluatePasswordStrength(val);
    strengthWrap.hidden = false;
    strengthLbl.textContent = `Seguridad: ${res.label}`;
    container.querySelectorAll(".ob-strength-seg").forEach((seg) => {
      const idx = Number(seg.dataset.seg);
      seg.className = "ob-strength-seg" + (idx <= res.score ? ` ${res.cls}` : "");
    });
  });

  // Modal de términos y privacidad (02b)
  container.querySelector("#btn-open-terms")?.addEventListener("click", (e) => {
    e.preventDefault();
    openPrivacyModal(() => {
      const chk = container.querySelector("#reg-terms");
      if (chk) chk.checked = true;
    });
  });

  // Demo rápida
  container.querySelector("#btn-reg-demo")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = "Conectando cuenta demo…";
    try {
      await ctx.onDemoLogin();
    } catch {
      btn.disabled = false;
      btn.textContent = "Probar sin registrarme (Cuenta demo)";
    }
  });

  // Envío real a POST /api/auth/register
  container.querySelector("#form-registro")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    showError("");

    const nombre = container.querySelector("#reg-nombre").value.trim();
    const apellido_paterno = container.querySelector("#reg-ap-paterno").value.trim();
    const apellido_materno = container.querySelector("#reg-ap-materno").value.trim();
    const nombre_comercial = container.querySelector("#reg-comercio").value.trim();
    const correo = container.querySelector("#reg-correo").value.trim().toLowerCase();
    const telefono = container.querySelector("#reg-telefono").value.trim();
    const giro = container.querySelector("#reg-giro").value.trim();
    const password = container.querySelector("#reg-pass").value;
    const password2 = container.querySelector("#reg-pass2").value;
    const accepted = container.querySelector("#reg-terms").checked;

    if (!nombre || !apellido_paterno || !nombre_comercial || !correo) {
      showError("Completa los campos obligatorios marcados con *.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) {
      showError("Ingresa un correo electrónico válido.");
      return;
    }
    if (telefono && !/^\d{10,15}$/.test(telefono.replace(/\s|-/g, ""))) {
      showError("El teléfono debe tener al menos 10 dígitos numéricos.");
      return;
    }
    if (password.length < 6) {
      showError("La contraseña debe tener al menos 6 caracteres.");
      return;
    }
    if (password !== password2) {
      showError("Las contraseñas no coinciden.");
      return;
    }
    if (!accepted) {
      showError("Debes aceptar los términos y el aviso de privacidad para continuar.");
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
        telefono: telefono ? telefono.replace(/\s|-/g, "") : null,
        password,
        nombre_comercial,
        giro: giro || "Comercio independiente",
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
