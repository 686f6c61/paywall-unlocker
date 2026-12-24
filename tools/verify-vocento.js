/**
 * Verificación de la rama de Vocento.
 *
 * Cubre El Correo, El Diario Vasco, Sur, Ideal, Hoy, El Norte de Castilla y La
 * Verdad, además de ABC. Prueba el muro blando real de El Correo y el muro duro
 * simulado con su HTML guardado (sin AMP, usando el respaldo JSON-LD).
 *
 * Uso: node tools/verify-vocento.js
 */
const puppeteer = require('puppeteer-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CHROME = require('./browser')();
const EXT = process.env.EXT_DIR ? path.resolve(process.env.EXT_DIR) : path.resolve(__dirname, '..');
const SHOTS = fs.existsSync(path.join(EXT, 'tools')) ? path.join(EXT, 'tools') : __dirname;
const URL = 'https://www.elcorreo.com/motor/economia/industria-europea-automovil-alerta-multas-millonarias-bruselas-20261128075700-nt.html';
const FIXTURE = fs.readFileSync(path.join(__dirname, 'fixtures', 'elcorreo.html'), 'utf8');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let browser = null;
let profile = null;

const shutdown = async () => {
  if (browser) await browser.close().catch(() => {});
  if (profile) fs.rmSync(profile, { recursive: true, force: true });
};

/** Convierte el artículo en muro duro: un párrafo y sin bloques de muro. */
const simulateHardWall = () => {
  const observer = new MutationObserver((_mutations, obs) => {
    const container = document.querySelector('.v-d');
    if (!container || document.readyState === 'loading') return;
    const paragraphs = container.querySelectorAll('p.v-d-p');
    if (paragraphs.length < 3) return;
    obs.disconnect();
    [...paragraphs].slice(1).forEach((p) => p.remove());
    container.querySelectorAll('.paywall').forEach((el) => el.remove());
  });
  observer.observe(document, { childList: true, subtree: true });
};

const countVisible = (selector) => (page) => page.evaluate((sel) => {
  const visible = (el) => {
    const s = getComputedStyle(el);
    return s.display !== 'none' && el.getBoundingClientRect().height > 0;
  };
  const paragraphs = [...document.querySelectorAll(sel)];
  return { total: paragraphs.length, visible: paragraphs.filter(visible).length };
}, selector);

(async () => {
  const watchdog = setTimeout(() => {
    console.error('Tiempo agotado');
    shutdown().finally(() => process.exit(1));
  }, 180_000);
  watchdog.unref();

  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'voc-verify-'));
  browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    userDataDir: profile,
    defaultViewport: { width: 1280, height: 900 },
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      '--disable-features=DisableLoadExtensionCommandLineSwitch',
      '--no-first-run',
    ],
  });

  const swTarget = await browser.waitForTarget((t) => t.url().endsWith('/src/core/background.js'));
  const worker = await swTarget.worker();

  // 1. Muro blando real: los nodos `hidden` deben quedar destapados.
  const soft = await browser.newPage();
  const errors = [];
  soft.on('pageerror', (e) => errors.push(String(e)));
  await soft.goto(URL, { waitUntil: 'domcontentloaded' });
  await sleep(3500);
  const softState = await soft.evaluate(() => {
    const visible = (el) => {
      const s = getComputedStyle(el);
      return s.display !== 'none' && el.getBoundingClientRect().height > 0;
    };
    return {
      hidden: document.querySelectorAll('.paywall[hidden]').length,
      paragraphs: [...document.querySelectorAll('p.v-d-p')].filter(visible).length,
      offer: [...document.querySelectorAll('ev-paywall')].some(visible),
      title: document.querySelector('h1')?.textContent?.trim(),
    };
  });
  console.log('muro blando:', softState);
  assert.equal(softState.hidden, 0, 'No deben quedar bloques ocultos');
  assert.ok(softState.paragraphs > 5, 'El cuerpo debe verse');
  assert.equal(softState.offer, false, 'La oferta debe quedar oculta');
  assert.ok(softState.title, 'El titular debe seguir');
  await soft.close();

  // 2. Muro duro simulado sobre el HTML real, sin AMP: respaldo JSON-LD.
  const hard = await browser.newPage();
  hard.on('pageerror', (e) => errors.push(String(e)));
  hard.on('console', (m) => { if (m.text().startsWith('VOC')) console.log('log:', m.text()); });
  await hard.evaluateOnNewDocument(simulateHardWall);
  await hard.setRequestInterception(true);
  hard.on('request', (request) => {
    if (request.url() === URL) {
      return request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: FIXTURE });
    }
    return request.abort();
  });
  await hard.goto(URL, { waitUntil: 'domcontentloaded' });
  await sleep(3500);

  const hardState = await hard.evaluate(() => {
    const visible = (el) => {
      const s = getComputedStyle(el);
      return s.display !== 'none' && el.getBoundingClientRect().height > 0;
    };
    const paragraphs = [...document.querySelectorAll('p.v-d-p')];
    return {
      total: paragraphs.length,
      visible: paragraphs.filter(visible).length,
      json: document.documentElement.dataset.eeJson ?? null,
      amp: document.documentElement.dataset.eeAmp ?? null,
      contenedores: [...document.querySelectorAll('.v-d')].map((e) => e.querySelectorAll('p.v-d-p').length),
      jsonLen: (() => { for (const sc of document.querySelectorAll('script[type="application/ld+json"]')) { try { const d = JSON.parse(sc.textContent); const items = Array.isArray(d) ? d : [d, ...(d['@graph'] || [])]; for (const it of items) if (typeof it.articleBody === 'string') return it.articleBody.length; } catch {} } return 0; })(),
      html: document.querySelector('.v-d')?.innerHTML.slice(0, 200),
    };
  });
  const tabs = await worker.evaluate(() => chrome.tabs.query({}));
  const tab = tabs.find((t) => t.url === URL);
  const badge = tab ? await worker.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tab.id) : '';
  console.log('muro duro:', { ...hardState, badge });

  assert.ok(hardState.total > 5, 'El JSON-LD debe reponer el cuerpo');
  assert.equal(hardState.visible, hardState.total, 'Todo debe verse');
  assert.equal(hardState.json, '1', 'Debe usarse el respaldo JSON-LD');
  assert.equal(badge, 'ON', 'Distintivo encendido');

  await hard.evaluate(() => document.querySelectorAll('p.v-d-p')[4]
    ?.scrollIntoView({ block: 'center' }));
  await sleep(300);
  await hard.screenshot({ path: path.join(SHOTS, 'verify-vocento.png') });
  await hard.close();

  // 3. Interruptor: desactivado respeta el muro.
  await worker.evaluate(() => chrome.storage.local.set({ disabledHosts: ['elcorreo.com'] }));
  const off = await browser.newPage();
  await off.evaluateOnNewDocument(simulateHardWall);
  await off.setRequestInterception(true);
  off.on('request', (request) => {
    if (request.url() === URL) {
      return request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: FIXTURE });
    }
    return request.abort();
  });
  await off.goto(URL, { waitUntil: 'domcontentloaded' });
  await sleep(2500);
  const offState = await off.evaluate(() => ({
    total: document.querySelectorAll('p.v-d-p').length,
    json: document.documentElement.dataset.eeJson ?? null,
  }));
  console.log('desactivado:', offState);
  assert.equal(offState.json, null, 'Desactivado no debe reponer');
  assert.ok(offState.total <= 2, 'Desactivado debe respetar el truncado');

  assert.deepEqual(errors.filter((e) => /vocento\.js|ee-/.test(e)), [], 'Sin errores propios');

  console.log('\nVerificación de Vocento correcta.');
  await shutdown();
})().catch(async (err) => {
  console.error('\nFallo:', err.message);
  await shutdown();
  process.exitCode = 1;
});
