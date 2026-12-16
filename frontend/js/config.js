/**
 * Configuración del frontend de Ambulante.
 * Apunta por defecto al backend desplegado en Railway (PostgreSQL + pey CoDi).
 */

export const DEFAULT_API_BASE_URL = "https://api-production-9af50de6.up.railway.app";

export const DEMO_CREDENTIALS = {
  correo: "maria.demo@ambulante.test",
  password: "Ambulante2026!",
};

export const STORAGE_KEYS = {
  apiUrl: "ambulante_api_url",
  token: "ambulante_auth_token",
  categoryColors: "ambulante_category_colors",
  cart: "ambulante_pos_cart",
};

export function getApiBaseUrl() {
  if (typeof window !== "undefined" && window.__AMBULANTE_API__) {
    return String(window.__AMBULANTE_API__).replace(/\/+$/, "");
  }
  const saved = localStorage.getItem(STORAGE_KEYS.apiUrl);
  return (saved || DEFAULT_API_BASE_URL).replace(/\/+$/, "");
}

export function setApiBaseUrl(url) {
  const clean = String(url || "").trim().replace(/\/+$/, "");
  if (clean) {
    localStorage.setItem(STORAGE_KEYS.apiUrl, clean);
  } else {
    localStorage.removeItem(STORAGE_KEYS.apiUrl);
  }
}
