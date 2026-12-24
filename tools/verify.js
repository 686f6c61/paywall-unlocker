/**
 * Verificación de extremo a extremo de la extensión sobre un artículo real.
 *
 * Carga la extensión en un Chrome limpio, comprueba que el cuerpo completo es
 * visible, que la oferta desaparece, que se cuenta el artículo, que el
 * distintivo se enciende y que el interruptor por sitio funciona.
 *
 * Uso: node tools/verify.js [url]
 */
const puppeteer = require('puppeteer-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CHROME = require('./browser')();
const EXT = process.env.EXT_DIR ? path.resolve(process.env.EXT_DIR) : path.resolve(__dirname, '..');
// El paquete distribuible no lleva tools/; las capturas caen en el proyecto.
const SHOTS = fs.existsSync(path.join(EXT, 'tools'))
  ? path.join(EXT, 'tools')
  : path.resolve(__dirname, '..', 'tools');
const URL = process.argv[2] ||
  'https://www.elespanol.com/espana/politica/20261127/degradacion-atencion-primaria-listas-espera-huelgas-sanidad-espanola-asfixia-falta-reformas/1003744468252_0.html';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let browser = null;
let profile = null;

/** Cierra Chrome y borra el perfil temporal pase lo que pase. */
const shutdown = async () => {
  if (browser) await browser.close().catch(() => {});
  browser = null;
  if (profile) fs.rmSync(profile, { recursive: true, force: true });
};

(async () => {
  // Red de seguridad: ninguna fase debe dejar el proceso colgado.
  const watchdog = setTimeout(() => {
    console.error('Tiempo agotado');
    shutdown().finally(() => process.exit(1));
  }, 120_000);
  watchdog.unref();

  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ee-verify-'));
  browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    userDataDir: profile,
    defaultViewport: { width: 1280, height: 900 },
    args: [
      '--no-first-run',
      '--no-default-browser-check',
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
    ],
  });

  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForFunction(
    () => document.querySelector('.Story')?.getAttribute('data-user-access') === 'true',
    { timeout: 20_000 }
  );
  await sleep(2000);

  const state = await page.evaluate(() => {
    const visible = (el) => {
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0 && r.height > 0;
    };
    const paragraphs = [...document.querySelectorAll('.article-body__content p.paragraph')];
    const last = paragraphs.at(-1);
    return {
      access: document.querySelector('.Story')?.getAttribute('data-user-access'),
      total: paragraphs.length,
      visible: paragraphs.filter(visible).length,
      lastVisible: last ? visible(last) : false,
      offer: getComputedStyle(document.querySelector('.full-suscriptor-container')).display,
      box: getComputedStyle(document.querySelector('.content-not-granted-paywall')).display,
      modal: [...document.querySelectorAll('.modal-upsell, .tp-modal')].some(visible),
      title: document.querySelector('h1')?.textContent?.trim(),
    };
  });

  // El service worker correcto es el de esta extensión, no otro del navegador.
  const swTarget = browser.targets().find(
    (t) => t.type() === 'service_worker' && t.url().endsWith('/src/core/background.js')
  );
  assert.ok(swTarget, 'El service worker de la extensión debe estar activo');
  const worker = await swTarget.worker();
  assert.ok(worker, 'El service worker debe ser inspeccionable');

  const stored = await worker.evaluate(() =>
    chrome.storage.local.get(['unlockedCount', 'countedUrls']));
  const tabs = await worker.evaluate(() => chrome.tabs.query({}));
  const articleTab = tabs.find((t) => t.url?.includes('1003744468252_0'));
  const badge = articleTab
    ? await worker.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), articleTab.id)
    : '';

  console.log(JSON.stringify({ ...state, badge, ...stored, errors }, null, 2));

  assert.equal(state.access, 'true', 'data-user-access debe ser true');
  assert.ok(state.total > 10, 'El HTML debe traer el artículo completo');
  assert.equal(state.visible, state.total, 'Todos los párrafos deben ser visibles');
  assert.equal(state.lastVisible, true, 'El último párrafo debe verse');
  assert.equal(state.offer, 'none', 'La oferta incrustada debe ocultarse');
  assert.equal(state.box, 'block', 'El contenedor del muro debe mostrarse');
  assert.equal(state.modal, false, 'No debe quedar ningún modal visible');
  assert.ok(state.title, 'El titular debe seguir presente');
  assert.equal(stored.unlockedCount, 1, 'El artículo debe contarse una sola vez');
  assert.equal(badge, 'ON', 'El distintivo debe indicar desbloqueo');

  // Los anuncios del medio generan ruido propio; solo importan los fallos de la extensión.
  assert.deepEqual(errors.filter((e) => /ee-unlocker|elespanol\.js/i.test(e)), [], 'Sin errores propios');

  await page.evaluate(() => {
    const anchor = document.querySelector('#paragraph_2') ||
      document.querySelector('.article-body__content p.paragraph');
    window.scrollTo(0, anchor.getBoundingClientRect().top + window.scrollY - 130);
  });
  await page.screenshot({ path: path.join(SHOTS, 'verify-muro.png') });
  await page.evaluate(() => {
    const last = document.querySelectorAll('.article-body__content p.paragraph');
    const anchor = last[last.length - 1];
    window.scrollTo(0, anchor.getBoundingClientRect().top + window.scrollY - 130);
  });
  await sleep(600);
  await page.screenshot({ path: path.join(SHOTS, 'verify-final.png') });

  // El interruptor: con el host desactivado no se toca el artículo.
  await worker.evaluate(() => chrome.storage.local.set({ disabledHosts: ['elespanol.com'] }));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await sleep(1800);
  const off = await page.evaluate(() => ({
    access: document.querySelector('.Story')?.getAttribute('data-user-access'),
    attr: document.documentElement.dataset.eeUnlocker ?? null,
  }));
  console.log('desactivado:', off);
  assert.equal(off.access, 'false', 'Desactivado no debe forzar el acceso');
  assert.equal(off.attr, null, 'Desactivado no debe marcar el documento');

  // Restauración y comprobación del popup.
  await worker.evaluate(() => chrome.storage.local.set({ disabledHosts: [] }));
  const extensionId = swTarget.url().split('/')[2];
  const popup = await browser.newPage();
  await popup.goto(`chrome-extension://${extensionId}/src/core/popup.html`);
  await sleep(500);
  const popupText = await popup.evaluate(() => document.body.innerText);
  assert.match(popupText, /desbloqueo de prensa/i, 'El popup debe renderizar');

  console.log('\nVerificación correcta.');
  await shutdown();
})().catch(async (err) => {
  console.error('\nFallo de verificación:', err.message);
  await shutdown();
  process.exitCode = 1;
});
