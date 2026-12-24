/**
 * Comprobaciones de borde: artículo gratuito, portada y estado del popup.
 *
 * Uso: node tools/edge.js
 */
const puppeteer = require('puppeteer-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CHROME = require('./browser')();
const EXT = path.resolve(__dirname, '..');
const FREE = 'https://www.elespanol.com/sociedad/20261126/horario-ver-debate-hoy-sanchez-feijoo-abascal-colau-hora-emiten-cadenas/1003744472857_0.html';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let browser = null;
let profile = null;

const shutdown = async () => {
  if (browser) await browser.close().catch(() => {});
  if (profile) fs.rmSync(profile, { recursive: true, force: true });
};

(async () => {
  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ee-edge-'));
  browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    userDataDir: profile,
    protocolTimeout: 180000,
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      '--disable-features=DisableLoadExtensionCommandLineSwitch',
      '--no-first-run',
    ],
  });

  const swTarget = await browser.waitForTarget((t) => t.url().endsWith('/src/core/background.js'));
  const worker = await swTarget.worker();
  const extensionId = swTarget.url().split('/')[2];

  // 1. Artículo gratuito: no debe contar ni avisar.
  const page = await browser.newPage();
  await page.goto(FREE, { waitUntil: 'domcontentloaded' });
  await sleep(2500);
  const free = await page.evaluate(() => ({
    access: document.querySelector('.Story')?.getAttribute('data-user-access'),
    toast: Boolean(document.getElementById('ee-unlocker-toast')),
  }));
  const stored = await worker.evaluate(() => chrome.storage.local.get(['unlockedCount']));
  console.log('gratuito:', free, stored);
  assert.equal(free.access, 'true');
  assert.equal(free.toast, false, 'Un artículo gratuito no debe avisar');
  assert.equal(stored.unlockedCount ?? 0, 0, 'Un artículo gratuito no debe contar');

  // 2. Portada: el distintivo se apaga.
  const tabs = await worker.evaluate(() => chrome.tabs.query({}));
  const articleTab = tabs.find((t) => t.url?.includes('1003744472857_0'));
  await page.goto('https://www.elespanol.com/', { waitUntil: 'domcontentloaded' });
  await sleep(2500);
  const badge = await worker.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), articleTab.id);
  console.log('distintivo en portada:', JSON.stringify(badge));
  assert.equal(badge, '', 'La portada no debe conservar el distintivo');

  // 3. Popup en un sitio cubierto: interruptor visible y estado real.
  const popup = await browser.newPage();
  await popup.evaluateOnNewDocument((article, id) => {
    chrome.tabs.query = async () => [{ id, url: article }];
    chrome.tabs.sendMessage = async () => ({
      enabled: true,
      host: 'elespanol.com',
      article: true,
      paywall: true,
      source: 'json',
      paragraphs: 12,
    });
    chrome.tabs.reload = async () => {};
  }, FREE, articleTab.id);
  await popup.goto(`chrome-extension://${extensionId}/src/core/popup.html`);
  await sleep(500);
  const covered = await popup.evaluate(() => ({
    host: document.getElementById('host').textContent,
    name: document.getElementById('site').textContent,
    state: document.getElementById('state').textContent,
    detail: document.getElementById('detail').textContent,
    switchDisplay: getComputedStyle(document.getElementById('switchRow')).display,
    checked: document.getElementById('toggle').checked,
    actions: getComputedStyle(document.getElementById('actions')).display,
  }));
  console.log('popup cubierto:', covered);
  assert.equal(covered.host, 'elespanol.com');
  assert.equal(covered.name, 'EL ESPAÑOL');
  assert.equal(covered.state, 'Desbloqueado');
  assert.match(covered.detail, /12 párrafos/);
  assert.notEqual(covered.switchDisplay, 'none', 'El interruptor debe verse');
  assert.notEqual(covered.actions, 'none', 'Las acciones deben verse');
  assert.equal(covered.checked, true);

  // 4. Sin muro en el artículo.
  const popup1b = await browser.newPage();
  await popup1b.evaluateOnNewDocument(() => {
    chrome.tabs.query = async () => [{ id: 1, url: 'https://www.eldiario.es/x.html' }];
    chrome.tabs.sendMessage = async () => ({ enabled: true, article: true, paywall: false });
  });
  await popup1b.goto(`chrome-extension://${extensionId}/src/core/popup.html`);
  await sleep(400);
  const nowall = await popup1b.evaluate(() => document.getElementById('state').textContent);
  console.log('popup sin muro:', nowall);
  assert.equal(nowall, 'Sin muro');
  await popup1b.close();

  // 4b. Medio abierto: la rama genérica no busca artículo y debe pintar "Sin muro".
  const popupOpen = await browser.newPage();
  await popupOpen.evaluateOnNewDocument(() => {
    chrome.tabs.query = async () => [{ id: 1, url: 'https://www.eldebate.com/x.html' }];
    chrome.tabs.sendMessage = async () => ({ enabled: true, article: null, open: true, paywall: false });
  });
  await popupOpen.goto(`chrome-extension://${extensionId}/src/core/popup.html`);
  await sleep(400);
  const openMedia = await popupOpen.evaluate(() => document.getElementById('state').textContent);
  console.log('popup medio abierto:', openMedia);
  assert.equal(openMedia, 'Sin muro');
  await popupOpen.close();

  // 5. Popup en un sitio no cubierto.
  const popup2 = await browser.newPage();
  await popup2.evaluateOnNewDocument(() => {
    chrome.tabs.query = async () => [{ id: 1, url: 'https://example.com/x' }];
  });
  await popup2.goto(`chrome-extension://${extensionId}/src/core/popup.html`);
  await sleep(400);
  const uncovered = await popup2.evaluate(() => ({
    state: document.getElementById('state').textContent,
    switchDisplay: getComputedStyle(document.getElementById('switchRow')).display,
    actions: getComputedStyle(document.getElementById('actions')).display,
  }));
  console.log('popup no cubierto:', uncovered);
  assert.equal(uncovered.state, 'No cubierto');
  assert.equal(uncovered.switchDisplay, 'none');

  // 6. Subdominio AMP: cubierto.
  const popup3 = await browser.newPage();
  await popup3.evaluateOnNewDocument(() => {
    chrome.tabs.query = async () => [{ id: 1, url: 'https://amp.elmundo.es/cronica/2026/11/26/x.html' }];
    chrome.tabs.sendMessage = async () => ({ enabled: true, article: true, paywall: false });
  });
  await popup3.goto(`chrome-extension://${extensionId}/src/core/popup.html`);
  await sleep(400);
  const ampHost = await popup3.evaluate(() => ({
    name: document.getElementById('site').textContent,
    switchDisplay: getComputedStyle(document.getElementById('switchRow')).display,
  }));
  console.log('popup AMP:', ampHost);
  assert.equal(ampHost.name, 'El Mundo');
  assert.notEqual(ampHost.switchDisplay, 'none');
  await popup3.close();

  // 7. Popup nuevo sobre el artículo para búsqueda, reinicio y deshacer.
  const popup4 = await browser.newPage();
  await popup4.evaluateOnNewDocument((article, id) => {
    chrome.tabs.query = async () => [{ id, url: article }];
    chrome.tabs.sendMessage = async () => ({ enabled: true, article: true, paywall: true, source: 'json', paragraphs: 12 });
  }, FREE, articleTab.id);
  await popup4.goto(`chrome-extension://${extensionId}/src/core/popup.html`);
  await sleep(400);

  // 7b. Contador de hoy: solo cuenta si el día guardado es el actual.
  const statsWith = async (storage) => {
    await worker.evaluate((values) => chrome.storage.local.set(values), storage);
    const popupStats = await browser.newPage();
    await popupStats.evaluateOnNewDocument(() => {
      chrome.tabs.query = async () => [{ id: 1, url: 'https://example.com/x' }];
    });
    await popupStats.goto(`chrome-extension://${extensionId}/src/core/popup.html`);
    await sleep(400);
    const stats = await popupStats.evaluate(() => ({
      today: document.getElementById('today').textContent,
      total: document.getElementById('total').textContent,
    }));
    await popupStats.close();
    return stats;
  };
  const otherDay = await statsWith({ unlockedCount: 7, unlockedToday: 2, unlockedDay: '2000-01-01' });
  console.log('contador de otro día:', otherDay);
  assert.deepEqual(otherDay, { today: '0', total: '7' }, 'Lo contado otro día no es de hoy');

  const today = await worker.evaluate(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const sameDay = await statsWith({ unlockedCount: 7, unlockedToday: 2, unlockedDay: today });
  console.log('contador de hoy:', sameDay);
  assert.deepEqual(sameDay, { today: '2', total: '7' });

  // 8. Buscador de medios y reinicio del contador.
  await worker.evaluate(() => chrome.storage.local.set({ unlockedCount: 7, unlockedToday: 2 }));
  await popup4.evaluate(() => document.getElementById('openSites').click());
  await popup4.evaluate(() => {
    const input = document.getElementById('search');
    input.value = 'vogue';
    input.dispatchEvent(new Event('input'));
  });
  const search = await popup4.evaluate(() => ({
    results: document.querySelectorAll('.site').length,
    first: document.querySelector('.site__name')?.textContent,
    count: document.getElementById('siteCount').textContent,
  }));
  console.log('buscador:', search);
  assert.equal(search.results, 1);
  assert.equal(search.first, 'Vogue');
  assert.equal(search.count, '1');

  await popup4.evaluate(() => document.getElementById('back').click());
  await popup4.evaluate(() => document.getElementById('reset').click());
  await popup4.evaluate(() => document.getElementById('resetYes').click());
  await sleep(300);
  const reset = await popup4.evaluate(() => ({
    today: document.getElementById('today').textContent,
    total: document.getElementById('total').textContent,
  }));
  console.log('contador reiniciado:', reset);
  assert.deepEqual(reset, { today: '0', total: '0' });

  // 9. Interruptor y deshacer.
  await popup4.evaluate(() => document.getElementById('toggle').click());
  await sleep(300);
  const disabledState = await worker.evaluate(() => chrome.storage.local.get('disabledHosts'));
  const undoShown = await popup4.evaluate(() => !document.getElementById('undo').hidden);
  console.log('desactivado:', disabledState, 'undo:', undoShown);
  assert.deepEqual(disabledState.disabledHosts, ['elespanol.com']);
  assert.equal(undoShown, true, 'Debe ofrecerse deshacer');

  await popup4.evaluate(() => document.getElementById('undoBtn').click());
  await sleep(300);
  const restored = await worker.evaluate(() => chrome.storage.local.get('disabledHosts'));
  assert.deepEqual(restored.disabledHosts, []);

  console.log('\nCasos de borde correctos.');
  await shutdown();
})().catch(async (err) => {
  console.error('\nFallo:', err.message);
  await shutdown();
  process.exitCode = 1;
});
