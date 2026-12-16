/**
 * Vista 13: Modal reutilizable "Detalle rápido del producto".
 * Diseñado para usarse desde Vender (agregar al carrito) y como vista previa desde Inventario.
 */

import { escapeHtml, formatMoney, formatQty } from "../api.js";
import { showToast } from "./toast.js";

const FALLBACK_COLORS = ["#7C4A1F", "#9E2257", "#1B3A7A", "#1E6B3A", "#C83E2B", "#C9821E"];

export function pickProductColor(product, categoryColor) {
  if (categoryColor) return categoryColor;
  const seed = Number(product.id || 0) + (product.nombre ? product.nombre.charCodeAt(0) : 0);
  return FALLBACK_COLORS[seed % FALLBACK_COLORS.length];
}

export function openProductQuickModal(product, options = {}) {
  const { categoryColor = null, onAdd = null } = options;
  const root = document.getElementById("modal-root");
  if (!root) return;

  const tracksStock = Boolean(product.controla_inventario);
  const stockNum = Number(product.existencia || 0);
  const maxQty = tracksStock ? Math.max(0, Math.floor(stockNum)) : 999;
  const outOfStock = tracksStock && maxQty <= 0;
  const unitPrice = Number(product.precio_venta || 0);
  const bg = pickProductColor(product, categoryColor);
  const initial = (product.nombre || "P").trim().charAt(0).toUpperCase();

  let qty = outOfStock ? 0 : 1;

  const availabilityText = !tracksStock
    ? "Sin control de existencias · siempre disponible"
    : outOfStock
      ? "Agotado · sin piezas disponibles"
      : `Disponible · quedan ${formatQty(stockNum)} ${escapeHtml(product.unidad_medida || "piezas")}`;

  root.innerHTML = `
    <div class="modal-backdrop" id="modal-quick-bg">
      <div class="modal-box modal-box--sm" role="dialog" aria-modal="true" aria-labelledby="quick-prod-title">
        <div class="modal-head">
          <div class="quick-detail-head" style="margin-bottom: 0;">
            <div class="quick-detail-avatar" style="background: ${bg};">
              ${
                product.imagen_url
                  ? `<img src="${escapeHtml(product.imagen_url)}" alt="${escapeHtml(product.nombre)}" />`
                  : escapeHtml(initial)
              }
            </div>
            <div>
              <h2 id="quick-prod-title">${escapeHtml(product.nombre)}</h2>
              <div class="quick-detail-price">${formatMoney(unitPrice)}</div>
              <div style="font-size: 12.5px; color: ${outOfStock ? "var(--terracota)" : "var(--nopal)"}; font-weight: 600;">
                ${availabilityText}
              </div>
            </div>
          </div>
          <button type="button" class="modal-close" data-close aria-label="Cerrar">×</button>
        </div>

        <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px;">
          ${product.codigo ? `<span class="sku-tag">SKU ${escapeHtml(product.codigo)}</span>` : ""}
          ${product.categoria_nombre ? `<span class="tag tag--muted">${escapeHtml(product.categoria_nombre)}</span>` : ""}
          <span class="tag tag--muted">Unidad: ${escapeHtml(product.unidad_medida || "pieza")}</span>
        </div>

        ${
          product.descripcion
            ? `<div style="margin-bottom: 14px;">
                <span class="form-label" style="display: block; margin-bottom: 4px;">Descripción</span>
                <p style="margin: 0; font-size: 13.5px; color: var(--tinta-sec);">${escapeHtml(product.descripcion)}</p>
              </div>`
            : ""
        }

        ${
          outOfStock
            ? `<div class="notice-bar notice-bar--danger" style="margin-bottom: 0;">
                <span>Este producto está agotado. Registra una entrada de mercancía en Inventario para venderlo.</span>
              </div>`
            : `
              <div class="form-group">
                <label class="form-label" for="quick-qty-input">Cantidad</label>
                <div class="stepper">
                  <button type="button" id="quick-qty-dec" class="stepper-btn" aria-label="Reducir">−</button>
                  <input id="quick-qty-input" class="input-field" type="number" min="1" max="${maxQty}" step="1" value="${qty}" />
                  <button type="button" id="quick-qty-inc" class="stepper-btn" aria-label="Aumentar">+</button>
                </div>
              </div>
              <button type="button" id="quick-add-btn" class="btn-primary" style="width: 100%; margin-top: 4px;">
                Agregar · ${formatMoney(unitPrice * qty)}
              </button>
            `
        }
      </div>
    </div>
  `;

  const close = () => {
    root.innerHTML = "";
  };
  root.querySelector("[data-close]")?.addEventListener("click", close);
  root.querySelector("#modal-quick-bg")?.addEventListener("click", (e) => {
    if (e.target.id === "modal-quick-bg") close();
  });

  if (outOfStock) return;

  const input = root.querySelector("#quick-qty-input");
  const addBtn = root.querySelector("#quick-add-btn");

  const syncQty = (next) => {
    qty = Math.max(1, Math.min(maxQty, Math.floor(Number(next) || 1)));
    input.value = String(qty);
    addBtn.textContent = `Agregar · ${formatMoney(unitPrice * qty)}`;
  };

  root.querySelector("#quick-qty-dec")?.addEventListener("click", () => syncQty(qty - 1));
  root.querySelector("#quick-qty-inc")?.addEventListener("click", () => syncQty(qty + 1));
  input?.addEventListener("input", () => syncQty(input.value));

  addBtn?.addEventListener("click", () => {
    if (typeof onAdd === "function") {
      onAdd(product, qty);
    } else {
      showToast(`Listo para cobrar: ${qty} × ${product.nombre} (${formatMoney(unitPrice * qty)})`, "ok");
    }
    close();
  });
}
