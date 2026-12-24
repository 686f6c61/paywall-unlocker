/**
 * Verificación de las cabeceras de economía con fixtures.
 *
 * Tanto Expansión como El Economista bloquean el navegador de pruebas con
 * DataDome, así que se responde a la petición del artículo con una copia real
 * del HTML (incluye el JSON-LD completo). Se trunca el cuerpo y se añade una
 * caja para reproducir el muro.
 *
 * Uso: node tools/verify-economia.js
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
    name: 'Expansión',
    url: 'https://www.expansion.com/economia/2026/11/27/pensiones-subiran-3-5-2027-minimas-contributivas-14-2.html',
    fixture: 'expansion.html',
    body: '.ue-c-article__body',
    box: 'ue-c-paywall',
  },
  {
    name: 'El Economista',
    url: 'https://www.eleconomista.es/economia/noticias/14025525/11/26/la-airef-mejora-una-decima-sus-previsiones-hasta-el-26-en-2026-y-el-22-en-2027.html',
    fixture: 'eleconomista.html',
    body: '.Article__paragraphGroup:has(p)',
    box: 'paywall',
  },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let browser = null;
let profile = null;

const shutdown = async () => {
  if (browser) await browser.close().catch(() => {});
  if (profile) fs.rmSync(profile, { recursive: true, force: true });
};

/** Trunca el cuerpo y añade la caja. */
const simulate = (bodySelector, boxClass) => {
  const observer = new MutationObserver((_mutations, obs) => {
    const body = document.querySelector(bodySelector);
    if (!body || document.readyState === 'loading' || body.querySelectorAll('p').length < 5) return;
    obs.disconnect();
    [...body.querySelectorAll('p')].slice(2).forEach((p) => p.remove());
    const box = document.createElement('div');
    box.className = boxClass;
    box.textContent = 'Contenido exclusivo para suscriptores';
    box.style.height = '200px';
    body.after(box);
  });
  observer.observe(document, { childList: true, subtree: true });
};

(async () => {
  const watchdog = setTimeout(() => {
    console.error('Tiempo agotado');
    shutdown().finally(() => process.exit(1));
  }, 180_000);
  watchdog.unref();

  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'eco-verify-'));
  browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    userDataDir: profile,
    defaultViewport: { width: 1280, height: 900 },
    args: browserUtil.extensionArgs(EXT),
  });

  const swTarget = await browser.waitForTarget((t) => t.url().endsWith('/src/core/background.js'));
  const worker = await swTarget.worker();

  for (const testCase of CASES) {
    const fixture = fs.readFileSync(path.join(__dirname, 'fixtures', testCase.fixture), 'utf8');
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.evaluateOnNewDocument(simulate, testCase.body, testCase.box);
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      if (request.url() === testCase.url) {
        return request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: fixture });
      }
      return request.abort();
    });

    await page.goto(testCase.url, { waitUntil: 'domcontentloaded' });
    await sleep(3000);

    const state = await page.evaluate((selector) => {
      const visible = (el) => {
        const s = getComputedStyle(el);
        return s.display !== 'none' && el.getBoundingClientRect().height > 0;
      };
      const body = document.querySelector(selector);
      const paragraphs = [...(body?.querySelectorAll('p') || [])];
      return {
        total: paragraphs.length,
        visible: paragraphs.filter(visible).length,
        box: [...document.querySelectorAll('[class*="paywall"]')].some(visible),
        json: document.documentElement.dataset.eeJson ?? null,
        title: document.querySelector('h1')?.textContent?.trim(),
      };
    }, testCase.body);

    const tabs = await worker.evaluate(() => chrome.tabs.query({}));
    const tab = tabs.find((t) => t.url === testCase.url);
    const badge = tab ? await worker.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tab.id) : '';

    console.log(testCase.name, { ...state, badge });

    assert.ok(state.total > 5, `${testCase.name}: el JSON-LD debe reponer el cuerpo`);
    assert.equal(state.visible, state.total, `${testCase.name}: todo debe verse`);
    assert.equal(state.box, false, `${testCase.name}: la caja debe ocultarse`);
    assert.equal(state.json, '1', `${testCase.name}: debe usarse el JSON-LD`);
    assert.ok(state.title, `${testCase.name}: el titular debe seguir`);
    assert.equal(badge, 'ON', `${testCase.name}: distintivo encendido`);
    assert.deepEqual(errors.filter((e) => /elpais\.js|elmundo\.js|ee-/.test(e)), [], `${testCase.name}: sin errores`);

    if (testCase.name === 'Expansión') {
      await page.evaluate((selector) => {
        const paragraphs = document.querySelectorAll(`${selector} p`);
        paragraphs[Math.min(5, paragraphs.length - 1)]?.scrollIntoView({ block: 'center' });
      }, testCase.body);
      await sleep(300);
      await page.screenshot({ path: path.join(SHOTS, 'verify-economia.png') });
    }

    await page.close();
  }

  // Interruptor: desactivado no repone.
  const last = CASES[1];
  const fixture = fs.readFileSync(path.join(__dirname, 'fixtures', last.fixture), 'utf8');
  await worker.evaluate(() => chrome.storage.local.set({ disabledHosts: ['eleconomista.es'] }));
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(simulate, last.body, last.box);
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    if (request.url() === last.url) {
      return request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: fixture });
    }
    return request.abort();
  });
  await page.goto(last.url, { waitUntil: 'domcontentloaded' });
  await sleep(2500);
  const off = await page.evaluate((selector) => ({
    total: document.querySelectorAll(`${selector} p`).length,
    json: document.documentElement.dataset.eeJson ?? null,
  }), last.body);
  console.log('desactivado:', off);
  assert.equal(off.json, null, 'Desactivado no debe reponer');
  assert.ok(off.total <= 2, 'Desactivado debe respetar el truncado');

  console.log('\nVerificación de economía correcta.');
  await shutdown();
})().catch(async (err) => {
  console.error('\nFallo:', err.message);
  await shutdown();
  process.exitCode = 1;
});
