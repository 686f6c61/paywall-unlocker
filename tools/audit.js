/**
 * Auditoría real de medios con extensión cargada.
 *
 * Para cada host abre la portada, toma varios artículos y comprueba en cada uno
 * que el content script responde, que hay cuerpo visible y que no quedan cajas
 * de suscripción. No usa simulaciones salvo que se indique.
 *
 * Uso: node tools/audit.js host1 host2 ...
 */
const puppeteer = require('puppeteer-core');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CHROME = require('./browser')();
const EXT = path.resolve(__dirname, '..');
const HOSTS = process.argv.slice(2);
const PER_HOST = Number(process.env.PER_HOST) || 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CAJAS = '.full-suscriptor-container, .modal-upsell, .tp-container-inner, .subscribeHideForDisplay';

/** Extrae enlaces de artículo de la portada. */
const linksOf = (page, host) => page.evaluate((h) => {
  const out = new Set();
  for (const a of document.querySelectorAll('a[href]')) {
    let url;
    try { url = new URL(a.href); } catch { continue; }
    if (!url.hostname.endsWith(h)) continue;
    const p = url.pathname;
    if (p.split('-').length < 5) continue;
    if (/\/(autor|author|temas|tag|etiqueta|seccion|category|podcast|videos?|opinion\/?$)/.test(p)) continue;
    if (/-ga\.html$|\/galerias\/|\/$/.test(p)) continue;
    out.add(url.href.split('?')[0]);
  }
  return [...out].slice(0, 8);
}, host);

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-'));
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    userDataDir: profile,
    protocolTimeout: 120000,
    defaultViewport: { width: 1280, height: 900 },
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      '--disable-features=DisableLoadExtensionCommandLineSwitch',
      '--no-first-run',
    ],
  });

  const sw = await browser.waitForTarget((t) => t.url().endsWith('/src/core/background.js'));
  const worker = await sw.worker();
  const page = await browser.newPage();
  const results = [];

  for (const host of HOSTS) {
    const entry = { host, articles: [] };
    try {
      await page.goto(`https://${host}/`, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await sleep(3000);
      const links = await linksOf(page, host.replace(/^www\./, ''));
      if (!links.length) entry.error = 'portada sin enlaces';

      for (const url of links.slice(0, PER_HOST)) {
        const row = { url };
        try {
          await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
          await sleep(1500);
          await page.waitForFunction(() =>
            [...document.querySelectorAll('p')].filter((p) =>
              p.textContent.trim().length > 60 && p.getBoundingClientRect().height > 0
            ).length >= 2, { timeout: 12000 }).catch(() => {});
          await sleep(1200);

          const key = url.match(/\d{6,}/g)?.at(-1) || url;
          const tab = (await worker.evaluate(() => chrome.tabs.query({})))
            .find((t) => t.url?.includes(key));
          let status = null;
          if (tab) {
            for (let attempt = 0; attempt < 3 && !status; attempt++) {
              status = await worker.evaluate((id) =>
                chrome.tabs.sendMessage(id, { type: 'status' }).catch(() => null), tab.id);
              if (!status) await sleep(600);
            }
          }

          const dom = await page.evaluate((sel) => {
            const vis = (e) => {
              const s = getComputedStyle(e);
              const r = e.getBoundingClientRect();
              return s.display !== 'none' && s.visibility !== 'hidden' &&
                Number(s.opacity) > 0 && r.height > 0;
            };
            const ps = [...document.querySelectorAll('p')].filter((p) =>
              p.textContent.trim().length > 60 && vis(p));
            const boxes = [...document.querySelectorAll(sel)]
              .filter((e) => vis(e) && !e.hasAttribute('data-ee-hidden'))
              .map((e) => e.className.toString().slice(0, 60));
            return {
              visibleParagraphs: ps.length,
              boxes,
              unlocked: document.documentElement.dataset.eeUnlocker ?? null,
            };
          }, CAJAS);

          row.status = status;
          row.dom = dom;
          row.pass = dom.boxes.length === 0 && (dom.unlocked === 'on' || status?.open === true) &&
            (status === null || Boolean(status?.enabled)) &&
            (dom.visibleParagraphs >= 2 || Number(status?.paragraphs) >= 5 ||
              (status?.article === false && dom.visibleParagraphs >= 1));
        } catch (error) {
          row.error = error.message.slice(0, 80);
        }
        entry.articles.push(row);
      }
    } catch (error) {
      entry.error = error.message.slice(0, 80);
    }
    results.push(entry);
    console.log(JSON.stringify(entry));
  }

  const fail = results.flatMap((e) => e.articles).filter((a) => !a.pass).length;
  console.log(`\nRESUMEN: ${results.length} hosts, ${fail} artículos con fallo`);
  await browser.close();
  fs.rmSync(profile, { recursive: true, force: true });
  process.exitCode = fail ? 1 : 0;
})();
