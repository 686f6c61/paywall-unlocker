/**
 * Verificación de El Confidencial con el muro simulado.
 *
 * El medio alterna el cuerpo completo y un resumen con la clase `--closed`; el
 * paywall solo cambia esa clase. La prueba reproduce el estado cerrado antes
 * de que actúe la extensión y comprueba que el cuerpo completo vuelve.
 *
 * Uso: node tools/verify-elconfidencial.js
 */
const puppeteer = require('puppeteer-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CHROME = require('./browser')();
const EXT = process.env.EXT_DIR ? path.resolve(process.env.EXT_DIR) : path.resolve(__dirname, '..');
const SHOTS = fs.existsSync(path.join(EXT, 'tools')) ? path.join(EXT, 'tools') : __dirname;
const URL = 'https://www.elconfidencial.com/alma-corazon-vida/2026-11-27/fran-cuellar-biotecnologo-comida-nevera-1qrt_4471330/';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let browser = null;
let profile = null;

const shutdown = async () => {
  if (browser) await browser.close().catch(() => {});
  if (profile) fs.rmSync(profile, { recursive: true, force: true });
};

/** Cierra el cuerpo y abre el resumen en cuanto exista el artículo. */
const simulateWall = () => {
  const observer = new MutationObserver((_mutations, obs) => {
    const body = document.getElementById('news-body-cc');
    if (!body) return;
    obs.disconnect();
    body.classList.add('newsType__content--closed');
    document.querySelector('.news-body-summary')?.classList.remove('newsType__content--closed');
    const box = document.querySelector('.EC_payWallDynamic');
    if (box) {
      box.style.display = 'block';
      box.style.height = '300px';
      box.textContent = 'Contenido exclusivo para suscriptores';
    }
  });
  observer.observe(document, { childList: true, subtree: true });
};

(async () => {
  const watchdog = setTimeout(() => {
    console.error('Tiempo agotado');
    shutdown().finally(() => process.exit(1));
  }, 150_000);
  watchdog.unref();

  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ec-verify-'));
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
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.evaluateOnNewDocument(simulateWall);

  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await sleep(4000);

  const state = await page.evaluate(() => {
    const visible = (el) => {
      const s = getComputedStyle(el);
      return s.display !== 'none' && el.getBoundingClientRect().height > 0;
    };
    const full = [...document.querySelectorAll('#news-body-cc p')];
    const summary = [...document.querySelectorAll('.news-body-summary p')];
    return {
      total: full.length,
      visible: full.filter(visible).length,
      summaryVisible: summary.filter(visible).length,
      box: (() => {
        const el = document.querySelector('.EC_payWallDynamic');
        return el ? visible(el) : false;
      })(),
      closed: document.getElementById('news-body-cc')?.className.includes('--closed'),
      title: document.querySelector('h1')?.textContent?.trim(),
    };
  });

  const tabs = await worker.evaluate(() => chrome.tabs.query({}));
  const tab = tabs.find((t) => t.url?.includes('4471330'));
  const badge = tab ? await worker.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tab.id) : '';
  const stored = await worker.evaluate(() => chrome.storage.local.get(['unlockedCount']));

  console.log(JSON.stringify({ ...state, badge, count: stored.unlockedCount, errors }, null, 2));

  assert.ok(state.total > 3, 'El cuerpo completo debe existir');
  assert.equal(state.visible, state.total, 'Todo el cuerpo debe verse');
  assert.equal(state.summaryVisible, 0, 'El resumen debe quedar cerrado');
  assert.equal(state.box, false, 'La caja debe ocultarse');
  assert.equal(state.closed, false, 'No debe quedar ninguna clase de cierre');
  assert.ok(state.title, 'El titular debe seguir presente');
  assert.equal(badge, 'ON', 'El distintivo debe indicar desbloqueo');
  assert.ok(stored.unlockedCount >= 1, 'El artículo debe contarse');

  await page.evaluate(() => document.querySelector('#news-body-cc p:nth-child(4)')
    ?.scrollIntoView({ block: 'center' }));
  await sleep(500);
  await page.screenshot({ path: path.join(SHOTS, 'verify-elconfidencial.png') });

  // Interruptor: desactivado no debe abrir el cuerpo.
  await worker.evaluate(() => chrome.storage.local.set({ disabledHosts: ['elconfidencial.com'] }));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await sleep(3000);
  const off = await page.evaluate(() => ({
    closed: document.getElementById('news-body-cc')?.classList.contains('newsType__content--closed'),
    visible: [...document.querySelectorAll('#news-body-cc p')]
      .filter((p) => p.getBoundingClientRect().height > 0).length,
  }));
  console.log('desactivado:', off);
  assert.equal(off.closed, true, 'Desactivado debe respetar el cierre');
  assert.equal(off.visible, 0, 'Desactivado no debe mostrar el cuerpo');

  assert.deepEqual(errors.filter((e) => /elconfidencial\.js|ee-/.test(e)), [], 'Sin errores propios');

  console.log('\nVerificación de El Confidencial correcta.');
  await shutdown();
})().catch(async (err) => {
  console.error('\nFallo:', err.message);
  await shutdown();
  process.exitCode = 1;
});
