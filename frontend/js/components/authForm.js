export const authTop = `
      <div class="ob-register-top">
        <a href="#bienvenida" class="ob-back-link">← Inicio</a>
        <a href="#bienvenida" class="ob-brand-row">
          <img src="./assets/isotipo-ambulante.svg" alt="" class="ob-brand-icon" />
          <span class="ob-brand-word">AMBOOLANTE</span>
        </a>
      </div>
`;

export function authHeading(id, title) {
  return `
          <div class="ob-register-heading">
            <h1 id="${id}" class="ob-auth-title">${title}</h1>
            <a href="#bienvenida" class="ob-register-badge">
              <img src="./assets/logo-ambulante-arched.svg?v=amboolante" alt="Amboolante" width="260" height="274" />
            </a>
          </div>
  `;
}

export function setupPasswordToggles(container) {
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
}

export function authFieldError(field) {
  const value = field.value.trim();
  if (field.required && !value) return "Este campo debe llenarse.";
  if (field.type === "email" && (field.validity.typeMismatch ||
      !/^[^.\s@]+(?:\.[^.\s@]+)*@[^\s@]+\.[a-z]{2,}$/i.test(value))) {
    return "Ingresa un correo válido.";
  }
  return "";
}

export function setupValidation(form, fields, fieldError = authFieldError) {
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
    field.setAttribute("aria-describedby", [field.getAttribute("aria-describedby"), error.id].filter(Boolean).join(" "));
    if (field.type === "checkbox") field.closest("label").after(error);
    else field.closest(".form-group").append(error);
    field.addEventListener("blur", () => validate(field));
    field.addEventListener("input", () => {
      if (field.hasAttribute("aria-invalid")) validate(field);
    });
  });

  return validate;
}
