import { setupPasswordToggles } from "../components/authForm.js";
/**
 * Vistas 05, 06 y 31 · Mi comercio (#mi-comercio, #mi-comercio/datos-fiscales, #mi-comercio/seguridad)
 * - 05: Perfil del comerciante (propietario único) y datos del comercio -> GET/PUT /api/business/profile
 * - 06: Datos fiscales -> GET/PUT /api/business/fiscal
 * - 31: Seguridad y sesiones activas -> PUT /api/auth/change-password, GET/DELETE /api/auth/sessions
 */

import { api, escapeHtml, formatDateTime } from "../api.js";
import { showToast } from "../components/toast.js";

const REGIMENES_SAT = [
  { value: "626 - Régimen Simplificado de Confianza (RESICO)", tipo: "ambas" },
  { value: "612 - Personas Físicas con Actividades Empresariales y Profesionales", tipo: "fisica" },
  { value: "621 - Incorporación Fiscal", tipo: "fisica" },
  { value: "625 - Actividades Empresariales con ingresos a través de Plataformas Tecnológicas", tipo: "fisica" },
  { value: "605 - Sueldos y Salarios e Ingresos Asimilados", tipo: "fisica" },
  { value: "606 - Arrendamiento", tipo: "fisica" },
  { value: "616 - Sin obligaciones fiscales", tipo: "fisica" },
  { value: "601 - General de Ley Personas Morales", tipo: "moral" },
  { value: "603 - Personas Morales con Fines no Lucrativos", tipo: "moral" },
];

const normalizeSearch = (text) =>
  String(text || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();

export async function renderMiComercioView(container, ctx, initialTab = "perfil") {
  const validTabs = ["perfil", "datos-fiscales", "seguridad"];
  const activeTab = validTabs.includes(initialTab) ? initialTab : "perfil";

  container.innerHTML = `
    <div class="ob-workspace-wrap">
      <div class="view-header">
        <div>
          <h1 class="view-title">Mi comercio</h1>
          <p class="view-subtitle">
            Administra tu perfil de propietario único, tus datos fiscales y la seguridad de tu cuenta.
          </p>
        </div>
      </div>

      <div class="ob-tabs" role="tablist" aria-label="Secciones de Mi comercio">
        <button type="button" role="tab" class="ob-tab ${activeTab === "perfil" ? "is-active" : ""}" data-tab="perfil" aria-selected="${activeTab === "perfil"}">
          Perfil
        </button>
        <button type="button" role="tab" class="ob-tab ${activeTab === "datos-fiscales" ? "is-active" : ""}" data-tab="datos-fiscales" aria-selected="${activeTab === "datos-fiscales"}">
          Datos fiscales
        </button>
        <button type="button" role="tab" class="ob-tab ${activeTab === "seguridad" ? "is-active" : ""}" data-tab="seguridad" aria-selected="${activeTab === "seguridad"}">
          Seguridad
        </button>
      </div>

      <div id="mi-comercio-panel">
        <div class="panel-card">Cargando información de tu comercio…</div>
      </div>
    </div>
  `;

  container.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.tab;
      window.location.hash = target === "perfil" ? "#mi-comercio" : `#mi-comercio/${target}`;
    });
  });

  const panel = container.querySelector("#mi-comercio-panel");
  if (activeTab === "perfil") {
    await renderPerfilTab(panel, ctx);
  } else if (activeTab === "datos-fiscales") {
    await renderDatosFiscalesTab(panel);
  } else {
    await renderSeguridadTab(panel);
  }
}

async function renderPerfilTab(panel, ctx) {
  let profile;
  try {
    profile = await api.getProfile();
  } catch (err) {
    panel.innerHTML = `<div class="ob-error">No se pudo cargar tu perfil: ${escapeHtml(err.message)}</div>`;
    return;
  }

  const user = profile.user || {};
  const biz = profile.business || {};
  const initials = `${(biz.nombre_comercial || user.nombre || "A")[0]}`.toUpperCase();

  panel.innerHTML = `
    <div class="panel-card">
      <div class="ob-logo-row">
        <div class="ob-logo-square" id="perfil-logo-preview">
          ${
            biz.logotipo_url
              ? `<img src="${escapeHtml(biz.logotipo_url)}" alt="Logotipo del comercio" />`
              : escapeHtml(initials)
          }
        </div>
        <div style="flex: 1; min-width: 210px;">
          <strong style="display: block; font-size: 16px;">${escapeHtml(biz.nombre_comercial || "Tu comercio")}</strong>
          <span style="display: block; font-size: 13px; color: var(--tinta-sec); margin-top: 2px;">
            Propietario único · ${escapeHtml(user.correo || "")}
          </span>
        </div>
      </div>

      <div id="perfil-error" class="ob-error" hidden></div>

      <form id="form-perfil" novalidate>
        <div class="ob-subhead" style="margin-top: 0; border-top: none; padding-top: 0;">Propietario</div>
        <div class="ob-grid-2">
          <div class="form-group">
            <label class="form-label" for="pf-nombre">Nombre(s) <span class="ob-required" aria-hidden="true">*</span></label>
            <input id="pf-nombre" class="input-field" required value="${escapeHtml(user.nombre || "")}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="pf-ap-pat">Apellido paterno <span class="ob-required" aria-hidden="true">*</span></label>
            <input id="pf-ap-pat" class="input-field" required value="${escapeHtml(user.apellido_paterno || "")}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="pf-ap-mat">Apellido materno</label>
            <input id="pf-ap-mat" class="input-field" value="${escapeHtml(user.apellido_materno || "")}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="pf-tel-usr">Teléfono personal</label>
            <input id="pf-tel-usr" class="input-field" type="tel" value="${escapeHtml(user.telefono || "")}" placeholder="4421234567" />
          </div>
          <div class="form-group ob-span-2">
            <label class="form-label" for="pf-correo">Correo de acceso (solo lectura)</label>
            <input id="pf-correo" class="input-field" value="${escapeHtml(user.correo || "")}" disabled style="background: var(--papel-hundido); cursor: not-allowed;" />
          </div>
        </div>

        <div class="ob-subhead">Datos del comercio</div>
        <div class="ob-grid-2">
          <div class="form-group">
            <label class="form-label" for="pf-comercio">Nombre comercial <span class="ob-required" aria-hidden="true">*</span></label>
            <input id="pf-comercio" class="input-field" required value="${escapeHtml(biz.nombre_comercial || "")}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="pf-giro">Giro</label>
            <input id="pf-giro" class="input-field" value="${escapeHtml(biz.giro || "")}" placeholder="Ej. Antojitos mexicanos" />
          </div>
          <div class="form-group">
            <label class="form-label" for="pf-tel-biz">Teléfono del puesto</label>
            <input id="pf-tel-biz" class="input-field" type="tel" value="${escapeHtml(biz.telefono || "")}" placeholder="4421234567" />
          </div>
          <div class="form-group">
            <label class="form-label" for="pf-correo-biz">Correo de contacto</label>
            <input id="pf-correo-biz" class="input-field" type="email" value="${escapeHtml(biz.correo_contacto || "")}" />
          </div>
          <div class="form-group ob-span-2">
            <label class="form-label" for="pf-logo-url">URL de logotipo (opcional)</label>
            <input id="pf-logo-url" class="input-field" type="url" value="${escapeHtml(biz.logotipo_url || "")}" placeholder="https://..." />
          </div>
          <div class="form-group ob-span-2">
            <label class="form-label" for="pf-desc">Descripción del puesto</label>
            <textarea id="pf-desc" class="input-field" rows="3" style="min-height: 82px; resize: vertical;" placeholder="Describe lo que vendes y dónde te ubicas">${escapeHtml(biz.descripcion || "")}</textarea>
          </div>
        </div>

        <div class="ob-btn-row">
          <button type="submit" id="btn-save-perfil" class="btn-primary" style="min-height: 48px;">
            Guardar cambios
          </button>
          <button type="button" id="btn-cancel-perfil" class="btn-outline" style="min-height: 48px;">
            Cancelar
          </button>
        </div>
      </form>
    </div>
  `;

  panel.querySelector("#btn-cancel-perfil")?.addEventListener("click", () => {
    renderPerfilTab(panel, ctx);
    showToast("Cambios descartados");
  });

  panel.querySelector("#form-perfil")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errBox = panel.querySelector("#perfil-error");
    errBox.hidden = true;

    const nombre = panel.querySelector("#pf-nombre").value.trim();
    const apellido_paterno = panel.querySelector("#pf-ap-pat").value.trim();
    const nombre_comercial = panel.querySelector("#pf-comercio").value.trim();

    if (!nombre || !apellido_paterno || !nombre_comercial) {
      errBox.textContent = "Nombre, apellido paterno y nombre comercial son obligatorios.";
      errBox.hidden = false;
      return;
    }

    const btn = panel.querySelector("#btn-save-perfil");
    btn.disabled = true;
    btn.textContent = "Guardando…";
    try {
      const updated = await api.updateProfile({
        nombre,
        apellido_paterno,
        apellido_materno: panel.querySelector("#pf-ap-mat").value.trim(),
        telefono_usuario: panel.querySelector("#pf-tel-usr").value.trim(),
        nombre_comercial,
        giro: panel.querySelector("#pf-giro").value.trim(),
        telefono_comercio: panel.querySelector("#pf-tel-biz").value.trim(),
        correo_contacto: panel.querySelector("#pf-correo-biz").value.trim(),
        logotipo_url: panel.querySelector("#pf-logo-url").value.trim(),
        descripcion: panel.querySelector("#pf-desc").value.trim(),
      });
      ctx.refreshProfile?.(updated.user, updated.business);
      showToast("Perfil actualizado correctamente", "ok");
      await renderPerfilTab(panel, ctx);
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
      showToast(err.message, "error");
      btn.disabled = false;
      btn.textContent = "Guardar cambios";
    }
  });
}

async function renderDatosFiscalesTab(panel) {
  let fiscal = null;
  try {
    const res = await api.getFiscal();
    fiscal = res?.fiscal || null;
  } catch (err) {
    panel.innerHTML = `<div class="ob-error">No se pudieron cargar tus datos fiscales: ${escapeHtml(err.message)}</div>`;
    return;
  }

  let tipoPersona = fiscal?.tipo_persona === "moral" ? "moral" : "fisica";
  const isComplete = Boolean(fiscal && fiscal.nombre_legal && fiscal.rfc);

  panel.innerHTML = `
    <div class="panel-card">
      <div class="ob-status-bar">
        <span>Estado fiscal</span>
        <span class="tag ${isComplete ? "tag--ok" : "tag--warn"}">
          ${isComplete ? "Capturado" : "Pendiente"}
        </span>
      </div>

      <div id="fiscal-error" class="ob-error" hidden></div>

      <form id="form-datos-fiscales" novalidate>
        <div class="form-group">
          <label class="form-label">Tipo de persona</label>
          <div class="ob-segmented" role="group" aria-label="Tipo de persona">
            <button type="button" class="ob-seg-btn ${tipoPersona === "fisica" ? "is-active" : ""}" data-tipo="fisica">
              Persona física
            </button>
            <button type="button" class="ob-seg-btn ${tipoPersona === "moral" ? "is-active" : ""}" data-tipo="moral">
              Persona moral
            </button>
          </div>
        </div>

        <div class="ob-grid-2">
          <div class="form-group ob-span-2">
            <label class="form-label" for="df-nombre" id="df-nombre-lbl">
              ${tipoPersona === "moral" ? "Razón social" : "Nombre legal completo"} <span class="ob-required" aria-hidden="true">*</span>
            </label>
            <input
              id="df-nombre"
              class="input-field"
              required
              value="${escapeHtml(fiscal?.nombre_legal || "")}"
              placeholder="${tipoPersona === "moral" ? "Ej. Antojitos La Esquina S.A. de C.V." : "Ej. María López Hernández"}"
            />
          </div>

          <div class="form-group">
            <label class="form-label" for="df-rfc" id="df-rfc-lbl">
              RFC <span class="ob-required" aria-hidden="true">*</span> (${tipoPersona === "moral" ? "12 caracteres" : "13 caracteres"})
            </label>
            <input
              id="df-rfc"
              class="input-field"
              style="font-family: var(--font-mono); text-transform: uppercase;"
              maxlength="13"
              required
              value="${escapeHtml(fiscal?.rfc || "")}"
              placeholder="${tipoPersona === "moral" ? "ALE240101AB1" : "LOHM900101AB1"}"
            />
          </div>

          <div class="form-group">
            <label class="form-label" for="df-cp">Código postal fiscal</label>
            <input
              id="df-cp"
              class="input-field"
              style="font-family: var(--font-mono);"
              inputmode="numeric"
              maxlength="10"
              value="${escapeHtml(fiscal?.codigo_postal || "")}"
              placeholder="76000"
            />
          </div>

          <div class="form-group ob-span-2" id="regimen-field">
            <label class="form-label" for="df-regimen-trigger">Régimen fiscal</label>
            <input type="hidden" id="df-regimen" value="${escapeHtml(fiscal?.regimen_fiscal || "")}" />
            <button
              type="button"
              id="df-regimen-trigger"
              class="input-field giro-trigger ${fiscal?.regimen_fiscal ? "has-selection" : ""}"
              aria-haspopup="listbox"
              aria-expanded="false"
              aria-controls="df-regimen-options"
            >
              <span>${escapeHtml(fiscal?.regimen_fiscal || "Selecciona tu régimen fiscal")}</span>
            </button>
            <div class="giro-panel" id="df-regimen-panel" hidden>
              <input
                type="search"
                id="df-regimen-search"
                class="input-field"
                role="combobox"
                aria-expanded="true"
                aria-label="Buscar régimen fiscal"
                aria-controls="df-regimen-options"
                aria-autocomplete="list"
                autocomplete="off"
                placeholder="Buscar clave o nombre (ej. 626)..."
              />
              <div class="giro-status" id="df-regimen-status" role="status"></div>
              <div id="df-regimen-options" class="ob-dropdown-options" role="listbox" aria-label="Regímenes fiscales SAT"></div>
            </div>
          </div>
        </div>

        <div class="ob-callout ob-callout--kraft" style="margin-top: 14px;">
          <p class="ob-callout-title" style="color: var(--tinta);">¿Por qué pedimos estos datos?</p>
          <p style="margin: 0; color: var(--tinta-sec);">
            El proveedor de cobros <strong>Pey</strong> solicita tus datos tal como aparecen en tu Constancia de Situación Fiscal del SAT para habilitar tus códigos QR CoDi sin comisiones.
          </p>
        </div>

        <div class="ob-btn-row">
          <button type="submit" id="btn-save-fiscal" class="btn-primary" style="min-height: 48px;">
            Guardar datos fiscales
          </button>
          <a href="#vinculacion-pey" class="btn-outline" style="min-height: 48px; align-items: center; display: inline-flex;">
            Ir a vincular cuenta Pey →
          </a>
        </div>
      </form>
    </div>
  `;

  // Dropdown editorial Papel y Tinta para Régimen fiscal (estilo consistente con Giro del negocio)
  const regField = panel.querySelector("#regimen-field");
  const regHidden = panel.querySelector("#df-regimen");
  const regTrigger = panel.querySelector("#df-regimen-trigger");
  const regPanel = panel.querySelector("#df-regimen-panel");
  const regSearch = panel.querySelector("#df-regimen-search");
  const regList = panel.querySelector("#df-regimen-options");
  const regStatus = panel.querySelector("#df-regimen-status");
  let regVisible = [];
  let regActive = -1;

  function getRegimenOptions() {
    const allowed = REGIMENES_SAT.filter((r) => r.tipo === "ambas" || r.tipo === tipoPersona).map((r) => r.value);
    const currentVal = (regHidden?.value || "").trim();
    if (currentVal && !allowed.includes(currentVal)) {
      allowed.unshift(currentVal);
    }
    return allowed;
  }

  function highlightReg(idx) {
    regList.querySelector(".is-active")?.classList.remove("is-active");
    regActive = idx;
    const opt = regList.querySelector(`[data-reg-idx="${idx}"]`);
    if (!opt) {
      regSearch?.removeAttribute("aria-activedescendant");
      return;
    }
    opt.classList.add("is-active");
    regSearch?.setAttribute("aria-activedescendant", opt.id);
    opt.scrollIntoView({ block: "nearest" });
  }

  function renderRegOptions() {
    const query = normalizeSearch(regSearch?.value.trim() || "");
    const all = getRegimenOptions();
    regVisible = query ? all.filter((val) => normalizeSearch(val).includes(query)) : all;
    regList.replaceChildren();
    regList.scrollTop = 0;
    const currentVal = (regHidden?.value || "").trim();
    regVisible.forEach((val, idx) => {
      const opt = document.createElement("div");
      opt.id = `df-regimen-opt-${idx}`;
      opt.dataset.regIdx = String(idx);
      opt.setAttribute("role", "option");
      opt.setAttribute("aria-selected", String(val === currentVal));
      opt.textContent = val;
      regList.append(opt);
    });
    regStatus.textContent = regVisible.length ? "" : "Sin coincidencias en el catálogo del SAT.";
    highlightReg(-1);
  }

  function closeRegDropdown() {
    regPanel.hidden = true;
    regTrigger.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", handleRegOutside);
  }

  function handleRegOutside(ev) {
    if (regField && !regField.contains(ev.target)) closeRegDropdown();
  }

  function openRegDropdown() {
    regSearch.value = "";
    regPanel.hidden = false;
    regTrigger.setAttribute("aria-expanded", "true");
    document.addEventListener("pointerdown", handleRegOutside);
    renderRegOptions();
    regSearch.focus();
    const selIdx = regVisible.indexOf((regHidden?.value || "").trim());
    if (selIdx >= 0) highlightReg(selIdx);
    else regPanel.scrollIntoView({ block: "nearest" });
  }

  function selectRegimen(val) {
    regHidden.value = val;
    regTrigger.querySelector("span").textContent = val || "Selecciona tu régimen fiscal";
    regTrigger.classList.toggle("has-selection", Boolean(val));
    closeRegDropdown();
    regTrigger.focus();
  }

  regTrigger?.addEventListener("click", () => (regPanel.hidden ? openRegDropdown() : closeRegDropdown()));
  regTrigger?.addEventListener("keydown", (ev) => {
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      openRegDropdown();
      if (regActive < 0 && regVisible.length) {
        highlightReg(ev.key === "ArrowDown" ? 0 : regVisible.length - 1);
      }
    }
  });
  regSearch?.addEventListener("input", renderRegOptions);
  regSearch?.addEventListener("keydown", (ev) => {
    if (ev.isComposing) return;
    if (ev.key === "Enter") {
      ev.preventDefault();
      if (regVisible.length) selectRegimen(regVisible[Math.max(0, regActive)]);
    } else if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      if (regVisible.length) {
        highlightReg(
          ev.key === "ArrowDown"
            ? (regActive + 1) % regVisible.length
            : regActive <= 0
              ? regVisible.length - 1
              : regActive - 1
        );
      }
    }
  });
  regField?.addEventListener("keydown", (ev) => {
    if (!regPanel.hidden && ev.key === "Escape") {
      ev.preventDefault();
      closeRegDropdown();
      regTrigger.focus();
    }
  });
  regField?.addEventListener("focusout", (ev) => {
    if (ev.relatedTarget && !regField.contains(ev.relatedTarget)) closeRegDropdown();
  });
  regList?.addEventListener("mousedown", (ev) => ev.preventDefault());
  regList?.addEventListener("click", (ev) => {
    const opt = ev.target.closest("[data-reg-idx]");
    if (opt) selectRegimen(regVisible[Number(opt.dataset.regIdx)]);
  });

  // Cambio entre Persona física y Persona moral
  panel.querySelectorAll("[data-tipo]").forEach((btn) => {
    btn.addEventListener("click", () => {
      tipoPersona = btn.dataset.tipo;
      panel.querySelectorAll("[data-tipo]").forEach((b) =>
        b.classList.toggle("is-active", b.dataset.tipo === tipoPersona)
      );
      panel.querySelector("#df-nombre-lbl").textContent =
        tipoPersona === "moral" ? "Razón social *" : "Nombre legal completo *";
      panel.querySelector("#df-rfc-lbl").textContent =
        `RFC * (${tipoPersona === "moral" ? "12 caracteres" : "13 caracteres"})`;
      const currentVal = (regHidden?.value || "").trim();
      const match = REGIMENES_SAT.find((r) => r.value === currentVal);
      if (match && match.tipo !== "ambas" && match.tipo !== tipoPersona) {
        regHidden.value = "";
        regTrigger.querySelector("span").textContent = "Selecciona tu régimen fiscal";
        regTrigger.classList.remove("has-selection");
      }
      if (!regPanel.hidden) renderRegOptions();
    });
  });

  panel.querySelector("#form-datos-fiscales")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errBox = panel.querySelector("#fiscal-error");
    errBox.hidden = true;

    const nombre_legal = panel.querySelector("#df-nombre").value.trim();
    const rfc = panel.querySelector("#df-rfc").value.trim().toUpperCase();
    const codigo_postal = panel.querySelector("#df-cp").value.trim();
    const regimen_fiscal = panel.querySelector("#df-regimen").value.trim();

    if (nombre_legal.length < 2) {
      errBox.textContent = "Ingresa tu nombre legal o razón social.";
      errBox.hidden = false;
      return;
    }
    if (!/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(rfc)) {
      errBox.textContent = "El RFC debe tener 12 caracteres (persona moral) o 13 caracteres (persona física).";
      errBox.hidden = false;
      return;
    }

    const btn = panel.querySelector("#btn-save-fiscal");
    btn.disabled = true;
    btn.textContent = "Guardando…";
    try {
      await api.saveFiscal({
        tipo_persona: tipoPersona,
        nombre_legal,
        rfc,
        codigo_postal: codigo_postal || null,
        regimen_fiscal: regimen_fiscal || null,
      });
      showToast("Datos fiscales guardados", "ok");
      await renderDatosFiscalesTab(panel);
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
      showToast(err.message, "error");
      btn.disabled = false;
      btn.textContent = "Guardar datos fiscales";
    }
  });
}

async function renderSeguridadTab(panel) {
  let sessions = [];
  try {
    sessions = await api.listSessions();
  } catch (err) {
    panel.innerHTML = `<div class="ob-error">No se pudieron cargar tus sesiones: ${escapeHtml(err.message)}</div>`;
    return;
  }

  panel.innerHTML = `
    <div style="display: flex; flex-direction: column; gap: 18px;">
      <div class="panel-card">
        <h2 style="margin: 0 0 6px; font-family: var(--font-display); font-size: 20px;">Cambiar contraseña</h2>
        <p style="margin: 0 0 16px; font-size: 13.5px; color: var(--tinta-sec);">
          Mantén segura tu cuenta actualizando tu contraseña periódicamente.
        </p>

        <div id="sec-pw-error" class="ob-error" hidden></div>

        <form id="form-change-pw" novalidate>
          <div class="ob-grid-2">
            <div class="form-group ob-span-2">
              <label class="form-label" for="sec-cur-pw">Contraseña actual <span class="ob-required" aria-hidden="true">*</span></label>
              <div class="ob-pw-wrap">
                <input id="sec-cur-pw" class="input-field" type="password" required autocomplete="current-password" />
                <button type="button" class="ob-pw-toggle" data-toggle-pw="sec-cur-pw" aria-controls="sec-cur-pw" aria-label="Mostrar contraseña actual"><img src="./assets/oculto.png" width="21" height="21" alt="" /></button>
              </div>
            </div>
            <div class="form-group">
              <label class="form-label" for="sec-new-pw">Nueva contraseña <span class="ob-required" aria-hidden="true">*</span> (mín. 6)</label>
              <div class="ob-pw-wrap">
                <input id="sec-new-pw" class="input-field" type="password" required minlength="6" autocomplete="new-password" />
                <button type="button" class="ob-pw-toggle" data-toggle-pw="sec-new-pw" aria-controls="sec-new-pw" aria-label="Mostrar nueva contraseña"><img src="./assets/oculto.png" width="21" height="21" alt="" /></button>
              </div>
            </div>
            <div class="form-group">
              <label class="form-label" for="sec-new-pw2">Confirmar nueva contraseña <span class="ob-required" aria-hidden="true">*</span></label>
              <div class="ob-pw-wrap">
                <input id="sec-new-pw2" class="input-field" type="password" required minlength="6" autocomplete="new-password" />
                <button type="button" class="ob-pw-toggle" data-toggle-pw="sec-new-pw2" aria-controls="sec-new-pw2" aria-label="Mostrar confirmación de contraseña"><img src="./assets/oculto.png" width="21" height="21" alt="" /></button>
              </div>
            </div>
          </div>

          <div style="margin: 12px 0 16px;">
            <label class="ob-check-row">
              <input type="checkbox" id="sec-revoke-others" />
              <span>Cerrar todas mis otras sesiones abiertas en otros dispositivos</span>
            </label>
          </div>

          <button type="submit" id="btn-change-pw" class="btn-primary" style="min-height: 48px;">
            Actualizar contraseña
          </button>
        </form>
      </div>

      <div class="panel-card">
        <h2 style="margin: 0 0 6px; font-family: var(--font-display); font-size: 20px;">Sesiones activas</h2>
        <p style="margin: 0 0 14px; font-size: 13.5px; color: var(--tinta-sec);">
          Dispositivos donde tu cuenta de Amboolante tiene sesión abierta actualmente.
        </p>

        <div style="display: flex; flex-direction: column; gap: 10px;">
          ${
            sessions.length
              ? sessions
                  .map(
                    (s) => `
              <div class="ob-session-row">
                <div>
                  <strong style="display: block;">${escapeHtml(s.dispositivo || "Navegador web")}</strong>
                  <span style="display: block; font-size: 12px; color: var(--tinta-sec); font-family: var(--font-mono);">
                    Iniciada: ${escapeHtml(formatDateTime(s.creada_en))} · Expira: ${escapeHtml(formatDateTime(s.expira_en))}
                  </span>
                </div>
                ${
                  s.es_actual
                    ? `<span class="tag tag--ok">Sesión actual</span>`
                    : `<button type="button" class="btn-outline btn-xs" data-revoke-session="${s.id}">Revocar</button>`
                }
              </div>
            `
                  )
                  .join("")
              : `<p style="margin: 0; color: var(--tinta-sec);">No hay sesiones activas registradas.</p>`
          }
        </div>
      </div>
    </div>
  `;

  setupPasswordToggles(panel);

  panel.querySelector("#form-change-pw")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errBox = panel.querySelector("#sec-pw-error");
    errBox.hidden = true;

    const current_password = panel.querySelector("#sec-cur-pw").value;
    const new_password = panel.querySelector("#sec-new-pw").value;
    const new_password2 = panel.querySelector("#sec-new-pw2").value;
    const revoke_other_sessions = panel.querySelector("#sec-revoke-others").checked;

    if (!current_password || new_password.length < 6) {
      errBox.textContent = "Ingresa tu contraseña actual y una nueva de al menos 6 caracteres.";
      errBox.hidden = false;
      return;
    }
    if (new_password !== new_password2) {
      errBox.textContent = "La confirmación de la nueva contraseña no coincide.";
      errBox.hidden = false;
      return;
    }

    const btn = panel.querySelector("#btn-change-pw");
    btn.disabled = true;
    btn.textContent = "Actualizando…";
    try {
      await api.changePassword({ current_password, new_password, revoke_other_sessions });
      showToast("Contraseña actualizada correctamente", "ok");
      await renderSeguridadTab(panel);
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
      showToast(err.message, "error");
      btn.disabled = false;
      btn.textContent = "Actualizar contraseña";
    }
  });

  panel.querySelectorAll("[data-revoke-session]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.revokeSession;
      btn.disabled = true;
      btn.textContent = "Revocando…";
      try {
        await api.revokeSession(id);
        showToast("Sesión revocada", "ok");
        await renderSeguridadTab(panel);
      } catch (err) {
        showToast(err.message, "error");
        btn.disabled = false;
        btn.textContent = "Revocar";
      }
    });
  });
}
