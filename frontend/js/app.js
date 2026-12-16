/**
 * Punto de entrada SPA de Ambulante (ES Modules nativos, sin bundlers).
 * Gestiona autenticación, conexión en vivo con Railway, notificaciones y enrutamiento por hash.
 */

import { api, escapeHtml, formatDateTime, getAuthToken } from "./api.js";
import { showToast } from "./components/toast.js";
import { renderBienvenidaView } from "./views/bienvenida.js";
import { renderRegistroView } from "./views/registro.js";
import { renderLoginView } from "./views/login.js";
import { renderRecuperarView } from "./views/recuperar.js";
import { renderMiComercioView } from "./views/mi-comercio.js";
import { renderVinculacionPeyView } from "./views/vinculacion-pey.js";
import { renderCobrosPagosView } from "./views/cobros-pagos.js";
import { renderInventarioView } from "./views/inventario.js";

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

const PUBLIC_ROUTES = new Set(["bienvenida", "registro", "login", "recuperar"]);

async function handleAuthSuccess(res, toastMessage) {
  appState.user = res.user;
  appState.business = res.business;
  appState.unreadNotifications = Number(res.unread_notifications || 0);
  renderOwnerSidebar();
  if (toastMessage) {
    showToast(toastMessage, "ok");
  }
  if (window.location.hash === "#inventario") {
    await renderCurrentRoute();
  } else {
    window.location.hash = "#inventario";
  }
}

async function handleDemoLogin() {
  try {
    const res = await api.loginDemo();
    await handleAuthSuccess(res, `Sesión demo activa · ${res.business?.nombre_comercial || "Antojitos La Esquina"}`);
  } catch (err) {
    showToast(err.message, "error");
    throw err;
  }
}

function refreshProfile(user, business) {
  if (user) appState.user = user;
  if (business) appState.business = business;
  renderOwnerSidebar();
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
        <strong>Mi comercio (05–06, 31)</strong>, <strong>Vinculación Pey (07a–07d)</strong>,
        <strong>Cobros y pagos (08–09b)</strong> e <strong>Inventario (10–16)</strong> conectados en vivo a PostgreSQL.
      </p>
      <div style="display: flex; justify-content: center; gap: 10px; flex-wrap: wrap;">
        <a href="#inventario" class="btn-primary">Ir a Inventario</a>
        <a href="#cobros-pagos" class="btn-outline">Ir a Cobros y pagos</a>
        <a href="#mi-comercio" class="btn-outline">Ir a Mi comercio</a>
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
    if (!items.length) {
      body.innerHTML = `<p style="color: var(--tinta-suave); margin: 0;">No tienes notificaciones todavía. Aquí verás cada pago CoDi confirmado.</p>`;
      return;
    }
    body.innerHTML = `
      <div style="display:flex; justify-content:flex-end; margin-bottom:10px;">
        <button type="button" id="btn-read-all-notifs" class="link-btn" style="font-size:12.5px;">Marcar todas como leídas</button>
      </div>
      <div style="display:flex; flex-direction:column; gap:8px;">
        ${items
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
      </div>
    `;
    body.querySelector("#btn-read-all-notifs")?.addEventListener("click", async () => {
      await api.markAllNotificationsRead();
      appState.unreadNotifications = 0;
      renderOwnerSidebar();
      close();
      showToast("Notificaciones marcadas como leídas", "ok");
    });
  } catch (err) {
    root.querySelector("#notif-body").textContent = err.message;
  }
}

async function renderCurrentRoute() {
  closeMobileMenu();
  const rawHash = (window.location.hash || "").replace(/^#/, "").replace(/^\//, "");
  const [routeBaseRaw, subRoute] = rawHash.split("/");
  const routeBase = routeBaseRaw || (appState.user ? "inventario" : "bienvenida");

  const ctx = {
    state: appState,
    refreshConnection,
    onAuthSuccess: handleAuthSuccess,
    onDemoLogin: handleDemoLogin,
    refreshProfile,
  };

  if (!appState.user) {
    document.body.classList.add("is-public-route");
    updateActiveNav("");
    if (routeBase === "registro") {
      renderRegistroView(els.main, ctx);
    } else if (routeBase === "login") {
      renderLoginView(els.main, ctx);
    } else if (routeBase === "recuperar") {
      renderRecuperarView(els.main, ctx);
    } else {
      renderBienvenidaView(els.main, ctx);
    }
    return;
  }

  document.body.classList.remove("is-public-route");

  if (PUBLIC_ROUTES.has(routeBase)) {
    window.location.hash = "#inventario";
    return;
  }

  updateActiveNav(routeBase);

  if (routeBase === "cobros-pagos") {
    await renderCobrosPagosView(els.main, ctx);
  } else if (routeBase === "vinculacion-pey") {
    updateActiveNav("cobros-pagos");
    await renderVinculacionPeyView(els.main, ctx, subRoute);
  } else if (routeBase === "inventario" || !routeBase) {
    const validSub = ["productos", "categorias", "movimientos"].includes(subRoute)
      ? subRoute
      : "productos";
    await renderInventarioView(els.main, ctx, validSub);
  } else if (routeBase === "mi-comercio") {
    await renderMiComercioView(els.main, ctx, subRoute || "perfil");
  } else if (routeBase === "datos-fiscales") {
    updateActiveNav("mi-comercio");
    await renderMiComercioView(els.main, ctx, "datos-fiscales");
  } else if (routeBase === "vender") {
    renderTeammateModuleNotice("Vender", "Punto de venta, carrito y cobro CoDi / Efectivo / Mixto (Vistas 17–23).");
  } else if (routeBase === "ventas") {
    renderTeammateModuleNotice("Ventas y corte de caja", "Panel del día, gráficas y corte de caja (Vistas 27–30).");
  } else if (routeBase === "historial") {
    renderTeammateModuleNotice("Historial", "Historial de ventas, recibos y transacciones CoDi (Vistas 24–26).");
  } else if (routeBase === "ayuda") {
    await renderCobrosPagosView(els.main, ctx);
  } else {
    updateActiveNav("inventario");
    await renderInventarioView(els.main, ctx, "productos");
  }
}

// Eventos globales
els.btnStatus?.addEventListener("click", async () => {
  await refreshConnection();
  showToast(
    appState.online
      ? `Servidor en línea (${appState.health?.database_backend || "ok"})`
      : "No se pudo contactar al servidor",
    appState.online ? "ok" : "error"
  );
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
    if (window.location.hash === "#bienvenida" || !window.location.hash) {
      await renderCurrentRoute();
    } else {
      window.location.hash = "#bienvenida";
    }
  } else {
    window.location.hash = "#login";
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
