/**
 * Notificaciones toast editoriales (sin sombras, alto contraste sobre tinta).
 */

export function showToast(message, variant = "ink", durationMs = 3400) {
  const root = document.getElementById("toast-root");
  if (!root) return;

  const el = document.createElement("div");
  el.className = `toast toast--${variant}`;
  el.setAttribute("role", "status");
  el.textContent = message;
  root.appendChild(el);

  requestAnimationFrame(() => el.classList.add("is-visible"));

  window.setTimeout(() => {
    el.classList.remove("is-visible");
    window.setTimeout(() => el.remove(), 220);
  }, durationMs);
}
