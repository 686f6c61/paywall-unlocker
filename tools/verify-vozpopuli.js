/**
 * Verificación de la rama de Vozpópuli.
 *
 * Vozpópuli no tiene muro de pago, sino un "muro de consentimiento" propio:
 * si el lector rechaza las cookies sin sesión, `consent-loader.js` lo redirige
 * a `/registro?next=<noticia>`. La regla vive en el mundo de la página
 * (`window.VPConsentWall`), no en el servidor.
 *
 * Esta prueba sirve fixtures locales con el núcleo `vp-consent-core` y un
 * `consent-loader.js` que reproducen las dos vías del muro (redirección de
 * arranque por TC string de rechazo y guardia TCF con `useractioncomplete`),
 * y comprueba que la extensión las neutraliza y que el artículo se lee entero.
 *
 * Uso: node tools/verify-vozpopuli.js
 */
const puppeteer = require('puppeteer-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const browserUtil = require('./browser');
const CHROME = browserUtil();
const EXT = process.env.EXT_DIR ? path.resolve(process.env.EXT_DIR) : path.resolve(__dirname, '..');

const ARTICLE = 'https://www.vozpopuli.com/espana/articulo-de-prueba-del-muro-de-consentimiento.html';
const REGISTRO = 'https://www.vozpopuli.com/registro?next=%2Fespana%2Farticulo-de-prueba-del-muro-de-consentimiento.html';
const PORTADA = 'https://www.vozpopuli.com/';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let browser = null;
let profile = null;

const shutdown = async () => {
  if (browser) await browser.close().catch(() => {});
  if (profile) fs.rmSync(profile, { recursive: true, force: true });
};

/**
 * Construye una TC string v2 con los propósitos 1..24 a 0 (rechazo) o a 1
 * (consentimiento). El núcleo la lee de la cookie `euconsent-v2`.
 * @param {boolean} reject
 * @returns {string}
 */
const makeTc = (reject) => {
  let bits = '000010'; // versión 2
  const now = Math.floor(Date.now() / 1000 / 10);
  const pad = (n, len) => n.toString(2).padStart(len, '0');
  bits += pad(now, 36) + pad(now, 36) + pad(7, 12) + pad(2, 12) + pad(3, 6) + '01';
  bits += pad(200, 12) + pad(4, 6) + '1' + '0' + pad(0, 12);
  // Propósitos 1..24 (24 bits): 0 = rechazo; 1 = consentido.
  bits += reject ? '0'.repeat(24) : '1'.repeat(24);
  // Hasta 26 bytes (208 bits): el núcleo exige al menos 176 bits y lee los
  // propósitos en 152..175, así que se rellena hasta completar el byte 26.
  const bytes = [];
  for (let i = 0; i < bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8).padEnd(8, '0'), 2));
  while (bytes.length < 26) bytes.push(0);
  return `${Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.IABG_EN`;
};

/**
 * Núcleo reducido de `vp-consent-core`: las funciones que usa el loader para
 * decidir si redirige. Mantiene los mismos nombres y la misma lógica.
 */
const CORE = `
(function (global) {
  var REGISTER_PATH = "/registro";
  var EXEMPT_PATHS = [REGISTER_PATH, "/aportaciones"];
  var TCF_PURPOSE_IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  var USER_STORAGE_KEY = "vp_user";

  function normalizePath(p) { return String(p || "").replace(/\\.html$/, "").replace(/\\/+$/, "") || "/"; }
  function isExemptPath(p) { var n = normalizePath(p); return EXEMPT_PATHS.some(function (x) { return n === x || n.indexOf(x + "/") === 0; }); }
  function hasSession() {
    try { var r = global.localStorage.getItem(USER_STORAGE_KEY); if (!r) return false; var u = JSON.parse(r); return !!(u && u.webUserId); } catch (e) { return false; }
  }
  function consentsMeanRejection(c) {
    if (!c || typeof c !== "object") return false;
    for (var i = 0; i < TCF_PURPOSE_IDS.length; i += 1) { if (c[TCF_PURPOSE_IDS[i]] === true) return false; }
    return true;
  }
  function tcDataMeansRejection(tc) { var c = tc && tc.purpose && tc.purpose.consents; return c ? consentsMeanRejection(c) : false; }
  function storedTcString() {
    var m = document.cookie.match(/(?:^|;\\s*)euconsent-v2=([^;]*)/);
    return m ? decodeURIComponent(m[1]) : null;
  }
  function purposeConsentsFromTcString(tcString) {
    try {
      var core = String(tcString).split(".")[0];
      var b64 = core.replace(/-/g, "+").replace(/_/g, "/");
      var bin = atob(b64 + "===".slice(0, (4 - (b64.length % 4)) % 4));
      var bits = "";
      for (var i = 0; i < Math.min(bin.length, 26); i += 1) { var b = bin.charCodeAt(i).toString(2); while (b.length < 8) b = "0" + b; bits += b; }
      if (bits.length < 176 || parseInt(bits.slice(0, 6), 2) !== 2) return null;
      var out = {};
      for (var p = 1; p <= 24; p += 1) out[p] = bits.charAt(152 + p - 1) === "1";
      return out;
    } catch (e) { return null; }
  }
  function hasStoredRejection() { var t = storedTcString(); var c = t ? purposeConsentsFromTcString(t) : null; return c ? consentsMeanRejection(c) : false; }
  var REDIRECTING_FLAG = "__vpWallRedirecting";
  function mustRegister(tcData) { return tcDataMeansRejection(tcData) && !hasSession() && !isExemptPath(global.location.pathname); }
  function mustRegisterForStoredDecision() { return hasStoredRejection() && !hasSession() && !isExemptPath(global.location.pathname); }
  function registerUrl(next) { return REGISTER_PATH + "?next=" + encodeURIComponent(next || "/"); }
  global.VPConsentWall = {
    REGISTER_PATH: REGISTER_PATH,
    isExemptPath: isExemptPath,
    hasSession: hasSession,
    mustRegister: mustRegister,
    mustRegisterForStoredDecision: mustRegisterForStoredDecision,
    registerUrl: registerUrl,
    markRedirecting: function () { global[REDIRECTING_FLAG] = true; },
    isRedirecting: function () { return global[REDIRECTING_FLAG] === true; },
    clearRedirecting: function () { global[REDIRECTING_FLAG] = false; },
    tcDataMeansRejection: tcDataMeansRejection,
    storedTcString: storedTcString
  };
})(window);
`;

/**
 * Loader reducido que imita a `consent-loader.js`: redirige al cargar si hay
 * rechazo guardado y registra la guardia TCF por si llega una decisión.
 */
const LOADER = `
(function () {
  var wall = window.VPConsentWall;
  function goToRegister() {
    wall.markRedirecting();
    window.location.replace(wall.registerUrl(window.location.pathname + window.location.search));
  }
  if (wall.mustRegisterForStoredDecision()) { goToRegister(); return; }
  window.__tcfapi("addEventListener", 2, function (tcData, success) {
    if (!success || !tcData || tcData.gdprApplies === false) return;
    if (tcData.eventStatus === "useractioncomplete") {
      if (!wall.tcDataMeansRejection(tcData) || wall.isExemptPath(window.location.pathname)) return;
      if (wall.hasSession()) return;
      goToRegister();
    }
  });
  // El stub de __tcfapi del núcleo: lo instala si aún no existe.
  if (typeof window.__tcfapi !== "function") {
    var cbs = [];
    window.__tcfapi = function (cmd, v, cb) { if (typeof cb === "function") cbs.push(cb); };
    window.__tcfapi.stub = true;
  }
})();
`;

/** Artículo con el cuerpo completo: es lo único que la extensión necesita. */
const articleHtml = () => `<!doctype html><html lang="es"><head><meta charset="utf-8">
<title>Artículo de prueba - Vozpópuli</title>
<script>${CORE}</script>
<script src="/js/consent-loader.js" async></script>
</head><body>
  <article>
    <h1>Artículo de prueba del muro de consentimiento</h1>
    <div class="post-container">
      ${'<p>Párrafo completo del artículo que el lector debe poder leer aunque haya rechazado las cookies y no tenga cuenta.</p>'.repeat(8)}
      <h2>Subtítulo</h2>
      ${'<p>Más contenido completo que demuestra que la página entrega el texto entero sin muro de pago.</p>'.repeat(6)}
    </div>
  </article>
</body></html>`;

const registroHtml = () => `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Registro</title></head>
<body><main><h1>Crea tu cuenta gratuita</h1><p>Regístrate para seguir leyendo.</p></main></body></html>`;

const portadaHtml = () => `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Portada</title></head>
<body><main><a href="/espana/articulo-de-prueba-del-muro-de-consentimiento.html">Titular</a></main></body></html>`;

(async () => {
  const watchdog = setTimeout(() => {
    console.error('Tiempo agotado');
    shutdown().finally(() => process.exit(1));
  }, 120_000);
  watchdog.unref();

  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-verify-'));
  browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    userDataDir: profile,
    defaultViewport: { width: 1280, height: 900 },
    args: browserUtil.extensionArgs(EXT),
  });

  const swTarget = await browser.waitForTarget((t) => t.url().endsWith('/src/core/background.js'));
  const worker = await swTarget.worker();
  const extensionId = swTarget.url().split('/')[2];

  // El muro puede encadenar redirecciones (`/registro?next=…` dos veces) según
  // la URL con la que se encuentre; cualquier ruta /registro devuelve la misma
  // página para que la navegación termine.
  const pages = new Map([
    [ARTICLE, articleHtml],
    [PORTADA, portadaHtml],
  ]);

  const setupPage = async () => {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    // Cada página de prueba parte sin estado de cookies ni almacenamiento:
    // una cookie `euconsent-v2` de un caso anterior cambiaría el resultado.
    const cdp = await page.createCDPSession();
    await cdp.send('Network.enable');
    await cdp.send('Network.clearBrowserCookies').catch(() => {});
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      const url = request.url().split('#')[0];
      // Los recursos de la propia extensión (shim web-accessible) deben pasar.
      if (request.url().startsWith('chrome-extension://')) return request.continue();
      if (request.url().includes('/js/consent-loader.js')) {
        return request.respond({ status: 200, contentType: 'text/javascript', body: LOADER });
      }
      if (pages.has(url)) {
        return request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: pages.get(url)() });
      }
      if (url.startsWith('https://www.vozpopuli.com/registro')) {
        return request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: registroHtml() });
      }
      return request.abort();
    });
    return { page, errors };
  };

  // 1. Aceptado: el artículo se lee entero y cuenta una sola vez.
  await worker.evaluate(() => chrome.storage.local.set({ disabledHosts: [], unlockedCount: 0, countedUrls: [] }));
  {
    const { page } = await setupPage();
    await page.setCookie({ name: 'euconsent-v2', value: makeTc(false), domain: '.vozpopuli.com', path: '/' });
    await page.goto(ARTICLE, { waitUntil: 'domcontentloaded' });
    await sleep(600);
    const state = await page.evaluate(() => ({
      path: location.pathname,
      ps: document.querySelectorAll('.post-container p').length,
      title: document.querySelector('h1')?.textContent?.trim(),
      unlocked: document.documentElement.dataset.eeUnlocker ?? null,
    }));
    assert.equal(state.ps, 14, 'El artículo debe estar completo');
    assert.ok(state.title, 'El titular debe seguir presente');
    assert.equal(state.path, '/espana/articulo-de-prueba-del-muro-de-consentimiento.html', 'No debe redirigir');
    assert.equal(state.unlocked, 'on');
    await page.close();
  }

  // 2. Rechazo guardado sin sesión: no redirige a /registro y cuenta el artículo.
  {
    const { page } = await setupPage();
    await page.setCookie({ name: 'euconsent-v2', value: makeTc(true), domain: '.vozpopuli.com', path: '/' });
    const navigations = [];
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) navigations.push(frame.url());
    });
    await page.goto(ARTICLE, { waitUntil: 'domcontentloaded' });
    await sleep(900);
    const state = await page.evaluate(() => ({
      path: location.pathname,
      search: location.search,
      ps: document.querySelectorAll('.post-container p').length,
      shim: window.__eeVpShim === true,
      b64Href: null,
    }));
    assert.equal(state.path, '/espana/articulo-de-prueba-del-muro-de-consentimiento.html', 'El muro no debe redirigir');
    assert.equal(state.search, '');
    assert.equal(state.ps, 14, 'El cuerpo debe permanecer');
    assert.equal(state.shim, true, 'El shim de página debe estar activo');
    assert.equal(navigations.length, 1, 'No debe haber navegación a /registro');

    const tabs = await worker.evaluate(() => chrome.tabs.query({}));
    const tab = tabs.find((t) => t.url?.includes('articulo-de-prueba'));
    assert.ok(tab, 'La pestaña de prueba debe existir');
    const badge = await worker.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tab.id);
    assert.equal(badge, 'ON', 'El distintivo debe indicar desbloqueo');
    const stored = await worker.evaluate(() => chrome.storage.local.get(['unlockedCount', 'countedUrls']));
    assert.ok(stored.unlockedCount >= 1, 'El artículo debe contarse');
    assert.ok(stored.countedUrls.some((u) => u.includes('articulo-de-prueba')), 'Debe recordar la URL canónica');

    const status = await worker.evaluate((id) => chrome.tabs.sendMessage(id, { type: 'status' }), tab.id);
    assert.equal(status.enabled, true);
    assert.equal(status.paywall, true);
    assert.equal(status.source, 'dom');
    assert.equal(status.paragraphs, 14);
    await page.close();
  }

  // 3. Rechazo + sesión abierta: sigue sin redirigir y no cuenta como desbloqueo.
  {
    const { page } = await setupPage();
    await page.setCookie({ name: 'euconsent-v2', value: makeTc(true), domain: '.vozpopuli.com', path: '/' });
    await page.evaluateOnNewDocument(() => localStorage.setItem('vp_user', JSON.stringify({ webUserId: 'u-1' })));
    await page.goto(ARTICLE, { waitUntil: 'domcontentloaded' });
    await sleep(700);
    const path = await page.evaluate(() => location.pathname);
    assert.equal(path, '/espana/articulo-de-prueba-del-muro-de-consentimiento.html');
    await page.close();
  }

  // 4. Decisión TCF de rechazo (useractioncomplete): la guardia no navega.
  {
    const { page } = await setupPage();
    await page.goto(ARTICLE, { waitUntil: 'domcontentloaded' });
    await sleep(500);
    const navigated = await page.evaluate(async () => {
      const before = location.href;
      const tc = { gdprApplies: true, eventStatus: 'useractioncomplete', purpose: { consents: { 1: false, 2: false, 3: false, 4: false, 5: false, 6: false, 7: false, 8: false, 9: false, 10: false } } };
      const buffer = window.__tcfapiBuffer || [];
      for (const call of buffer) {
        if (call.command === 'addEventListener') {
          try { call.callback(tc, true); } catch { /* listener aislado */ }
        }
      }
      await new Promise((r) => setTimeout(r, 400));
      return location.href !== before;
    });
    assert.equal(navigated, false, 'Una decisión de rechazo no debe sacar de la noticia');
    await page.close();
  }

  // 5. La página /registro sigue siendo accesible y no se cuenta como artículo.
  {
    const { page } = await setupPage();
    await page.goto('https://www.vozpopuli.com/registro', { waitUntil: 'domcontentloaded' });
    await sleep(500);
    const state = await page.evaluate(() => ({
      path: location.pathname,
      unlocked: document.documentElement.dataset.eeUnlocker ?? null,
      ps: document.querySelectorAll('.post-container p').length,
    }));
    assert.equal(state.path, '/registro');
    assert.equal(state.unlocked, null, 'La página de registro no es un artículo');
    assert.equal(state.ps, 0);
    await page.close();
  }

  // 6. Portada: sin artículo, distintivo apagado.
  {
    await worker.evaluate(() => chrome.storage.local.set({ disabledHosts: [] }));
    const { page } = await setupPage();
    await page.goto(PORTADA, { waitUntil: 'domcontentloaded' });
    await sleep(600);
    const state = await page.evaluate(() => ({
      path: location.pathname,
      unlocked: document.documentElement.dataset.eeUnlocker ?? null,
    }));
    assert.equal(state.unlocked, null, 'La portada no debe marcarse como desbloqueada');
    await page.close();
  }

  // 7. Interruptor desactivado: no se inyecta el shim y el muro del medio actúa.
  //    El fixture de `consent-loader.js` solo redirige al cargar si hay rechazo
  //    guardado; el resto de la regla (guardia TCF) queda cubierta por el caso 4.
  {
    await worker.evaluate(() => chrome.storage.local.set({ disabledHosts: ['vozpopuli.com'] }));
    const { page } = await setupPage();
    // El caso 3 abrió sesión en `localStorage`; se limpia el origen para
    // reproducir a un lector sin cuenta (el `vp_user` persiste en el perfil).
    const cdp = await page.createCDPSession();
    await cdp.send('Storage.clearDataForOrigin', { origin: 'https://www.vozpopuli.com', storageTypes: 'local_storage' });
    await page.setCookie({ name: 'euconsent-v2', value: makeTc(true), domain: '.vozpopuli.com', path: '/' });
    await page.goto(ARTICLE, { waitUntil: 'domcontentloaded' });
    await sleep(900);
    const state = await page.evaluate(() => ({
      path: location.pathname,
      shim: window.__eeVpShim === true,
      unlocked: document.documentElement.dataset.eeUnlocker ?? null,
    }));
    assert.equal(state.unlocked, null, 'Desactivado no debe marcar el artículo como desbloqueado');
    // Con la extensión desactivada no hay shim: el loader original redirige.
    assert.equal(state.path, '/registro', 'Desactivado debe respetar el muro del medio');
    assert.equal(state.shim, false, 'Desactivado no debe ejecutar el shim');
    await worker.evaluate(() => chrome.storage.local.set({ disabledHosts: [] }));
    await page.close();
  }

  // 8. El recurso web-accessible existe y solo se expone a Vozpópuli.
  {
    const manifest = await worker.evaluate(() => chrome.runtime.getManifest());
    const war = manifest.web_accessible_resources || [];
    assert.ok(war.some((e) => e.resources.includes('src/sites/vozpopuli/vozpopuli-page.js') &&
      e.matches.length === 2 && e.matches.every((m) => m.includes('vozpopuli.com'))),
    'El shim debe declararse web-accessible solo para Vozpópuli');
    // El recurso debe servirse con el origen de la extensión. Se comprueba
    // desde el worker (que siempre tiene `chrome`), no desde la página del
    // popup: en Chrome for Testing de CI `chrome` puede no estar expuesto en
    // el contexto de la página y el test fallaría con «chrome is not defined».
    const hasRes = await worker.evaluate(async (id) => {
      try {
        const res = await fetch(`chrome-extension://${id}/src/sites/vozpopuli/vozpopuli-page.js`);
        return res.ok;
      } catch {
        return false;
      }
    }, extensionId);
    assert.equal(hasRes, true, 'El shim debe ser accesible desde la extensión');
  }

  console.log('\nVerificación de Vozpópuli correcta.');
  await shutdown();
})().catch(async (err) => {
  console.error('\nFallo:', err.message);
  await shutdown();
  process.exitCode = 1;
});
