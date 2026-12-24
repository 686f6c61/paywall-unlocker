/**
 * Verificación unificada de las cabeceras con JSON-LD usando fixtures locales.
 *
 * Sustituye a los siete scripts idénticos: sirve cada HTML real guardado en
 * `tools/fixtures/`, simula el truncado del muro + caja de suscripción y
 * comprueba la restitución, el distintivo, el contador, el titular y el
 * interruptor por dominio.
 *
 * Uso:
 *   node tools/verify-fixtures.js              # ejecuta los 7 medios en una sesión
 *   node tools/verify-fixtures.js elpais vogue # ejecuta solo los indicados
 */
const puppeteer = require('puppeteer-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const browserUtil = require('./browser');
const CHROME = browserUtil();
const EXT = process.env.EXT_DIR ? path.resolve(process.env.EXT_DIR) : path.resolve(__dirname, '..');
const SHOTS = fs.existsSync(path.join(EXT, 'tools')) ? path.join(EXT, 'tools') : __dirname;

const CASES = [
  {
    id: 'elpais',
    name: 'El País',
    host: 'elpais.com',
    url: 'https://elpais.com/economia/2026-11-27/los-diez-minutos-que-desenredaron-el-nudo-para-encumbrar-a-hernandez-de-cos-como-presidente-del-bce.html',
    fixture: 'elpais.html',
    selector: '[data-dtm-region="articulo_cuerpo"]',
    urlKey: 'los-diez-minutos',
  },
  {
    id: 'vogue',
    name: 'Vogue',
    host: 'vogue.es',
    url: 'https://www.vogue.es/articulos/psicodermatologia-eccemas-caida-capilar-rosacea-estres',
    fixture: 'vogue.html',
    selector: '.article-body__content',
    urlKey: 'psicodermatologia',
  },
  {
    id: 'hola',
    name: '¡Hola!',
    host: 'hola.com',
    url: 'https://www.hola.com/actualidad/20261127937309/quien-es-quien-vida-tamara-falco-familia-amigos-rostros-conocid',
    fixture: 'hola.html',
    selector: '.hm-article__body',
    urlKey: '20261127937309',
    expectJson: false,
  },
  {
    id: 'natgeo',
    name: 'National Geographic',
    host: 'nationalgeographic.com.es',
    url: 'https://www.nationalgeographic.com.es/ciencia/nasa-descubre-marte-extranas-hileras-que-parecen-bosques-medio-dunas-marcianas_29967',
    fixture: 'natgeo.html',
    selector: '.article-body',
    urlKey: '29967',
  },
  {
    id: 'lavanguardia',
    name: 'La Vanguardia',
    host: 'lavanguardia.com',
    url: 'https://www.lavanguardia.com/politica/20261128/11695705/feijoo-pide-apoyo-fuerte-gobernar-elecciones-29-n.html',
    fixture: 'lavanguardia.html',
    selector: '.article_content',
    urlKey: '11695705',
  },
  {
    id: 'elperiodico',
    name: 'El Periódico',
    host: 'elperiodico.com',
    url: 'https://www.elperiodico.com/es/economia/20261127/leo-messi-melia-hotel-baqueira-beret-136893923',
    fixture: 'elperiodico.html',
    selector: '.ft-helper-closenews-all',
    urlKey: '136893923',
  },
  {
    id: 'lanuevaespana',
    name: 'La Nueva España',
    host: 'lne.es',
    url: 'https://www.lne.es/opinion/2026/11/28/gigante-humilde-aldea-cinco-continentes-136948678.html',
    fixture: 'lanuevaespana.html',
    selector: '.ft-helper-closenews-all',
    urlKey: '136948678',
  },
  // Cabeceras Varias (plantilla nueva Poool: `.bbnx-body`).
  {
    id: 'diariodesevilla',
    name: 'Diario de Sevilla',
    host: 'diariodesevilla.es',
    url: 'https://www.diariodesevilla.es/sevilla/muere-joven-apunalado-avenida-letanias_0_2008811748.html',
    fixture: 'diariodesevilla.html',
    selector: '.bbnx-body',
    urlKey: '2008811748',
    minParagraphs: 1,
  },
  {
    id: 'malagahoy',
    name: 'Málaga Hoy',
    host: 'malagahoy.es',
    url: 'https://www.malagahoy.es/malaga/platos-preparados-gran-alternativa-nochebuena_0_2008808139.html',
    fixture: 'malagahoy.html',
    selector: '.bbnx-body',
    urlKey: '2008808139',
  },
  {
    id: 'diariodejerez',
    name: 'Diario de Jerez',
    host: 'diariodejerez.es',
    url: 'https://www.diariodejerez.es/jerez/museo-flamenco-proyecto-herzog-meuron-zoco-artesania_0_2008805824.html',
    fixture: 'diariodejerez.html',
    selector: '.bbnx-body',
    urlKey: '2008805824',
  },
  {
    id: 'huelvainformacion',
    name: 'Huelva Información',
    host: 'huelvainformacion.es',
    url: 'https://www.huelvainformacion.es/huelva/navidad-solidaridad-triplica-huelva-jamon-gambas-polvorones-comedores-la-cinta-matadero_0_2008808703.html',
    fixture: 'huelvainformacion.html',
    selector: '.bbnx-body',
    urlKey: '2008808703',
  },
  {
    id: 'granadahoy',
    name: 'Granada Hoy',
    host: 'granadahoy.com',
    url: 'https://www.granadahoy.com/granada/granada-pasar-tres-examenes-evaluacion-previos-capitalidad-cultural-2031_0_2008807798.html',
    fixture: 'granadahoy.html',
    selector: '.bbnx-body',
    urlKey: '2008807798',
  },
  {
    id: 'diariodealmeria',
    name: 'Diario de Almería',
    host: 'diariodealmeria.es',
    url: 'https://www.diariodealmeria.es/almeria/almeria-aprueba-credito-15-3_0_2008806079.html',
    fixture: 'diariodealmeria.html',
    selector: '.bbnx-body',
    urlKey: '2008806079',
  },
  // Cabeceras Varias (plantilla antigua, cuerpo `ft-text`).
  {
    id: 'diariodemallorca',
    name: 'Diario de Mallorca',
    host: 'diariodemallorca.es',
    url: 'https://www.diariodemallorca.es/palma/2026/12/23/cambios-restricciones-zona-bajas-emisiones-palma-2027-dvl-137788122.html',
    fixture: 'diariodemallorca.html',
    selector: '.ft-text',
    urlKey: '137788122',
    commonContainer: true,
    minParagraphs: 4,
  },
  // Vocento: muro visible con `.paywall` (pw-open); la oferta es `<ev-paywall>`.
  {
    id: 'elcomercio',
    name: 'El Comercio de Asturias',
    host: 'elcomercio.es',
    url: 'https://www.elcomercio.es/sociedad/claves-dia-asturias-presupuestos-tras-ceder-tome-20261223214417-nt.html',
    fixture: 'elcomercio.html',
    selector: '.v-d p.v-d-p',
    urlKey: 'claves-dia-asturias',
    vocento: true,
  },
  {
    id: 'lagacetadesalamanca',
    name: 'La Gaceta de Salamanca',
    host: 'lagacetadesalamanca.es',
    url: 'https://www.lagacetadesalamanca.es/salamanca/cesta-compra-dispara-navidad-cara-historia-20261223060000-nt.html',
    fixture: 'lagacetadesalamanca.html',
    selector: '.v-d p.v-d-p',
    urlKey: 'cesta-compra-dispara',
    vocento: true,
  },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let browser = null;
let profile = null;

const shutdown = async () => {
  if (browser) await browser.close().catch(() => {});
  if (profile) fs.rmSync(profile, { recursive: true, force: true });
};

/** Deja dos párrafos y añade la caja del muro. */
const simulateWall = (selector, vocento, common) => {
  window.addEventListener('load', () => {
    const body = document.querySelector(selector);
    if (!body) return;
    if (vocento) {
      // Vocento: el cuerpo ya trae los párrafos y el muro es `.paywall`/`ev-paywall`.
      // Se simula el estado cerrado con el bloque `.paywall[hidden]`.
      const box = document.createElement('div');
      box.className = 'paywall';
      box.hidden = true;
      box.textContent = 'Contenido exclusivo para suscriptores';
      box.style.height = '240px';
      body.after(box);
      setTimeout(() => window.dispatchEvent(new Event('pageshow')), 60);
      return;
    }
    // Si el selector marca párrafos sueltos (varios nodos hermanos, como
    // `.ft-text` en Diario de Mallorca), se truncan los que tengan esa clase.
    const paragraphs = common ? [...document.querySelectorAll(selector)] : [...body.querySelectorAll('p')];
    if (paragraphs.length <= 2) return;
    paragraphs.slice(2).forEach((p) => p.remove());
    if (!document.querySelector('.paywall')) {
      const box = document.createElement('div');
      box.className = 'paywall';
      box.textContent = 'Contenido exclusivo para suscriptores';
      box.style.height = '240px';
      body.after(box);
    }
    setTimeout(() => window.dispatchEvent(new Event('pageshow')), 60);
  }, { once: true, capture: true });
};

const runCase = async (worker, testCase, saveShot) => {
  const fixture = fs.readFileSync(path.join(__dirname, 'fixtures', testCase.fixture), 'utf8');
  await worker.evaluate(() => chrome.storage.local.set({ disabledHosts: [], unlockedCount: 0, countedUrls: [] }));

  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.evaluateOnNewDocument(simulateWall, testCase.selector, Boolean(testCase.vocento), Boolean(testCase.commonContainer));
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    if (request.url() === testCase.url) {
      return request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: fixture });
    }
    return request.abort();
  });

  await page.goto(testCase.url, { waitUntil: 'domcontentloaded' });
  const expectJson = testCase.expectJson !== false && !testCase.vocento;
  await page.waitForFunction(
    (needJson) => needJson
      ? document.documentElement.dataset.eeJson === '1'
      : document.querySelector('.paywall')?.getAttribute('data-ee-hidden') === '1' ||
        document.querySelector('.paywall')?.hidden === false,
    { timeout: 10000 },
    expectJson
  );
  await sleep(300);

  const state = await page.evaluate((selector, common) => {
    const visible = (el) => {
      const s = getComputedStyle(el);
      return s.display !== 'none' && el.getBoundingClientRect().height > 0;
    };
    // Cuerpo: si el selector marca párrafos sueltos (`.ft-text`, `.v-d p.v-d-p`),
    // se cuentan los propios nodos que coinciden.
    let body = document.querySelector(selector);
    if (body && common) {
      const first = body;
      const all = [...document.querySelectorAll(selector)];
      let node = first.parentElement;
      while (node && node !== document.body && !all.every((el) => node.contains(el))) node = node.parentElement;
      if (node && node !== document.body) body = node;
    }
    let paragraphs;
    if (body && body.matches('p')) {
      paragraphs = [...document.querySelectorAll(selector)];
    } else {
      paragraphs = [...(body?.querySelectorAll('p') || [])];
    }
    const box = document.querySelector('.paywall');
    return {
      total: paragraphs.length,
      visible: paragraphs.filter(visible).length,
      box: box ? visible(box) : false,
      json: document.documentElement.dataset.eeJson ?? null,
      title: document.querySelector('h1')?.textContent?.trim(),
    };
  }, testCase.selector, Boolean(testCase.commonContainer));

  const tabs = await worker.evaluate(() => chrome.tabs.query({}));
  const tab = tabs.find((t) => t.url?.includes(testCase.urlKey));
  const badge = tab ? await worker.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tab.id) : '';
  const stored = await worker.evaluate(() => chrome.storage.local.get(['unlockedCount']));

  console.log(testCase.name, JSON.stringify({ ...state, badge, count: stored.unlockedCount }));

  const minParagraphs = testCase.minParagraphs || (expectJson ? 6 : 1);
  assert.ok(state.total >= minParagraphs, `${testCase.name}: el cuerpo debe conservarse o reponerse (${state.total} < ${minParagraphs})`);
  assert.equal(state.visible, state.total, `${testCase.name}: todo el cuerpo debe verse`);
  if (!testCase.vocento) assert.equal(state.box, false, `${testCase.name}: la caja debe ocultarse`);
  if (testCase.vocento) assert.equal(state.box, true, `${testCase.name}: el bloque .paywall debe quedar visible`);
  if (expectJson) assert.equal(state.json, '1', `${testCase.name}: debe usarse el respaldo JSON-LD`);
  assert.ok(state.title, `${testCase.name}: el titular debe seguir presente`);
  assert.equal(badge, 'ON', `${testCase.name}: el distintivo debe indicar desbloqueo`);
  assert.ok(stored.unlockedCount >= 1, `${testCase.name}: el artículo debe contarse`);

  if (saveShot) {
    await page.evaluate((selector) => {
      const paragraphs = document.querySelectorAll(`${selector} p`);
      paragraphs[Math.min(5, paragraphs.length - 1)]?.scrollIntoView({ block: 'center' });
    }, testCase.selector);
    await sleep(200);
    await page.screenshot({ path: path.join(SHOTS, `verify-${testCase.id}.png`) });
  }

  // Interruptor: desactivado no repone.
  await worker.evaluate((host) => chrome.storage.local.set({ disabledHosts: [host] }), testCase.host);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await sleep(1200);
  const off = await page.evaluate((selector) => ({
    total: document.querySelectorAll(`${selector} p`).length,
    json: document.documentElement.dataset.eeJson ?? null,
  }), testCase.selector);
  assert.equal(off.json, null, `${testCase.name}: desactivado no debe reponer`);
  assert.ok(off.total <= 2, `${testCase.name}: desactivado debe conservar el cuerpo truncado`);
  assert.deepEqual(errors.filter((e) => /elpais\.js|cabeceras-varias\.js|vocento\.js|common\.js|ee-/.test(e)), [], `${testCase.name}: sin errores propios`);

  await page.close();
};

(async () => {
  const requested = process.argv.slice(2);
  const selected = requested.length
    ? CASES.filter((c) => requested.includes(c.id))
    : CASES;
  assert.ok(selected.length > 0, `Casos desconocidos: ${requested.join(', ')}. Válidos: ${CASES.map((c) => c.id).join(', ')}`);

  const watchdog = setTimeout(() => {
    console.error('Tiempo agotado');
    shutdown().finally(() => process.exit(1));
  }, 180_000);
  watchdog.unref();

  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'fixtures-verify-'));
  browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    userDataDir: profile,
    defaultViewport: { width: 1280, height: 900 },
    args: browserUtil.extensionArgs(EXT),
  });

  const swTarget = await browser.waitForTarget((t) => t.url().endsWith('/src/core/background.js'));
  const worker = await swTarget.worker();

  const saveShots = !process.env.CI;
  for (const testCase of selected) {
    await runCase(worker, testCase, saveShots);
  }

  console.log(`\nVerificación de fixtures correcta (${selected.length} medios).`);
  await shutdown();
})().catch(async (err) => {
  console.error('\nFallo:', err.message);
  await shutdown();
  process.exitCode = 1;
});
