/**
 * Genera las capturas del popup con la extensión cargada: así el nombre y la
 * versión de las imágenes coinciden siempre con el manifiesto.
 *
 * Escribe `docs/captura-popup.png` (680 px de ancho, esquema claro) y
 * `assets/captura-popup.png` (pantalla completa del popup).
 *
 * Uso: node tools/make-captures.js
 */
const puppeteer = require('puppeteer-core');
const fs = require('fs'), os = require('os'), path = require('path');
const bu = require('./browser');
const EXT = path.resolve(__dirname, '..');

const CAPTURE_ARTICLE = 'https://www.elpais.com/__capture__/articulo.html';
const HTML = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Artículo de ejemplo</title></head>
<body><article><h1>Artículo de ejemplo</h1><div data-dtm-region="articulo_cuerpo" class="a-paywall">
${'<p>Párrafo de ejemplo del cuerpo del artículo.</p>'.repeat(34)}
</div></article></body></html>`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'capture-'));
  const browser = await puppeteer.launch({
    executablePath: bu(), headless: true, userDataDir: profile,
    defaultViewport: { width: 1280, height: 900 }, args: bu.extensionArgs(EXT),
  });
  const sw = await browser.waitForTarget((t) => t.url().endsWith('/src/core/background.js'));
  const worker = await sw.worker();
  const extensionId = sw.url().split('/')[2];

  // 1) Popup real sobre una página simulada de El País con 34 párrafos y muro.
  const art = await browser.newPage();
  await art.setRequestInterception(true);
  art.on('request', (request) => {
    if (request.url().startsWith('https://www.elpais.com/__capture__')) {
      return request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML });
    }
    return request.abort();
  });
  await art.goto(CAPTURE_ARTICLE, { waitUntil: 'domcontentloaded' });
  await new Promise((r) => setTimeout(r, 700));
  // fijar el contador del popup para que se parezca a la captura de la web
  await worker.evaluate(() => chrome.storage.local.set({ unlockedToday: 6, unlockedCount: 128 }));

  // abrir el popup real en una pestaña con los datos de la pestaña del artículo
  const tabs = await worker.evaluate(() => chrome.tabs.query({}));
  const artTab = tabs.find((t) => t.url?.includes('__capture__'));
  const popup = await browser.newPage();
  await popup.setViewport({ width: 340, height: 400, deviceScaleFactor: 2 });
  await popup.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
  await popup.evaluateOnNewDocument((tab) => {
    const origQuery = chrome.tabs.query.bind(chrome.tabs);
    chrome.tabs.query = async () => [{ id: tab.id, url: tab.url }];
  }, artTab);
  await popup.goto(`chrome-extension://${extensionId}/src/core/popup.html`, { waitUntil: 'load' });
  await new Promise((r) => setTimeout(r, 800));
  const name = await popup.evaluate(() => document.querySelector('.head__title')?.textContent);
  const ver = await popup.evaluate(() => document.querySelector('.head__version')?.textContent);
  console.log('popup:', name, ver);
  // captura a 2x => 680 px de ancho como la original
  await popup.screenshot({ path: path.resolve(EXT, 'docs/captura-popup.png'), clip: await popup.evaluate(() => {
    const r = document.body.getBoundingClientRect();
    return { x: 0, y: 0, width: 340, height: Math.min(r.height, 399) };
  }) });
  await popup.screenshot({ path: path.resolve(EXT, 'assets/captura-popup.png') });
  await browser.close();
  fs.rmSync(profile, { recursive: true, force: true });
})();
