/**
 * Punto de entrada SPA de Ambulante (ES Modules nativos, sin bundlers).
 * Gestiona autenticación, conexión en vivo con Railway, notificaciones y enrutamiento por hash.
 */

import { api, escapeHtml, formatDateTime, getAuthToken } from "./api.js";
import { DEMO_CREDENTIALS, getApiBaseUrl } from "./config.js";
import { showToast } from "./components/toast.js";
import { renderCobrosPagosView } from "./views/cobros-pagos.js";
import { renderHistorialView } from "./views/historial.js";
import { renderInventarioView } from "./views/inventario.js";
import { openConnectionModal, renderAyudaView, renderSeguridadView } from "./views/utilidades.js";
import { renderVenderView } from "./views/vender.js";
import { renderVentasView } from "./views/ventas.js";

const appState = {
  user: null,
  business: null,
  unreadNotifications: 0,
  online: false,
  health: null,
};

const els = {
  main: document.getElementById("app-main"),
  sidebar: document.getElementById("app-sidebar"),
  backdrop: document.getElementById("sidebar-backdrop"),
  btnMenu: document.getElementById("btn-mobile-menu"),
  btnStatus: document.getElementById("btn-connection-status"),
  statusLabel: document.getElementById("connection-label"),
  mobileDot: document.getElementById("mobile-status-dot"),
  btnNotif: document.getElementById("btn-notifications"),
  notifBadge: document.getElementById("notif-badge"),
  ownerAvatar: document.getElementById("owner-avatar"),
  ownerName: document.getElementById("owner-name"),
  ownerStore: document.getElementById("owner-store"),
  btnAuthAction: document.getElementById("btn-auth-action"),
};

function closeMobileMenu() {
  els.sidebar?.classList.remove("is-open");
  if (els.backdrop) els.backdrop.hidden = true;
}

els.btnMenu?.addEventListener("click", () => {
  const open = els.sidebar.classList.toggle("is-open");
  if (els.backdrop) els.backdrop.hidden = !open;
});
els.backdrop?.addEventListener("click", closeMobileMenu);

async function refreshConnection() {
  try {
    const h = await api.health();
    appState.online = h.status === "ok";
    appState.health = h;
    els.btnStatus.className = "status-chip status-chip--online";
    els.statusLabel.textContent = "Conectado";
    if (els.mobileDot) els.mobileDot.style.background = "var(--nopal)";
  } catch {
    appState.online = false;
    appState.health = null;
    els.btnStatus.className = "status-chip status-chip--offline";
    els.statusLabel.textContent = "Sin conexión";
    if (els.mobileDot) els.mobileDot.style.background = "var(--terracota)";
  }
}

function renderOwnerSidebar() {
  if (appState.user) {
    const initials = `${(appState.user.nombre || "A")[0]}${(appState.user.apellido_paterno || "M")[0]}`.toUpperCase();
    els.ownerAvatar.textContent = initials;
    els.ownerName.textContent = `${appState.user.nombre} ${appState.user.apellido_paterno || ""}`.trim();
    els.ownerStore.textContent = appState.business?.nombre_comercial || "Mi comercio";
    els.btnAuthAction.textContent = "Cerrar sesión";
  } else {
    els.ownerAvatar.textContent = "—";
    els.ownerName.textContent = "Sin sesión";
    els.ownerStore.textContent = "Inicia sesión para operar";
    els.btnAuthAction.textContent = "Iniciar sesión";
  }

  if (appState.unreadNotifications > 0) {
    els.notifBadge.textContent = appState.unreadNotifications > 9 ? "9+" : String(appState.unreadNotifications);
    els.notifBadge.hidden = false;
  } else {
    els.notifBadge.hidden = true;
  }
}

async function hydrateSession() {
  if (!getAuthToken()) {
    appState.user = null;
    appState.business = null;
    appState.unreadNotifications = 0;
    renderOwnerSidebar();
    return false;
  }
  try {
    const me = await api.me();
    appState.user = me.user;
    appState.business = me.business;
    appState.unreadNotifications = Number(me.unread_notifications || 0);
    renderOwnerSidebar();
    return true;
  } catch {
    appState.user = null;
    appState.business = null;
    appState.unreadNotifications = 0;
    renderOwnerSidebar();
    return false;
  }
}

function updateActiveNav(routeBase) {
  document.querySelectorAll("[data-route]").forEach((el) => {
    el.classList.toggle("is-active", el.dataset.route === routeBase);
  });
}

function renderAuthGate() {
  els.main.innerHTML = `
    <div style="max-width: 440px; margin: 28px auto;">
      <div class="panel-card" style="border-color: var(--tinta);">
        <div style="text-align: center; margin-bottom: 16px;">
          <img src="./assets/logo-ambulante-primary.svg" alt="Ambulante" style="height: 44px; width: auto;" />
          <h1 style="margin: 12px 0 4px; font-family: var(--font-display); font-size: 24px;">Inicia sesión en tu puesto</h1>
          <p style="margin: 0; font-size: 13.5px; color: var(--tinta-sec);">
            Conecta con el servidor en producción (${escapeHtml(getApiBaseUrl())}) para administrar tu inventario y cobros CoDi.
          </p>
        </div>

        <form id="form-quick-login">
          <div class="form-group">
            <label class="form-label" for="login-email">Correo electrónico</label>
            <input id="login-email" class="input-field" type="email" required value="${escapeHtml(DEMO_CREDENTIALS.correo)}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="login-pass">Contraseña</label>
            <input id="login-pass" class="input-field" type="password" required value="${escapeHtml(DEMO_CREDENTIALS.password)}" />
          </div>
          <button type="submit" class="btn-primary" style="width: 100%; margin-top: 4px;">Entrar</button>
        </form>

        <div style="border-top: 1px dashed var(--borde-suave); margin-top: 14px; padding-top: 12px; text-align: center;">
          <button type="button" id="btn-login-demo" class="btn-outline" style="width: 100%;">
            Acceso rápido Demo · Antojitos La Esquina
          </button>
        </div>
      </div>
    </div>
  `;

  const doLogin = async (correo, password) => {
    try {
      const res = await api.login(correo, password);
      appState.user = res.user;
      appState.business = res.business;
      appState.unreadNotifications = Number(res.unread_notifications || 0);
      renderOwnerSidebar();
      showToast(`Bienvenido, ${res.user.nombre}`, "ok");
      await renderCurrentRoute();
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  els.main.querySelector("#form-quick-login")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    await doLogin(
      els.main.querySelector("#login-email").value.trim(),
      els.main.querySelector("#login-pass").value
    );
  });

  els.main.querySelector("#btn-login-demo")?.addEventListener("click", () =>
    doLogin(DEMO_CREDENTIALS.correo, DEMO_CREDENTIALS.password)
  );
}

function renderTeammateModuleNotice(title, description) {
  els.main.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">${escapeHtml(title)}</h1>
        <p class="view-subtitle">${escapeHtml(description)}</p>
      </div>
    </div>
    <div class="empty-box">
      <h3>Módulo en integración con el equipo</h3>
      <p style="margin: 0 0 14px;">
        Esta pantalla se conecta con el resto del reparto del equipo. Ya puedes usar los módulos completos de
        <strong>Cobros y pagos (08–09b)</strong> e <strong>Inventario (10–16)</strong> conectados en vivo a PostgreSQL.
      </p>
      <div style="display: flex; justify-content: center; gap: 10px; flex-wrap: wrap;">
        <a href="#inventario" class="btn-primary">Ir a Inventario</a>
        <a href="#cobros-pagos" class="btn-outline">Ir a Cobros y pagos</a>
      </div>
    </div>
  `;
}

async function openNotificationsModal() {
  const root = document.getElementById("modal-root");
  if (!appState.user) {
    showToast("Inicia sesión para ver tus notificaciones.", "error");
    return;
  }
  root.innerHTML = `
    <div class="modal-backdrop" id="modal-notif-bg">
      <div class="modal-box modal-box--sm" role="dialog" aria-modal="true" aria-labelledby="notif-title">
        <div class="modal-head">
          <h2 id="notif-title">Notificaciones</h2>
          <button type="button" class="modal-close" data-close aria-label="Cerrar">×</button>
        </div>
        <div id="notif-body">Cargando notificaciones…</div>
      </div>
    </div>
  `;
  const close = () => {
    root.innerHTML = "";
  };
  root.querySelector("[data-close]")?.addEventListener("click", close);
  root.querySelector("#modal-notif-bg")?.addEventListener("click", (e) => {
    if (e.target.id === "modal-notif-bg") close();
  });

  try {
    const items = await api.listNotifications();
    const body = root.querySelector("#notif-body");
    let notifFilter = "todas";

    const renderNotifs = () => {
      const filtered = items.filter((n) => {
        if (notifFilter === "no_leidas") return !n.leida_en;
        if (notifFilter === "pagos") return (n.tipo || "").includes("pago");
        if (notifFilter === "inventario") return (n.tipo || "").includes("inventario") || (n.tipo || "").includes("stock");
        return true;
      });
      body.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
          <div class="filter-strip" style="margin:0;">
            <button type="button" class="filter-btn ${notifFilter === "todas" ? "is-active" : ""}" data-nf="todas" style="padding:4px 8px; font-size:12px;">Todas</button>
            <button type="button" class="filter-btn ${notifFilter === "no_leidas" ? "is-active" : ""}" data-nf="no_leidas" style="padding:4px 8px; font-size:12px;">No leídas</button>
            <button type="button" class="filter-btn ${notifFilter === "pagos" ? "is-active" : ""}" data-nf="pagos" style="padding:4px 8px; font-size:12px;">Pagos</button>
            <button type="button" class="filter-btn ${notifFilter === "inventario" ? "is-active" : ""}" data-nf="inventario" style="padding:4px 8px; font-size:12px;">Inventario</button>
          </div>
          ${items.length ? `<button type="button" id="btn-read-all-notifs" class="link-btn" style="font-size:12px;">Marcar todas leídas</button>` : ""}
        </div>
        ${
          filtered.length === 0
            ? `<p style="color: var(--tinta-suave); margin: 12px 0;">Sin notificaciones en esta categoría.</p>`
            : `<div style="display:flex; flex-direction:column; gap:8px;">
                ${filtered
                  .map(
                    (n) => `
                  <div style="padding:10px 12px; border:1px solid var(--borde-suave); border-radius:6px; background:${n.leida_en ? "var(--papel-base)" : "var(--nopal-tint)"};">
                    <strong style="display:block; font-size:13.5px;">${escapeHtml(n.titulo)}</strong>
                    <p style="margin:3px 0 4px; font-size:12.5px; color:var(--tinta-sec);">${escapeHtml(n.mensaje)}</p>
                    <small style="font-size:11px; color:var(--tinta-suave);">${escapeHtml(formatDateTime(n.creada_en))}</small>
                  </div>
                `
                  )
                  .join("")}
              </div>`
        }
      `;
      body.querySelectorAll("[data-nf]").forEach((b) => {
        b.addEventListener("click", () => {
          notifFilter = b.dataset.nf;
          renderNotifs();
        });
      });
      body.querySelector("#btn-read-all-notifs")?.addEventListener("click", async () => {
        await api.markAllNotificationsRead();
        appState.unreadNotifications = 0;
        renderOwnerSidebar();
        close();
        showToast("Notificaciones marcadas como leídas", "ok");
      });
    };
    renderNotifs();
  } catch (err) {
    root.querySelector("#notif-body").textContent = err.message;
  }
}

async function renderCurrentRoute() {
  closeMobileMenu();
  const rawHash = (window.location.hash || "#inventario").replace(/^#/, "");
  const [routeBase, subRoute] = rawHash.split("/");
  updateActiveNav(routeBase);

  if (!appState.user) {
    renderAuthGate();
    return;
  }

  const ctx = {
    state: appState,
    refreshConnection,
  };

  if (routeBase === "cobros-pagos") {
    await renderCobrosPagosView(els.main, ctx);
  } else if (routeBase === "inventario" || !routeBase) {
    const validSub = ["productos", "categorias", "movimientos"].includes(subRoute)
      ? subRoute
      : "productos";
    await renderInventarioView(els.main, ctx, validSub);
  } else if (routeBase === "vender") {
    await renderVenderView(els.main, ctx);
  } else if (routeBase === "ventas") {
    await renderVentasView(els.main, ctx);
  } else if (routeBase === "historial") {
    await renderHistorialView(els.main, ctx, subRoute === "transacciones" ? "transacciones" : "ventas");
  } else if (routeBase === "seguridad") {
    await renderSeguridadView(els.main);
  } else if (routeBase === "mi-comercio") {
    await renderSeguridadView(els.main);
  } else if (routeBase === "ayuda") {
    renderAyudaView(els.main, ctx);
  } else {
    await renderInventarioView(els.main, ctx, "productos");
  }
}

// Eventos globales
els.btnStatus?.addEventListener("click", () => {
  openConnectionModal({ refreshConnection });
});

els.btnNotif?.addEventListener("click", openNotificationsModal);

els.btnAuthAction?.addEventListener("click", async () => {
  if (appState.user) {
    await api.logout();
    appState.user = null;
    appState.business = null;
    appState.unreadNotifications = 0;
    renderOwnerSidebar();
    showToast("Sesión cerrada");
    renderAuthGate();
  } else {
    renderAuthGate();
  }
});

window.addEventListener("hashchange", () => {
  renderCurrentRoute();
});

// Arranque
(async function init() {
  await Promise.all([refreshConnection(), hydrateSession()]);
  await renderCurrentRoute();
})();
