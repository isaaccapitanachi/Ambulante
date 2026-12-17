export const presentationRoutes = new Set(["inicio", "beneficios", "pasos", "equipo"]);

export function renderPresentacionView(container, section) {
  if (!container.querySelector(".presentacion")) {
    container.innerHTML = `
    <div class="presentacion">
      <div class="trim"></div>
      <header>
        <nav class="wrap">
          <a href="#inicio">
            <img src="./assets/logo-ambulante-primary.svg?v=amboolante" alt="Amboolante">
          </a>
          <div>
            <a href="#beneficios">Beneficios</a>
            <a href="#pasos">Cómo funciona</a>
            <a href="#equipo">Equipo</a>
            <a class="btn btn-primary" href="#bienvenida">Comenzar →</a>
          </div>
        </nav>
      </header>
      <div id="inicio">
        <div class="hero-bg">
          <div class="wrap hero">
            <div>
              <p class="mono">★ HECHO PARA EL COMERCIO LOCAL</p>
              <h1>Tu puesto.<br>Tu negocio.<br><span class="red">Tu futuro.</span></h1>
              <p><strong>Vende a tu manera, cobra en digital y lleva las cuentas claras.</strong></p>
              <p>Una herramienta para comerciantes independientes y vendedores ambulantes. Administra tus productos, ventas y cobros desde un solo lugar.</p>
              <a class="btn btn-primary" href="#bienvenida">Comienza a vender →</a>
            </div>
            <div class="visual">
              <img class="seal" src="./assets/logo-ambulante-arched.svg?v=amboolante" alt="Insignia Amboolante">
              <div class="ticket">
                <div class="mono">N.º 001 · EJEMPLO DE VENTA</div>
                <p>2 tacos al pastor · 1 jamaica</p>
                <div class="amount">$57.00 MXN</div>
                <div class="mono" style="color:var(--nopal)">✓ EJEMPLO DE PAGO CONFIRMADO</div>
              </div>
            </div>
          </div>
        </div>
        <div class="band mono">★ COMERCIO LOCAL ◆ COBROS DIGITALES ◆ CUENTAS CLARAS ★</div>
        <section id="beneficios">
          <div class="wrap">
            <p class="mono">01 / HERRAMIENTAS PARA TU NEGOCIO</p>
            <h2>Todo lo que necesitas.</h2>
            <div class="cards">
              <article class="card">
                <div class="mono">N.º 01
                  <img src="./assets/icon-estrella-loteria.svg" width="22" alt="">
                </div>
                <div aria-hidden="true" style="font-size:38px;color:var(--talavera)">▦</div>
                <h3>El cobro</h3>
                <p>Cobros mediante QR CoDi, con integración Pey prevista.</p>
              </article>
              <article class="card">
                <div class="mono">N.º 02
                  <img src="./assets/icon-estrella-loteria.svg" width="22" alt="">
                </div>
                <div aria-hidden="true" style="font-size:38px;color:var(--talavera)">▤</div>
                <h3>La mercancía</h3>
                <p>Registra productos, precios de venta y existencias.</p>
              </article>
              <article class="card">
                <div class="mono">N.º 03
                  <img src="./assets/icon-estrella-loteria.svg" width="22" alt="">
                </div>
                <div aria-hidden="true" style="font-size:38px;color:var(--talavera)">▥</div>
                <h3>Las cuentas</h3>
                <p>Consulta ventas, ingresos y cortes de caja.</p>
              </article>
              <article class="card">
                <div class="mono">N.º 04
                  <img src="./assets/icon-estrella-loteria.svg" width="22" alt="">
                </div>
                <div aria-hidden="true" style="font-size:38px;color:var(--talavera)">＋</div>
                <h3>El cambio</h3>
                <p>Combina efectivo y pagos digitales en una venta.</p>
              </article>
              <article class="card">
                <div class="mono">N.º 05
                  <img src="./assets/icon-estrella-loteria.svg" width="22" alt="">
                </div>
                <div aria-hidden="true" style="font-size:38px;color:var(--talavera)">▯</div>
                <h3>El camino</h3>
                <p>Accede desde celular, tableta o computadora.</p>
              </article>
              <article class="card">
                <div class="mono">N.º 06
                  <img src="./assets/icon-estrella-loteria.svg" width="22" alt="">
                </div>
                <div aria-hidden="true" style="font-size:38px;color:var(--talavera)">↗</div>
                <h3>El progreso</h3>
                <p>Identifica tus productos más vendidos y alertas de stock.</p>
              </article>
            </div>
          </div>
        </section>
        <section class="steps" id="pasos">
          <div class="wrap">
            <p class="mono">02 / ASÍ DE SENCILLO</p>
            <h2>¡A darle, que es día de venta!</h2>
            <div class="cards">
              <div class="step">
                <p class="mono">01.</p>
                <h3>Registra tu negocio</h3>
                <p>Crea tu cuenta y configura tu comercio.</p>
              </div>
              <div class="step">
                <p class="mono">02.</p>
                <h3>Prepara tu puesto</h3>
                <p>Agrega productos, precios y existencias.</p>
              </div>
              <div class="step">
                <p class="mono">03.</p>
                <h3>Vende y cobra</h3>
                <p>Registra ventas y habilita cobros digitales cuando estén disponibles.</p>
              </div>
            </div>
          </div>
        </section>
        <section class="cta">
          <div class="wrap">
            <img class="star" src="./assets/icon-estrella-loteria.svg" alt="">
            <p class="mono">03 / NUESTRA RAZÓN DE SER</p>
            <h2>El comercio de siempre.<br>Las herramientas de hoy.</h2>
            <p>Acercamos la tecnología a quienes hacen posible el comercio local.</p>
            <a class="btn btn-primary" href="#bienvenida">Comenzar ahora →</a>
          </div>
        </section>
      </div>
      <div class="trim"></div>
      <footer id="equipo">
        <div class="wrap">
          <div class="foot">
            <div>
              <img src="./assets/logo-ambulante-stacked.svg?v=amboolante" alt="Amboolante">
              <p class="mono">DESARROLLADO POR</p>
              <h3 class="red">Equipo QRiosos</h3>
            </div>
            <div>
              <p class="mono">INTEGRANTES DEL EQUIPO</p>
              <ol class="names">
                <li>Víctor Isaac Alcántara Muñoz</li>
                <li>Daniel Arteaga González</li>
                <li>Jonathan Ulises Becerra Acosta</li>
                <li>Isaac Teutli Castillo</li>
                <li>Andrea Aidee Martínez Servín</li>
                <li>Emiliano Zúñiga Sifuentes</li>
              </ol>
            </div>
          </div>
          <div class="end mono">© 2026 AMBOOLANTE · EQUIPO QRIOSOS</div>
        </div>
      </footer>
    </div>`;
    const header = container.querySelector(".presentacion header");
    const updateMenuHeight = () => {
      header.parentElement.style.setProperty("--menu-height", header.offsetHeight + "px");
    };
    updateMenuHeight();
    new ResizeObserver(updateMenuHeight).observe(header);
  }
  if (section === "inicio") window.scrollTo(0, 0);
  else container.querySelector("#" + section)?.scrollIntoView();
}
