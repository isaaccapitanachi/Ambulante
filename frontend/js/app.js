/**
 * Punto de entrada SPA de Ambulante (ES Modules nativos, sin bundlers).
 * Gestiona autenticación, conexión en vivo con Railway, notificaciones y enrutamiento por hash.
 */

import { api, escapeHtml, formatDateTime, getAuthToken } from "./api.js";
import { showToast } from "./components/toast.js";
import { renderBienvenidaView } from "./views/bienvenida.js";
import { presentationRoutes, renderPresentacionView } from "./views/presentacion.js";
import { renderRegistroView } from "./views/registro.js";
import { renderLoginView } from "./views/login.js";
import { renderRecuperarView } from "./views/recuperar.js";
import { renderMiComercioView } from "./views/mi-comercio.js";
import { renderVinculacionPeyView } from "./views/vinculacion-pey.js";
import { renderCobrosPagosView } from "./views/cobros-pagos.js?v=20261216";
import { renderHistorialView } from "./views/historial.js";
import { renderInventarioView } from "./views/inventario.js";
import { openConnectionModal, renderAyudaView } from "./views/utilidades.js";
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
  btnCloseMenu: document.getElementById("btn-close-menu"),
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
  const wasOpen = els.sidebar?.classList.contains("is-open");
  els.sidebar?.classList.remove("is-open");
  els.btnMenu?.setAttribute("aria-expanded", "false");
  if (els.backdrop) els.backdrop.hidden = true;
  if (wasOpen) els.btnMenu.focus({ preventScroll: true });
}

els.btnMenu?.addEventListener("click", () => {
  const open = els.sidebar.classList.toggle("is-open");
  els.btnMenu.setAttribute("aria-expanded", String(open));
  if (els.backdrop) els.backdrop.hidden = !open;
  if (open) els.btnCloseMenu.focus({ preventScroll: true });
});
els.btnCloseMenu.addEventListener("click", closeMobileMenu);
els.backdrop?.addEventListener("click", closeMobileMenu);
els.sidebar?.addEventListener("click", event => {
  if (event.target.closest("a[href]")) closeMobileMenu();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && els.sidebar.classList.contains("is-open")) {
    closeMobileMenu();
  }
});
window.matchMedia("(max-width: 820px)").addEventListener("change", event => {
  if (!event.matches) closeMobileMenu();
});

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

const PUBLIC_ROUTES = new Set([...presentationRoutes, "bienvenida", "registro", "login", "recuperar"]);
const panelTitle = document.title;

async function handleAuthSuccess(res, toastMessage, options = {}) {
  const { redirect = true } = options;
  appState.user = res.user;
  appState.business = res.business;
  appState.unreadNotifications = Number(res.unread_notifications || 0);
  renderOwnerSidebar();
  if (toastMessage) {
    showToast(toastMessage, "ok");
  }
  if (!redirect) {
    return;
  }
  if (window.location.hash === "#vender") {
    await renderCurrentRoute();
  } else {
    window.location.hash = "#vender";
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
  const modalRoot = document.getElementById("modal-root");
  if (modalRoot) modalRoot.innerHTML = "";
  if (document.activeElement && typeof document.activeElement.blur === "function") {
    document.activeElement.blur();
  }
  window.scrollTo(0, 0);
  const rawHash = (window.location.hash || "").replace(/^#/, "").replace(/^\//, "");
  const [routeBaseRaw, subRoute] = rawHash.split("/");
  const routeBase = routeBaseRaw || (appState.user ? "vender" : "inicio");

  const ctx = {
    state: appState,
    refreshConnection,
    onAuthSuccess: handleAuthSuccess,
    onDemoLogin: handleDemoLogin,
    refreshProfile,
  };

  const wantsDemo =
    routeBase === "demo" || new URLSearchParams(window.location.search).get("demo") === "1";

  const presentation = !appState.user && !wantsDemo && presentationRoutes.has(routeBase);
  document.body.classList.toggle("is-presentation", presentation);
  document.title = presentation ? "Amboolante | Tu puesto, tu futuro" : panelTitle;

  if (wantsDemo) {
    if (window.location.search.includes("demo=")) {
      const cleanUrl = `${window.location.pathname}#vender`;
      window.history.replaceState(null, "", cleanUrl);
    }
    if (appState.user && appState.user.correo === "maria.demo@ambulante.test") {
      window.location.hash = "#vender";
      return;
    }
    document.body.classList.add("is-public-route");
    els.main.innerHTML = `<div class="ob-auth-stage"><div class="ob-auth-card" style="text-align:center;"><p style="margin:0;">Iniciando sesión en la cuenta demo (Antojitos La Esquina)…</p></div></div>`;
    try {
      await handleDemoLogin();
    } catch {
      window.location.hash = "#login";
    }
    return;
  }

  if (!appState.user) {
    document.body.classList.add("is-public-route");
    updateActiveNav("");
    if (presentation) {
      renderPresentacionView(els.main, routeBase);
    } else if (routeBase === "registro") {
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
    window.location.hash = "#vender";
    return;
  }

  updateActiveNav(routeBase);

  if (routeBase === "cobros-pagos") {
    await renderCobrosPagosView(els.main, ctx);
  } else if (routeBase === "vinculacion-pey") {
    updateActiveNav("cobros-pagos");
    await renderVinculacionPeyView(els.main, ctx, subRoute);
  } else if (routeBase === "inventario") {
    const validSub = ["productos", "categorias", "movimientos"].includes(subRoute)
      ? subRoute
      : "productos";
    await renderInventarioView(els.main, ctx, validSub);
  } else if (routeBase === "mi-comercio") {
    await renderMiComercioView(els.main, ctx, subRoute || "perfil");
  } else if (routeBase === "datos-fiscales") {
    updateActiveNav("mi-comercio");
    await renderMiComercioView(els.main, ctx, "datos-fiscales");
  } else if (routeBase === "seguridad") {
    updateActiveNav("mi-comercio");
    await renderMiComercioView(els.main, ctx, "seguridad");
  } else if (routeBase === "vender" || !routeBase) {
    updateActiveNav("vender");
    await renderVenderView(els.main, ctx);
  } else if (routeBase === "ventas") {
    await renderVentasView(els.main, ctx);
  } else if (routeBase === "historial") {
    await renderHistorialView(els.main, ctx, subRoute === "transacciones" ? "transacciones" : "ventas");
  } else if (routeBase === "ayuda") {
    renderAyudaView(els.main, ctx);
  } else {
    updateActiveNav("vender");
    await renderVenderView(els.main, ctx);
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
  if (!getAuthToken() && presentationRoutes.has(location.hash.slice(1) || "inicio") &&
      new URLSearchParams(location.search).get("demo") !== "1") {
    await renderCurrentRoute();
    void refreshConnection();
    return;
  }
  await Promise.all([refreshConnection(), hydrateSession()]);
  await renderCurrentRoute();
})();
