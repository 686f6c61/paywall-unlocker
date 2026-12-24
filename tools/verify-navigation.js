/**
 * Verificación sintética y sin red de navegación interna, distintivo, contador,
 * saneado AMP, detección de portadas y subdominios (sin tocar servidores reales).
 *
 * Uso: node tools/verify-navigation.js
 */
const puppeteer = require('puppeteer-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const browserUtil = require('./browser');
const CHROME = browserUtil();
const EXT = process.env.EXT_DIR ? path.resolve(process.env.EXT_DIR) : path.resolve(__dirname, '..');

const ESPANOL = 'https://www.elespanol.com/__verify__';
const PAIS = 'https://www.elpais.com/__verify__';
const MUNDO = 'https://www.elmundo.es/__verify__';
const DEBATE = 'https://www.eldebate.com/__verify__';
const CINCODIAS = 'https://cincodias.elpais.com/__verify__';

const htmlPage = (title, body, head = '') =>
  `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${title}</title>${head}</head><body>${body}</body></html>`;

/** Artículo de EL ESPAÑOL cerrado, identificado con `data-step`. */
const story = (step) => htmlPage('artículo', `
  <div class="Story" data-user-access="false" data-step="${step}">
    <div class="article-body__content"><p class="paragraph">Primero.</p><p class="paragraph">Segundo.</p></div>
    <div class="content-not-granted-paywall"><p class="paragraph">Tercero.</p></div>
  </div>`);

const PORTADA = htmlPage('portada', '<main><a href="/">Titular</a></main>');

const PAIS_ARTICLE = htmlPage('artículo', `
  <article><h1>Titular real</h1><div data-dtm-region="articulo_cuerpo" class="a-paywall"><p>Uno.</p><p>Dos.</p></div></article>`);
const PAIS_OPEN_MAXHEIGHT = htmlPage('abierto', `
  <article><h1>Abierto</h1><div data-dtm-region="articulo_cuerpo" style="max-height: none"><p>Párrafo abierto uno.</p><p>Párrafo abierto dos.</p></div></article>`);
const PAIS_PORTADA = htmlPage('portada', '<main><a href="/">Titular portada</a></main>');

const MUNDO_OPINION = htmlPage('opinión', `
  <article>
    <h1>Columna de opinión</h1>
    <div class="ue-c-article__body">
      <p>Primer párrafo <span class="hidden-content">con parte oculta</span>.</p>
      <p>Segundo párrafo completo.</p>
      <p>Tercer párrafo completo.</p>
      <p>Cuarto párrafo completo.</p>
    </div>
    <aside class="related"><p>Noticia relacionada 1</p><p>Noticia relacionada 2</p></aside>
  </article>`);

const MUNDO_AMP_HOST = 'https://www.elmundo.es/__verify__/amp.html';
const MUNDO_HARD_AMP = htmlPage('muro duro', `
  <article>
    <h1>Noticia AMP</h1>
    <div class="ue-c-article__body"><p>Solo el primer párrafo.</p></div>
  </article>`,
  `<link rel="amphtml" href="${MUNDO_AMP_HOST}">`);

const MUNDO_AMP_DOC = `<!doctype html><html amp lang="es"><head><meta charset="utf-8"></head><body>
  <div class="content">
    <p onclick="window.__xss=1">Primer párrafo largo recuperado desde AMP para superar el umbral de longitud del cuerpo original.</p>
    <p>Segundo párrafo con <a href="javascript:alert(1)">enlace malicioso</a> y <a href="https://www.elmundo.es/ok">enlace válido</a>.</p>
    <figure>
      <svg><set attributeName="href" to="javascript:alert(2)"></set><script>window.__xss=2</script></svg>
      <form action="https://evil.example/steal"><input name="x"></form>
      <amp-img src="https://cdn.elmundo.es/img.jpg" srcset="https://cdn.elmundo.es/resize,w_400,h_300/a.jpg 400w, javascript:alert(3) 800w" alt="Foto"></amp-img>
    </figure>
  </div>
</body></html>`;

const MUNDO_BAD_AMP = htmlPage('amp externo', `
  <article>
    <h1>Noticia con AMP externo</h1>
    <div class="ue-c-article__body"><p>Corto.</p></div>
  </article>`,
  `<link rel="amphtml" href="https://evil.example/fake-amp.html">
   <script type="application/ld+json">${JSON.stringify({
     '@type': 'NewsArticle',
     articleBody: 'Texto legítimo desde JSON-LD con comparación x < 5 y z > 3 que no debe truncarse nunca al extraer texto plano.',
   })}</script>`);

const DEBATE_OPEN = htmlPage('debate', '<main><article><p>Artículo abierto.</p></article></main>');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let browser = null;
let profile = null;

const shutdown = async () => {
  if (browser) await browser.close().catch(() => {});
  if (profile) fs.rmSync(profile, { recursive: true, force: true });
};

const until = async (read, check, label) => {
  for (let i = 0; i < 60; i++) {
    const value = await read();
    if (check(value)) return value;
    await sleep(150);
  }
  assert.fail(`${label}: estado final ${JSON.stringify(await read())}`);
};

(async () => {
  const watchdog = setTimeout(() => {
    console.error('Tiempo agotado');
    shutdown().finally(() => process.exit(1));
  }, 120_000);
  watchdog.unref();

  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ee-nav-'));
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
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  let evilAmpRequested = false;
  const PAGES = new Map([
    [`${ESPANOL}/a.html`, story(1)],
    [`${ESPANOL}/portada.html`, PORTADA],
    [`${PAIS}/a.html`, PAIS_ARTICLE],
    [`${PAIS}/abierto.html`, PAIS_OPEN_MAXHEIGHT],
    [`${PAIS}/portada.html`, PAIS_PORTADA],
    [`${CINCODIAS}/a.html`, PAIS_ARTICLE],
    [`${MUNDO}/opinion.html`, MUNDO_OPINION],
    [`${MUNDO}/amp-article.html`, MUNDO_HARD_AMP],
    [MUNDO_AMP_HOST, MUNDO_AMP_DOC],
    [`${MUNDO}/bad-amp.html`, MUNDO_BAD_AMP],
    [`${DEBATE}/a.html`, DEBATE_OPEN],
  ]);

  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const cleanUrl = request.url().split('#')[0].split('?')[0];
    if (cleanUrl.includes('evil.example')) evilAmpRequested = true;
    const body = PAGES.get(cleanUrl);
    return body
      ? request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body })
      : request.abort();
  });

  const tabOf = async (part) => (await worker.evaluate(() => chrome.tabs.query({})))
    .find((t) => t.url?.includes(part))?.id;
  const statusOf = (tabId) => worker.evaluate((id) =>
    chrome.tabs.sendMessage(id, { type: 'status' }).catch(() => null), tabId);
  const badgeOf = (tabId) => worker.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId);
  const count = () => worker.evaluate(() => chrome.storage.local.get('unlockedCount'))
    .then((stored) => stored.unlockedCount ?? 0);
  const unlocked = (step) => page.waitForFunction((n) =>
    document.querySelector(`.Story[data-step="${n}"]`)?.getAttribute('data-user-access') === 'true', { timeout: 8000 }, step);

  // 1. Carga normal + navegación SPA + deduplicación de parámetros UTM.
  await page.goto(`${ESPANOL}/a.html?utm_source=twitter`, { waitUntil: 'domcontentloaded' });
  await unlocked(1);
  const tab = await tabOf('/__verify__/a.html');
  assert.ok(tab, 'La pestaña sintética debe existir');
  const first = await until(() => statusOf(tab), (s) => s?.paywall === true, 'artículo inicial');
  assert.equal(first.article, true);
  assert.equal(first.source, 'dom');
  assert.equal(await badgeOf(tab), 'ON');
  assert.equal(await until(count, (n) => n === 1, 'artículo inicial contado'), 1);

  // Abrir exactamente el mismo artículo con otro utm_source en una nueva carga no debe duplicar contador.
  await page.goto(`${ESPANOL}/a.html?utm_source=whatsapp`, { waitUntil: 'domcontentloaded' });
  await unlocked(1);
  await sleep(600);
  assert.equal(await count(), 1, 'Distintos parámetros utm en otra carga no deben recontar el artículo');

  // 2. Navegación interna que reutiliza el nodo.
  await page.evaluate((url) => history.pushState({}, '', url), `${ESPANOL}/b.html`);
  assert.equal(await until(count, (n) => n === 2, 'misma página, nueva ruta'), 2);
  await page.evaluate((url) => history.pushState({}, '', url), `${ESPANOL}/b.html?utm=correo`);
  await sleep(600);
  assert.equal(await count(), 2);

  // 3. Navegación interna con retraso del artículo.
  await page.evaluate((url) => {
    history.pushState({}, '', url);
    document.querySelector('.Story').remove();
  }, `${ESPANOL}/c.html`);
  await sleep(300);
  await page.evaluate((html) => {
    document.body.insertAdjacentHTML('afterbegin', html);
  }, story(2));
  await unlocked(2);
  await until(() => statusOf(tab), (s) => s?.article === true && s?.paywall === true, 'tras navegar');
  assert.equal(await badgeOf(tab), 'ON');
  assert.equal(await until(count, (n) => n === 3, 'artículo nuevo contado'), 3);

  // 4. Sustitución del contenedor sin cambiar de dirección (hidratación).
  await page.evaluate((html) => {
    document.querySelector('.Story').outerHTML = html;
  }, story(3));
  await unlocked(3);
  await sleep(600);
  assert.equal(await count(), 3);

  // 5. Navegación interna a la portada: sin artículo, distintivo apagado.
  await page.evaluate((url) => {
    history.pushState({}, '', url);
    document.querySelector('.Story').remove();
  }, `${ESPANOL}/portada.html`);
  await until(() => statusOf(tab), (s) => s?.article === false, 'en la portada');
  assert.equal(await badgeOf(tab), '');

  // 6. El País: artículo cerrado, portada con <main> (`article: false`) y abierto con `max-height: none`.
  await page.goto(`${PAIS}/a.html`, { waitUntil: 'domcontentloaded' });
  const paisTab = await tabOf('elpais.com');
  const paisArt = await until(() => statusOf(paisTab), (s) => s?.paywall === true, 'artículo de El País');
  assert.equal(paisArt.source, 'dom', 'Si solo quitó clase paywall sin JSON-LD debe indicar dom');
  assert.equal(await badgeOf(paisTab), 'ON');

  await page.goto(`${PAIS}/portada.html`, { waitUntil: 'domcontentloaded' });
  const paisHome = await until(() => statusOf(paisTab), (s) => s?.article === false, 'portada de El País');
  assert.equal(paisHome.article, false, 'La portada con <main> no debe detectarse como artículo');
  assert.equal(await badgeOf(paisTab), '');

  await page.goto(`${PAIS}/abierto.html`, { waitUntil: 'domcontentloaded' });
  await sleep(500);
  const paisOpen = await statusOf(paisTab);
  assert.equal(paisOpen.article, true);
  assert.equal(paisOpen.paywall, false, 'style="max-height: none" no debe marcar falso paywall');
  assert.equal(await badgeOf(paisTab), '');

  // 7. El Mundo opinión (`.hidden-content`): debe encender badge, reportar `dom` y excluir relacionados.
  await page.goto(`${MUNDO}/opinion.html`, { waitUntil: 'domcontentloaded' });
  const mundoTab = await tabOf('elmundo.es');
  const opinion = await until(() => statusOf(mundoTab), (s) => s?.paywall === true, 'opinión de El Mundo');
  assert.equal(opinion.source, 'dom');
  assert.equal(opinion.paragraphs, 4, 'No debe contar párrafos de noticias relacionadas fuera del cuerpo');
  assert.equal(await badgeOf(mundoTab), 'ON');

  // 8. El Mundo AMP: lista blanca de saneado (sin <svg>, <form>, onclick ni javascript: en href/srcset).
  await page.goto(`${MUNDO}/amp-article.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.documentElement.dataset.eeAmp === '1', { timeout: 8000 });
  const ampDom = await page.evaluate(() => {
    const body = document.querySelector('.ue-c-article__body');
    const img = body.querySelector('img');
    const links = [...body.querySelectorAll('a')].map((a) => ({ text: a.textContent, href: a.getAttribute('href') }));
    return {
      xss: window.__xss ?? null,
      svgs: body.querySelectorAll('svg, form, script, input').length,
      onclicks: body.querySelectorAll('[onclick]').length,
      srcset: img?.getAttribute('srcset') || '',
      links,
    };
  });
  assert.equal(ampDom.xss, null);
  assert.equal(ampDom.svgs, 0, 'El saneado por lista blanca debe eliminar svg/form/script/input');
  assert.equal(ampDom.onclicks, 0, 'No deben quedar atributos on*');
  assert.equal(ampDom.srcset, 'https://cdn.elmundo.es/resize,w_400,h_300/a.jpg 400w', 'Debe conservar URL CDN con comas y filtrar javascript:');
  assert.equal(ampDom.links.find((l) => l.text === 'enlace malicioso')?.href, null);
  assert.equal(ampDom.links.find((l) => l.text === 'enlace válido')?.href, 'https://www.elmundo.es/ok');

  // 9. AMP apuntando a dominio ajeno se ignora y se usa JSON-LD sin truncar `<` / `>`.
  await page.goto(`${MUNDO}/bad-amp.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.documentElement.dataset.eeJson === '1', { timeout: 8000 });
  const badAmpText = await page.evaluate(() => document.querySelector('.ue-c-article__body')?.textContent || '');
  assert.equal(evilAmpRequested, false, 'No debe hacer fetch a un link[rel=amphtml] de otro dominio');
  assert.match(badAmpText, /x < 5 y z > 3/, 'El texto plano con < y > no debe truncarse');

  // 10. Medio abierto (El Debate): no debe marcar `data-ee-unlocker` en el DOM.
  await page.goto(`${DEBATE}/a.html`, { waitUntil: 'domcontentloaded' });
  await sleep(400);
  const debateTab = await tabOf('eldebate.com');
  const debateAttr = await page.evaluate(() => document.documentElement.dataset.eeUnlocker ?? null);
  const debateStatus = await statusOf(debateTab);
  assert.equal(debateAttr, null, 'En un medio abierto la extensión no debe tocar el DOM');
  assert.equal(debateStatus.open, true);

  // 11. Cinco Días independiente de El País tanto en popup como en `disabledHosts`.
  await worker.evaluate(() => chrome.storage.local.set({ disabledHosts: ['elpais.com'] }));
  await page.goto(`${CINCODIAS}/a.html`, { waitUntil: 'domcontentloaded' });
  const cincoTab = await tabOf('cincodias.elpais.com');
  const cincoStatus = await until(() => statusOf(cincoTab), (s) => s?.enabled === true, 'Cinco Días independiente');
  assert.equal(cincoStatus.paywall, true, 'Desactivar elpais.com no debe apagar cincodias.elpais.com');

  const popup = await browser.newPage();
  await popup.evaluateOnNewDocument((url, id) => {
    chrome.tabs.query = async () => [{ id, url }];
    chrome.tabs.sendMessage = async () => ({ enabled: true, article: true, paywall: true, source: 'dom', paragraphs: 8 });
  }, `${CINCODIAS}/a.html`, cincoTab);
  await popup.goto(`chrome-extension://${extensionId}/src/core/popup.html`);
  await sleep(300);
  const popupName = await popup.evaluate(() => document.getElementById('site').textContent);
  assert.equal(popupName, 'Cinco Días', 'El popup debe reconocer Cinco Días en lugar de El País');
  await popup.close();

  assert.deepEqual(
    errors.filter((e) => /ee-|common\.js|elespanol\.js|elpais\.js|elmundo\.js|generic\.js/i.test(e)),
    [],
    'Sin errores propios'
  );

  console.log('\nNavegación, saneado, subdominios y regresiones correctos.');
  await shutdown();
})().catch(async (err) => {
  console.error('\nFallo:', err.message);
  await shutdown();
  process.exitCode = 1;
});
