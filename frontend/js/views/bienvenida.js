/**
 * Vista 01 · Bienvenida (#bienvenida)
 * Pantalla pública de entrada para comerciantes (propietario único, sin «tu equipo»).
 * Sigue la estética "Estampa de Mercado · FinTech de Papel y Tinta".
 */

const tickerItems = ["0% COMISIÓN", "INVENTARIO", "CORTE DE CAJA", "COBRA CON CODI"]
  .map(label => `<span>${label}</span><span class="ob-ticker-dot">•</span>`)
  .join("");

export function renderBienvenidaView(container, ctx) {
  container.innerHTML = `
    <section class="ob-welcome" aria-labelledby="welcome-heading">
      <div class="ob-ticker" aria-hidden="true">
        <div class="ob-ticker-track">
          <div class="ob-ticker-group">${tickerItems.repeat(3)}</div>
          <div class="ob-ticker-group">${tickerItems.repeat(3)}</div>
        </div>
      </div>

      <div class="ob-welcome-grid">
        <div>
          <a href="#inicio" class="ob-brand-row" aria-label="Amboolante, volver a la página principal">
            <img src="./assets/isotipo-ambulante.svg" alt="" class="ob-brand-icon" />
            <span class="ob-brand-word">AMBOOLANTE</span>
          </a>

          <h1 id="welcome-heading" class="ob-hero-title">
            Bienvenido,
            <span class="ob-hero-title-accent">vendedor.</span>
          </h1>

          <p class="ob-hero-sub">
            Tu puesto, tus ventas y tu inventario en un solo lugar: en el celular o en la compu.
            Cobra con CoDi sin terminal y sin comisiones bancarias.
          </p>

          <div class="ob-stats-strip" role="list" aria-label="Beneficios clave">
            <div class="ob-stat-cell ob-commission" role="listitem" aria-label="0% de comisión">
              <span class="ob-stat-num" aria-hidden="true">0%</span>
              <span class="ob-stat-lbl" aria-hidden="true">comisión</span>
            </div>
            <div class="ob-stat-cell" role="listitem">
              <span class="ob-stat-num">10 min</span>
              <span class="ob-stat-lbl">vida del QR</span>
            </div>
            <div class="ob-stat-cell" role="listitem">
              <span class="ob-stat-num">24/7</span>
              <span class="ob-stat-lbl">cobros CoDi</span>
            </div>
          </div>

          <div class="ob-hero-actions">
            <a href="#registro" class="btn-primary">Crear cuenta →</a>
            <a href="#login" class="btn-outline">Iniciar sesión</a>
          </div>

          <div style="margin-top: 14px;">
            <button type="button" id="btn-welcome-demo" class="ob-link-blue">
              Probar con cuenta demo (Antojitos La Esquina)
            </button>
          </div>
        </div>

        <div class="ob-preview-wrap" aria-label="Ejemplo visual de cobro CoDi">
          <div class="ob-preview-card">
            <div class="ob-preview-top" aria-hidden="true"></div>
            <div class="ob-preview-body">
              <div>
                <div class="ob-preview-label">Total a cobrar</div>
                <div class="ob-preview-amount">$75.50</div>
              </div>

              <div class="qr-quiet-zone" aria-label="Código QR CoDi ilustrativo">
                <svg width="164" height="164" viewBox="0 0 29 29" shape-rendering="crispEdges" role="img" aria-label="Vista previa de QR CoDi">
                  <rect width="29" height="29" fill="#FFFFFF" />
                  <!-- Patrones de posición (3 esquinas) -->
                  <path fill="#1A1715" d="M1,1h7v7h-7z M2,2v5h5v-5z M3,3h3v3h-3z M21,1h7v7h-7z M22,2v5h5v-5z M23,3h3v3h-3z M1,21h7v7h-7z M2,22v5h5v-5z M3,23h3v3h-3z" />
                  <!-- Módulos de datos ilustrativos -->
                  <path fill="#1A1715" d="M10,1h2v2h-2z M14,1h1v3h-1z M17,1h2v1h-2z M10,4h3v2h-3z M15,5h4v1h-4z M10,7h1v2h-1z M13,7h3v2h-3z M18,7h2v2h-2z M1,10h2v2h-2z M5,10h4v1h-4z M11,10h2v3h-2z M15,10h3v2h-3z M20,10h3v1h-3z M25,10h3v2h-3z M2,13h2v2h-2z M6,13h3v2h-3z M14,13h2v3h-2z M18,13h4v2h-4z M24,13h2v3h-2z M1,16h3v2h-3z M6,16h2v3h-2z M10,15h3v3h-3z M16,17h3v2h-3z M21,16h2v2h-2z M26,16h2v3h-2z M10,20h2v2h-2z M14,20h4v1h-4z M20,20h3v3h-3z M25,20h3v2h-3z M10,23h3v2h-3z M15,22h2v4h-2z M19,24h2v3h-2z M23,24h5v1h-5z M10,26h4v2h-4z M17,26h1v2h-1z M22,26h2v2h-2z M26,26h2v2h-2z" />
                </svg>
              </div>

              <div class="ob-preview-paid">✓ ¡Pagada! · 0% COMISIÓN</div>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;

  const commission = container.querySelector(".ob-commission");
  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const number = commission.querySelector(".ob-stat-num");
    let percent = 5;
    commission.classList.add("is-counting");
    number.textContent = "5%";
    const timer = setInterval(() => {
      if (!commission.isConnected) {
        clearInterval(timer);
        return;
      }
      number.textContent = `${--percent}%`;
      if (percent === 0) {
        clearInterval(timer);
        commission.classList.remove("is-counting");
      }
    }, 250);
  }

  container.querySelector("#btn-welcome-demo")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = "Conectando cuenta demo…";
    try {
      await ctx.onDemoLogin();
    } catch {
      btn.disabled = false;
      btn.textContent = "Probar con cuenta demo (Antojitos La Esquina)";
    }
  });
}
