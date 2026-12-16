/**
 * Cliente HTTP nativo (ES Modules) para Ambulante API (Railway + PostgreSQL).
 */

import { DEMO_CREDENTIALS, STORAGE_KEYS, getApiBaseUrl } from "./config.js";

export class ApiError extends Error {
  constructor(message, status, payload = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
  }
}

export function getAuthToken() {
  return localStorage.getItem(STORAGE_KEYS.token) || "";
}

export function setAuthToken(token) {
  if (token) {
    localStorage.setItem(STORAGE_KEYS.token, token);
  } else {
    localStorage.removeItem(STORAGE_KEYS.token);
  }
}

export async function apiRequest(path, options = {}) {
  const { method = "GET", body, auth = true, headers = {}, signal } = options;
  const reqHeaders = { Accept: "application/json", ...headers };

  if (auth) {
    const token = getAuthToken();
    if (token) {
      reqHeaders.Authorization = `Bearer ${token}`;
    }
  }

  let fetchBody;
  if (body !== undefined) {
    reqHeaders["Content-Type"] = "application/json";
    fetchBody = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, {
      method,
      headers: reqHeaders,
      body: fetchBody,
      signal,
    });
  } catch (err) {
    throw new ApiError("No se pudo conectar con el servidor de Ambulante.", 0, err);
  }

  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await response.json().catch(() => null)
    : await response.text().catch(() => "");

  if (!response.ok) {
    const detail =
      (data && typeof data === "object" && (data.detail || data.message)) ||
      `Error HTTP ${response.status}`;
    const message = Array.isArray(detail)
      ? detail.map((d) => d.msg || JSON.stringify(d)).join(" · ")
      : String(detail);
    throw new ApiError(message, response.status, data);
  }

  return data;
}

export const api = {
  // Sistema
  health: () => apiRequest("/health", { auth: false }),
  giros: () => apiRequest("/api/giros", { auth: false }),

  // Auth (Vistas 02a, 03, 04a, 04b, 31)
  register: async (payload) => {
    const res = await apiRequest("/api/auth/register", {
      method: "POST",
      auth: false,
      body: payload,
    });
    if (res && res.token) setAuthToken(res.token);
    return res;
  },
  login: async (correo, password) => {
    const res = await apiRequest("/api/auth/login", {
      method: "POST",
      auth: false,
      body: { correo, password, dispositivo: "Ambulante Web App" },
    });
    setAuthToken(res.token);
    return res;
  },
  loginDemo: () => api.login(DEMO_CREDENTIALS.correo, DEMO_CREDENTIALS.password),
  logout: async () => {
    try {
      await apiRequest("/api/auth/logout", { method: "POST" });
    } finally {
      setAuthToken("");
    }
  },
  me: () => apiRequest("/api/auth/me"),
  forgotPassword: (correo) =>
    apiRequest("/api/auth/forgot-password", {
      method: "POST",
      auth: false,
      body: { correo },
    }),
  resetPassword: (token, new_password) =>
    apiRequest("/api/auth/reset-password", {
      method: "POST",
      auth: false,
      body: { token, new_password },
    }),
  changePassword: (payload) =>
    apiRequest("/api/auth/change-password", { method: "PUT", body: payload }),
  listSessions: () => apiRequest("/api/auth/sessions"),
  revokeSession: (sessionId) =>
    apiRequest(`/api/auth/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" }),

  // Perfil, Fiscales y Pagos (Vistas 05, 06, 07a–07d, 08, 09, 09b)
  getProfile: () => apiRequest("/api/business/profile"),
  updateProfile: (payload) => apiRequest("/api/business/profile", { method: "PUT", body: payload }),
  getPaymentSetup: () => apiRequest("/api/business/payment-setup"),
  getFiscal: () => apiRequest("/api/business/fiscal"),
  saveFiscal: (payload) => apiRequest("/api/business/fiscal", { method: "PUT", body: payload }),
  saveBankAccount: (payload) =>
    apiRequest("/api/business/payment-setup/bank-account", { method: "PUT", body: payload }),
  authorizePey: (payload) =>
    apiRequest("/api/business/payment-setup/authorize", { method: "POST", body: payload }),

  // Notificaciones
  listNotifications: () => apiRequest("/api/notifications"),
  markNotificationRead: (id) => apiRequest(`/api/notifications/${id}/read`, { method: "PATCH" }),
  markAllNotificationsRead: () => apiRequest("/api/notifications/read-all", { method: "POST" }),

  // Categorías (Vistas 14a, 14b)
  listCategories: (includeInactive = true) =>
    apiRequest(`/api/categories?include_inactive=${includeInactive ? "true" : "false"}`),
  createCategory: (payload) => apiRequest("/api/categories", { method: "POST", body: payload }),
  updateCategory: (id, payload) => apiRequest(`/api/categories/${id}`, { method: "PUT", body: payload }),
  toggleCategoryStatus: (id, activo) =>
    apiRequest(`/api/categories/${id}/status`, { method: "PATCH", body: { activo } }),

  // Productos e Inventario (Vistas 10, 11, 11b, 12, 13, 15, 16)
  listProducts: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiRequest(`/api/products${suffix}`);
  },
  getProduct: (id) => apiRequest(`/api/products/${id}`),
  createProduct: (payload) => apiRequest("/api/products", { method: "POST", body: payload }),
  updateProduct: (id, payload) => apiRequest(`/api/products/${id}`, { method: "PUT", body: payload }),
  toggleProductStatus: (id, activo) =>
    apiRequest(`/api/products/${id}/status`, { method: "PATCH", body: { activo } }),
  deleteProduct: (id) => apiRequest(`/api/products/${id}`, { method: "DELETE" }),
  recordMovement: (productId, payload) =>
    apiRequest(`/api/products/${productId}/movements`, { method: "POST", body: payload }),
  listMovements: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiRequest(`/api/inventory/movements${suffix}`);
  },
  inventorySummary: () => apiRequest("/api/inventory/summary"),

  // Ventas, Cobros CoDi, Jornadas y Reportes (Vistas 17-30)
  getCurrentShift: () => apiRequest("/api/shifts/current"),
  openShift: (payload) => apiRequest("/api/shifts/open", { method: "POST", body: payload }),
  previewCloseShift: () => apiRequest("/api/shifts/preview-close"),
  closeShift: (payload) => apiRequest("/api/shifts/close", { method: "POST", body: payload }),
  listShiftsHistory: (limit = 30) => apiRequest(`/api/shifts/history?limit=${limit}`),
  getCorteDetail: (corteId) => apiRequest(`/api/shifts/cortes/${corteId}`),

  createSale: (payload) => apiRequest("/api/sales", { method: "POST", body: payload }),
  listSales: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiRequest(`/api/sales${suffix}`);
  },
  getSale: (id) => apiRequest(`/api/sales/${id}`),
  cancelSale: (id) => apiRequest(`/api/sales/${id}/cancel`, { method: "POST" }),
  listTransactions: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiRequest(`/api/transactions${suffix}`);
  },
  getPayment: (paymentId) => apiRequest(`/api/payments/${paymentId}`, { auth: false }),
  getDailyReport: (fecha) =>
    apiRequest(fecha ? `/api/reports/daily?fecha=${encodeURIComponent(fecha)}` : "/api/reports/daily"),
  paymentEventsUrl: (paymentId) => `${getApiBaseUrl()}/api/payments/${encodeURIComponent(paymentId)}/events`,

  // Horarios (Vista 27)
  getSchedule: () => apiRequest("/api/business/schedule"),
  updateSchedule: (horarios) => apiRequest("/api/business/schedule", { method: "PUT", body: { horarios } }),
};

export function formatMoney(amount) {
  const num = Number(amount || 0);
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(num) ? num : 0);
}

export function formatQty(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return "0";
  return Number.isInteger(num) ? String(num) : num.toFixed(2).replace(/\.?0+$/, "");
}

export function formatDateTime(iso) {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("es-MX", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return String(iso);
  }
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
