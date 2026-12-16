import { api } from "../api.js";

const placeholder = "Selecciona el giro de tu negocio";
const loadError = "No pudimos cargar los giros comerciales. Intenta nuevamente";
const normalize = text => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const compare = new Intl.Collator("es", { sensitivity: "base" }).compare;

export function mountGiro(root) {
  root.innerHTML = `
    <label class="form-label" for="reg-giro">Giro del negocio <span class="ob-required" aria-hidden="true">*</span></label>
    <button type="button" id="reg-giro" class="input-field giro-trigger"
      aria-haspopup="listbox" aria-expanded="false" aria-controls="giro-options"
      aria-describedby="giro-error">${placeholder}</button>
    <div class="giro-panel" hidden>
      <input type="search" class="input-field" role="combobox" aria-expanded="true"
        aria-label="Buscar giro del negocio" aria-controls="giro-options" aria-autocomplete="list"
        autocomplete="off" placeholder="Buscar giro del negocio..." />
      <div class="giro-status" role="status"></div>
      <button type="button" class="ob-link-blue giro-retry" hidden>Reintentar</button>
      <div id="giro-options" role="listbox" aria-label="Giros comerciales"></div>
    </div>
    <span class="ob-field-error" id="giro-error" role="alert"></span>
    <div class="giro-custom" hidden>
      <label class="form-label" for="reg-otro">Especifica el giro de tu negocio <span class="ob-required" aria-hidden="true">*</span></label>
      <input class="input-field" id="reg-otro" placeholder="Escribe el giro de tu negocio"
        aria-describedby="otro-error" disabled />
      <span class="ob-field-error" id="otro-error" role="alert"></span>
    </div>`;

  const find = selector => root.querySelector(selector);
  const trigger = find("#reg-giro");
  const panel = find(".giro-panel");
  const search = find("input[type=search]");
  const list = find("#giro-options");
  const status = find(".giro-status");
  const retry = find(".giro-retry");
  const custom = find("#reg-otro");
  let selected = null;
  let catalog = null;
  let visible = [];
  let active = -1;

  function highlight(index) {
    list.querySelector(".is-active")?.classList.remove("is-active");
    active = index;
    const option = list.querySelector(`[data-index="${index}"]`);
    if (!option) {
      search.removeAttribute("aria-activedescendant");
      return;
    }
    option.classList.add("is-active");
    search.setAttribute("aria-activedescendant", option.id);
    option.scrollIntoView({ block: "nearest" });
  }

  function render() {
    if (!catalog) return;
    const query = normalize(search.value.trim());
    visible = catalog.filter(item => item.es_otro || normalize(item.nombre).includes(query)
      || normalize(item.categoria).includes(query));
    list.replaceChildren();
    list.scrollTop = 0;
    let group;
    let category;
    visible.forEach((item, index) => {
      if (category !== item.categoria) {
        category = item.categoria;
        group = document.createElement("div");
        group.setAttribute("role", "group");
        group.setAttribute("aria-label", category);
        if (item.es_otro) group.className = "giro-other";
        const title = document.createElement("strong");
        title.textContent = category;
        group.append(title);
        list.append(group);
      }
      const option = document.createElement("div");
      option.id = `giro-option-${index}`;
      option.dataset.index = index;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", String(item === selected));
      option.textContent = item.nombre;
      group.append(option);
    });
    status.textContent = visible.some(item => !item.es_otro) ? "" :
      "No encontramos coincidencias. Puedes especificar el giro de tu negocio.";
    highlight(-1);
  }

  async function load() {
    retry.hidden = true;
    status.textContent = "Cargando giros…";
    try {
      // Durante el despliegue, solo la API anterior (404) usa la exportación
      // de PostgreSQL. Nunca enviar IDs de otra base ni ocultar fallos de red.
      const rows = await api.giros().catch(async error => {
        if (error.status !== 404) throw error;
        const response = await fetch(new URL("../../giros-legacy.json", import.meta.url));
        if (!response.ok) throw error;
        return response.json();
      });
      if (!Array.isArray(rows) || !rows.length) throw new Error();
      catalog = rows.sort((a, b) => Number(a.es_otro) - Number(b.es_otro)
        || compare(a.categoria, b.categoria) || compare(a.nombre, b.nombre));
      render();
    } catch {
      catalog = null;
      status.textContent = loadError;
      retry.hidden = false;
    }
  }

  function close() {
    panel.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", outside);
  }

  function outside(event) {
    if (!root.contains(event.target)) close();
  }

  function open() {
    search.value = "";
    panel.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    document.addEventListener("pointerdown", outside);
    search.focus();
    render();
    if (selected) highlight(visible.indexOf(selected));
    else panel.scrollIntoView({ block: "nearest" });
  }

  function validate() {
    const description = custom.value.trim();
    const missing = !selected;
    const message = !selected?.es_otro ? "" : !description ? "Especifica el giro de tu negocio"
      : [...description].length > 100 ? "El giro del negocio no puede superar los 100 caracteres" : "";
    find("#giro-error").textContent = missing ? placeholder : "";
    find("#otro-error").textContent = message;
    trigger.setAttribute("aria-invalid", String(missing));
    custom.setAttribute("aria-invalid", String(Boolean(message)));
    return missing ? trigger : message ? custom : null;
  }

  function select(item) {
    if (!item) return;
    if (!item.es_otro) custom.value = "";
    else if (!selected?.es_otro || search.value.trim()) custom.value = search.value.trim();
    selected = item;
    trigger.textContent = item.nombre;
    trigger.classList.add("has-selection");
    custom.parentElement.hidden = !item.es_otro;
    custom.disabled = !item.es_otro;
    custom.required = item.es_otro;
    close();
    validate();
    (item.es_otro ? custom : trigger).focus();
  }

  trigger.addEventListener("click", () => panel.hidden ? open() : close());
  trigger.addEventListener("keydown", event => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      open();
      if (!selected) highlight(event.key === "ArrowDown" ? 0 : visible.length - 1);
    }
  });
  retry.addEventListener("click", () => { search.focus(); load(); });
  search.addEventListener("input", render);
  search.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      select(visible[Math.max(0, active)]);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (visible.length) highlight(event.key === "ArrowDown"
        ? (active + 1) % visible.length : active <= 0 ? visible.length - 1 : active - 1);
    }
  });
  root.addEventListener("keydown", event => {
    if (!panel.hidden && event.key === "Escape") {
      event.preventDefault();
      close();
      trigger.focus();
    }
  });
  root.addEventListener("focusout", event => {
    if (event.relatedTarget && !root.contains(event.relatedTarget)) close();
  });
  list.addEventListener("mousedown", event => event.preventDefault());
  list.addEventListener("click", event => {
    const option = event.target.closest("[data-index]");
    if (option) select(visible[option.dataset.index]);
  });
  custom.addEventListener("input", validate);
  custom.addEventListener("blur", () => { custom.value = custom.value.trim(); validate(); });
  load();

  return {
    validate,
    payload() {
      const description = selected.es_otro ? custom.value.trim() : null;
      if (!selected.id_giro) return { giro: description || selected.nombre };
      return { id_giro: selected.id_giro, otro_giro: description };
    },
  };
}
