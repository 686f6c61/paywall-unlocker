/**
 * Verificación de El Mundo con el muro simulado.
 *
 * El paywall de El Mundo está inactivo por temporadas, así que la prueba
 * trunca el cuerpo a un párrafo y añade una caja de suscripción antes de que
 * actúe la extensión, reproduciendo el estado del muro. Después comprueba que
 * el cuerpo se repone desde el AMP y que el interruptor lo desactiva.
 *
 * Uso: node tools/verify-elmundo.js
 */
const puppeteer = require('puppeteer-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CHROME = require('./browser')();
const EXT = process.env.EXT_DIR ? path.resolve(process.env.EXT_DIR) : path.resolve(__dirname, '..');
const SHOTS = fs.existsSync(path.join(EXT, 'tools')) ? path.join(EXT, 'tools') : __dirname;
const URL = 'https://www.elmundo.es/cronica/2026/11/26/6b00803ae85eceb6388b4598.html';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let browser = null;
let profile = null;

const shutdown = async () => {
  if (browser) await browser.close().catch(() => {});
  if (profile) fs.rmSync(profile, { recursive: true, force: true });
};

/** Trunca el cuerpo y añade la caja nada más nacer el artículo. */
const simulateWall = () => {
  const observer = new MutationObserver((_mutations, obs) => {
    const body = document.querySelector('.ue-c-article__body');
    if (!body) return;
    obs.disconnect();
    [...body.querySelectorAll('p')].slice(1).forEach((p) => p.remove());
    const box = document.createElement('div');
    box.className = 'ue-c-article__paywall';
    box.textContent = 'Contenido exclusivo para suscriptores';
    body.after(box);
  });
  observer.observe(document, { childList: true, subtree: true });
};

(async () => {
  const watchdog = setTimeout(() => {
    console.error('Tiempo agotado');
    shutdown().finally(() => process.exit(1));
  }, 150_000);
  watchdog.unref();

  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'em-verify-'));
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
  await page.evaluateOnNewDocument(() => {
    // El muro de Piano abre un modal `.tp-modal` y bloquea el scroll del
    // documento; la extensión debe ocultar el modal y devolver el scroll.
    window.addEventListener('DOMContentLoaded', () => {
      const modal = document.createElement('div');
      modal.className = 'tp-modal';
      modal.textContent = 'Suscríbete';
      modal.style.cssText = 'position:fixed;inset:0;background:#fff;z-index:99999;height:500px;';
      document.body.appendChild(modal);
      document.body.classList.add('tp-modal-open');
      document.body.style.overflow = 'hidden';
      document.documentElement.style.overflow = 'hidden';
    }, { once: true });
  });

  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await sleep(5000);

  const state = await page.evaluate(() => {
    const visible = (el) => {
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0 && r.height > 0;
    };
    const paragraphs = [...document.querySelectorAll('.ue-c-article__body p')];
    const modal = document.querySelector('.tp-modal');
    return {
      modalVisible: modal ? visible(modal) : null,
      scrollLock: document.body.style.overflow === 'hidden' ||
        document.documentElement.style.overflow === 'hidden' ||
        document.body.classList.contains('tp-modal-open'),
      total: paragraphs.length,
      visible: paragraphs.filter(visible).length,
      lastVisible: paragraphs.length ? visible(paragraphs.at(-1)) : false,
      box: [...document.querySelectorAll('[class*="paywall"]')].some(visible),
      band: (() => {
        const el = document.getElementById('banda_suscripcion');
        return el ? visible(el) : false;
      })(),
      amp: document.documentElement.dataset.eeAmp ?? null,
      json: document.documentElement.dataset.eeJson ?? null,
      title: document.querySelector('h1')?.textContent?.trim(),
    };
  });

  const tabs = await worker.evaluate(() => chrome.tabs.query({}));
  console.log('pestanas:', tabs.map((t) => `${t.id} ${t.url}`).join(' | '));
  console.log('diag:', await worker.evaluate(() => self.__ee));
  const tab = tabs.find((t) => t.url?.includes('6b00803a'));
  const badge = tab ? await worker.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tab.id) : '';
  const stored = await worker.evaluate(() => chrome.storage.local.get(['unlockedCount']));

  console.log(JSON.stringify({ ...state, badge, total: stored.unlockedCount, errors }, null, 2));

  assert.ok(state.total > 10, 'El AMP debe reponer el cuerpo');
  assert.equal(state.visible, state.total, 'Todo el cuerpo repuesto debe verse');
  assert.equal(state.lastVisible, true, 'El último párrafo debe verse');
  assert.equal(state.box, false, 'La caja de suscripción debe ocultarse');
  assert.equal(state.band, false, 'La banda de suscripción debe ocultarse');
  assert.equal(state.modalVisible, false, 'El modal de Piano debe ocultarse');
  assert.equal(state.scrollLock, false, 'El bloqueo de scroll debe retirarse');
  assert.ok(state.amp === '1' || state.json === '1', 'Debe usarse el AMP o el JSON-LD');
  assert.ok(state.title, 'El titular debe seguir presente');
  assert.equal(badge, 'ON', 'El distintivo debe indicar desbloqueo');
  assert.ok(stored.unlockedCount >= 1, "El artículo debe contarse");

  await page.evaluate(() => {
    const last = document.querySelectorAll('.ue-c-article__body p');
    last[last.length - 1].scrollIntoView({ block: 'center' });
  });
  await sleep(500);
  await page.screenshot({ path: path.join(SHOTS, 'verify-elmundo.png') });

  // Interruptor: desactivado no debe reponer.
  await worker.evaluate(() => chrome.storage.local.set({ disabledHosts: ['elmundo.es'] }));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await sleep(3500);
  const off = await page.evaluate(() => ({
    paragraphs: document.querySelectorAll('.ue-c-article__body p').length,
    amp: document.documentElement.dataset.eeAmp ?? null,
  }));
  console.log('desactivado:', off);
  assert.equal(off.amp, null, 'Desactivado no debe reponer el AMP');
  assert.ok(off.paragraphs <= 2, 'Desactivado debe quedarse el cuerpo truncado');

  assert.deepEqual(errors.filter((e) => /elmundo\.js|ee-/.test(e)), [], 'Sin errores propios');

  console.log('\nVerificación de El Mundo correcta.');
  await shutdown();
})().catch(async (err) => {
  console.error('\nFallo:', err.message);
  await shutdown();
  process.exitCode = 1;
});
