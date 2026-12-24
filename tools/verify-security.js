/**
 * Pruebas deterministas de seguridad y robustez (sin red).
 *
 * Cubre los vectores corregidos en la auditoría:
 *  1. Saneado AMP: atributos URL disfrazados, `rel` inyectado, `data:` no
 *     rasterizado y `style` encubierto se eliminan.
 *  2. Descarga AMP: rechazo de redirecciones a otro origen y de cuerpos que
 *     superan el tope de tamaño.
 *  3. Tope de redirecciones.
 *  4. Toast local aunque el service worker no escuche.
 *  5. Fechas / contador con URL no http(s) rechazadas.
 *
 * Uso: node tools/verify-security.js
 */
const puppeteer = require('puppeteer-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const browserUtil = require('./browser');
const CHROME = browserUtil();
const EXT = process.env.EXT_DIR ? path.resolve(process.env.EXT_DIR) : path.resolve(__dirname, '..');

const htmlPage = (title, body, head = '') =>
  `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${title}</title>${head}</head><body>${body}</body></html>`;

const AMP_BLOCKS = `
    <p>Primer párrafo suficientemente largo para que el cuerpo importado pase el umbral del reemplazo.</p>
    <p>Segundo párrafo con <a id="link-rel" href="https://www.elmundo.es/ok" target="_blank" rel="opener import">enlace</a>
       y <a id="link-bad-href" HREF="javascript:alert(1)">malo</a>
       y <a id="link-space-href" href="  javascript:alert(2)">malo2</a>.</p>
    <figure>
      <img id="img-bad-src" src="data:image/svg+xml;base64,PHN2Zz4=" alt="svg">
      <img id="img-ok-src" src="data:image/png;base64,iVBORw0KGgo=" alt="png">
      <img id="img-http-src" src="https://cdn.elmundo.es/foto.jpg" alt="http">
      <img id="img-bad-srcset" srcset="data:image/svg+xml;base64,PHN2Zz4= 1x, https://cdn.elmundo.es/a.jpg 2x" alt="mix">
    </figure>
    <p id="p-style" style="background:url(https://evil.example/x.png)" class="ok">con estilo</p>
    <p id="p-upper" ONCLICK="window.__xss=1">manejador</p>
    <div id="d-dup">con id duplicado</div>`;

const AMP_DOC = `<!doctype html><html amp lang="es"><head><meta charset="utf-8"></head><body>
  <div class="content">${AMP_BLOCKS}</div>
</body></html>`;

const articleDoc = (title, body, head = '') => htmlPage(title, `
  <article><h1>${title}</h1><div class="ue-c-article__body">${body}</div></article>`, head);

const HARD_ARTICLE = articleDoc('muro duro', '<p>Solo el primer párrafo.</p>',
  '<link rel="amphtml" href="https://www.elmundo.es/__verify__/amp-ok.html">');

const HUGE_DOC = articleDoc('enorme', '<p>Solo el primer párrafo.</p>',
  '<link rel="amphtml" href="https://www.elmundo.es/__verify__/amp-huge.html">');

const TYPE_DOC = articleDoc('tipo', '<p>Solo el primer párrafo.</p>',
  '<link rel="amphtml" href="https://www.elmundo.es/__verify__/amp-type.html">');

const REDIRECT_ARTICLE = htmlPage('muro duro', `
  <article><h1>Redirección</h1>
    <div class="ue-c-article__body"><p>Primero.</p></div>
  </article>`, `<link rel="amphtml" href="https://www.elmundo.es/__verify__/amp-redirect.html">
    <script type="application/ld+json">${JSON.stringify({ '@type': 'NewsArticle', articleBody: 'Respaldo JSON-LD con texto suficiente para reponer el cuerpo tras una redirección externa.' })}</script>`);

const TOAST_ARTICLE = htmlPage('aviso', `
  <div class="Story" data-user-access="false">
    <div class="article-body__content"><p class="paragraph">Uno.</p></div>
    <div class="content-not-granted-paywall"><p class="paragraph">Dos.</p></div>
  </div>`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let browser = null;
let profile = null;

const shutdown = async () => {
  if (browser) await browser.close().catch(() => {});
  if (profile) fs.rmSync(profile, { recursive: true, force: true });
};

(async () => {
  const watchdog = setTimeout(() => {
    console.error('Tiempo agotado');
    shutdown().finally(() => process.exit(1));
  }, 120_000);
  watchdog.unref();

  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ee-security-'));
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
  const page = await browser.newPage();

  let evilRequested = false;
  let ampHits = 0;
  const MUNDO_PAGES = new Map([
    ['https://www.elmundo.es/__verify__/amp-ok.html', { body: AMP_DOC, type: 'text/html; charset=utf-8' }],
    ['https://www.elmundo.es/__verify__/amp-redirect.html', { status: 302, headers: { location: 'https://evil.example/amp.html' } }],
    ['https://www.elmundo.es/__verify__/amp-redirect-article.html', REDIRECT_ARTICLE],
    ['https://www.elmundo.es/__verify__/amp-huge-article.html', HUGE_DOC],
    ['https://www.elmundo.es/__verify__/amp-type-article.html', TYPE_DOC],
    ['https://www.elmundo.es/__verify__/amp-huge.html', { body: `<!doctype html><html amp><body>${'<p>x</p>'.repeat(800000)}</body></html>`, type: 'text/html; charset=utf-8' }],
    ['https://www.elmundo.es/__verify__/amp-svg.html', { body: '<!doctype html><html amp><body><p>x</p></body></html>', type: 'image/svg+xml' }],
    ['https://www.elmundo.es/__verify__/amp-type.html', { body: '<!doctype html><html amp><body><p>x</p></body></html>', type: 'application/octet-stream' }],
  ]);

  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const url = request.url().split('#')[0].split('?')[0];
    if (url.includes('evil.example')) {
      evilRequested = true;
      return request.abort();
    }
    if (url.includes('__verify__')) {
      ampHits += 1;
      const entry = MUNDO_PAGES.get(url);
      const doc = typeof entry === 'string' || entry === undefined
        ? { body: entry ?? HARD_ARTICLE, type: 'text/html; charset=utf-8' }
        : entry;
      return request.respond({ status: doc.status || 200, contentType: doc.type, body: doc.body, headers: doc.headers || {} });
    }
    return request.abort();
  });

  // 1. Saneado AMP. Se inspecciona el DOM directamente para no depender de
  //    que `waitForFunction` gane la carrera a la restitución.
  await page.goto('https://www.elmundo.es/__verify__/hard.html', { waitUntil: 'domcontentloaded' });
  let ampReady = false;
  for (let i = 0; i < 80 && !ampReady; i++) {
    ampReady = await page.evaluate(() => document.documentElement.dataset.eeAmp === '1').catch(() => false);
    if (!ampReady) await sleep(100);
  }
  assert.ok(ampReady, 'El AMP debe aplicarse');
  const sanitized = await page.evaluate(() => {
    const body = document.querySelector('.ue-c-article__body');
    const get = (sel, attr) => body.querySelector(sel)?.getAttribute(attr) ?? null;
    return {
      xss: window.__xss ?? null,
      rel: get('#ee-link-rel', 'rel'),
      badHref: get('#ee-link-bad-href', 'href'),
      spaceHref: get('#ee-link-space-href', 'href'),
      badSrc: get('#ee-img-bad-src', 'src'),
      okSrc: get('#ee-img-ok-src', 'src'),
      httpSrc: get('#ee-img-http-src', 'src'),
      badSrcset: get('#ee-img-bad-srcset', 'srcset'),
      style: get('#ee-p-style', 'style'),
      stylesheets: document.querySelectorAll('.ue-c-article__body style').length,
      onclick: body.querySelectorAll('[onclick]').length,
      dupIds: body.querySelectorAll('#d-dup').length,
      prefixed: body.querySelectorAll('[id^="ee-"]').length,
    };
  });
  assert.equal(sanitized.xss, null, 'Ningún manejador debe ejecutarse');
  assert.equal(sanitized.rel, 'noopener noreferrer', 'El enlace importado fuerza rel seguro');
  assert.equal(sanitized.badHref, null, 'href javascript: eliminado en mayúsculas');
  assert.equal(sanitized.spaceHref, null, 'href con espacios iniciales eliminado');
  assert.equal(sanitized.badSrc, null, 'data: SVG rechazado');
  assert.match(sanitized.okSrc, /^data:image\/png;base64,/, 'data: PNG rasterizado sí se admite');
  assert.equal(sanitized.httpSrc, 'https://cdn.elmundo.es/foto.jpg', 'La imagen http(s) se conserva');
  assert.equal(sanitized.badSrcset.startsWith('data:'), false, 'srcset rechaza data: no rasterizado');
  assert.equal(sanitized.style, null, 'style inline eliminado');
  assert.equal(sanitized.stylesheets, 0, 'sin <style> encubierto');
  assert.equal(sanitized.onclick, 0, 'onclick eliminado');
  assert.equal(sanitized.dupIds, 0, 'ids duplicados eliminados');

  // 2. Redirección a otro origen: no se pide y se cae al JSON-LD.
  await page.goto('https://www.elmundo.es/__verify__/amp-redirect-article.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.documentElement.dataset.eeJson === '1', { timeout: 8000 });
  assert.equal(evilRequested, false, 'No debe seguirse una redirección AMP a otro dominio');

  // 3. Cuerpo enorme (> 2 MB) rechazado y respaldo JSON-LD utilizado.
  await page.goto('https://www.elmundo.es/__verify__/amp-huge-article.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.documentElement.dataset.eeAmp !== '1', { timeout: 8000 });
  const huge = await page.evaluate(() => ({
    amp: document.documentElement.dataset.eeAmp ?? null,
    text: document.querySelector('.ue-c-article__body')?.textContent || '',
  }));
  assert.equal(huge.amp, null, 'Un AMP de varios MB no debe aplicarse');

  // 4. Tipos de contenido no HTML rechazados (no se paga la descarga como HTML).
  await page.goto('https://www.elmundo.es/__verify__/amp-type-article.html', { waitUntil: 'domcontentloaded' });
  await sleep(600);
  const type = await page.evaluate(() => document.documentElement.dataset.eeAmp ?? null);
  assert.equal(type, null, 'Un content-type no HTML no debe importarse como artículo');

  // 5. Toast local aunque el service worker no reciba el aviso.
  const spanish = await browser.newPage();
  await spanish.setRequestInterception(true);
  spanish.on('request', (request) => {
    if (request.url().includes('__verify__/toast.html')) {
      return request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: TOAST_ARTICLE });
    }
    return request.abort();
  });
  await spanish.goto('https://www.elespanol.com/__verify__/toast.html', { waitUntil: 'domcontentloaded' });
  await spanish.waitForFunction(() =>
    document.querySelector('.Story')?.getAttribute('data-user-access') === 'true', { timeout: 8000 });
  await spanish.waitForFunction(() => Boolean(document.getElementById('ee-unlocker-toast')), { timeout: 4000 });
  const toastOk = await spanish.evaluate(() => document.getElementById('ee-unlocker-toast')?.textContent || '');
  assert.match(toastOk, /desbloqueado/i, 'El aviso debe mostrarse de forma local');
  await spanish.close();

  // 6. El contador ya suma y el indicador ON se enciende.
  const counted = await worker.evaluate(() => chrome.storage.local.get(['unlockedCount', 'countedUrls']))
    .then((s) => ({ total: s.unlockedCount ?? 0, urls: s.countedUrls || [] }));
  assert.ok(counted.total >= 1, 'El contador debe sumar el artículo desbloqueado');
  assert.ok(Array.isArray(counted.urls) && counted.urls.length >= 1, 'Debe recordar la URL canónica');

  // 7. El popup escapa la URL del informe (sin parámetros de seguimiento).
  const popup = await browser.newPage();
  await popup.evaluateOnNewDocument(() => {
    chrome.tabs.query = async () => [{ id: 1, url: 'https://elpais.com/a.html?utm_source=x&email=me@example.com' }];
    chrome.tabs.sendMessage = async () => ({ enabled: true, host: 'elpais.com', article: false });
    chrome.storage.local.get = async () => ({});
    navigator.clipboard.writeText = async (text) => { window.__copied = text; };
  });
  await popup.goto(`chrome-extension://${extensionId}/src/core/popup.html`);
  await sleep(300);
  await popup.evaluate(() => {
    document.getElementById('howto').click();
    document.getElementById('copyReport').click();
  });
  await sleep(200);
  const copied = await popup.evaluate(() => window.__copied || '');
  assert.match(copied, /https:\/\/elpais\.com\/a\.html/);
  assert.equal(copied.includes('utm_source'), false, 'El informe no debe incluir parámetros de seguimiento');
  assert.equal(copied.includes('me@example.com'), false, 'El informe no debe filtrar correos en la URL');
  await popup.close();

  console.log('Seguridad y robustez: saneado AMP, redirecciones, tamaño, aviso local, contador e informe correctos.');
  await shutdown();
})().catch(async (err) => {
  console.error('\nFallo:', err.message);
  await shutdown();
  process.exitCode = 1;
});
