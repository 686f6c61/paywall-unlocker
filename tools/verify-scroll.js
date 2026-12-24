/**
 * Verifica que recargar desde el popup conserva la posición de scroll.
 *
 * Uso: node tools/verify-scroll.js
 */
const puppeteer = require('puppeteer-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CHROME = require('./browser')();
const EXT = process.env.EXT_DIR ? path.resolve(process.env.EXT_DIR) : path.resolve(__dirname, '..');
const URL = 'https://www.elespanol.com/espana/politica/20261127/degradacion-atencion-primaria-listas-espera-huelgas-sanidad-espanola-asfixia-falta-reformas/1003744468252_0.html';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let browser = null;
let profile = null;

(async () => {
  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'scroll-'));
  browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    userDataDir: profile,
    defaultViewport: { width: 1280, height: 900 },
    protocolTimeout: 120000,
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      '--disable-features=DisableLoadExtensionCommandLineSwitch',
      '--no-first-run',
    ],
  });

  const swTarget = await browser.waitForTarget((t) => t.url().endsWith('/src/core/background.js'));
  const page = await browser.newPage();
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await sleep(2500);

  const tabs = await swTarget.worker().then((w) => w.evaluate(() => chrome.tabs.query({})));
  const tab = tabs.find((t) => t.url === URL);
  assert.ok(tab, 'La pestaña del artículo debe existir');

  const popup = await browser.newPage();
  await popup.evaluateOnNewDocument((url, id) => {
    chrome.tabs.query = async () => [{ id, url }];
    chrome.tabs.sendMessage = async (tabId, message) => {
      if (message?.type === 'reloadKeepScroll') {
        await chrome.tabs.reload(tabId);
        return { ok: true };
      }
      return { enabled: true, article: true, paywall: true, paragraphs: 12 };
    };
  }, URL, tab.id);
  await popup.goto(`chrome-extension://${swTarget.url().split('/')[2]}/src/core/popup.html`);
  await sleep(400);

  await page.evaluate(() => window.scrollTo(0, 900));
  await sleep(200);
  await popup.evaluate(() => document.getElementById('reload').click());
  await sleep(3000);

  const y = await page.evaluate(() => window.scrollY);
  console.log('scroll tras recargar:', y);
  assert.ok(y > 400, 'La recarga debe conservar la posición');

  console.log('\nScroll conservado.');
  await browser.close();
  fs.rmSync(profile, { recursive: true, force: true });
})().catch(async (err) => {
  console.error('\nFallo:', err.message);
  if (browser) await browser.close().catch(() => {});
  process.exitCode = 1;
});
