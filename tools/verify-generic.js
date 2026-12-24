/**
 * Verificación de la rama genérica: El Debate (gratis) y Eldiario (muro de
 * presentación simulado).
 *
 * Uso: node tools/verify-generic.js
 */
const puppeteer = require('puppeteer-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CHROME = require('./browser')();
const EXT = process.env.EXT_DIR ? path.resolve(process.env.EXT_DIR) : path.resolve(__dirname, '..');
const SHOTS = fs.existsSync(path.join(EXT, 'tools')) ? path.join(EXT, 'tools') : __dirname;
const FREE = 'https://www.eldebate.com/deportes/motociclismo/20261127/marc-marquez-anuncia-retirada-motogp-esta-sera-mi-ultima-carrera_485819.html';
const HUFF = 'https://eltelevisero.huffingtonpost.es/2026/11/indignacion-ante-lo-ocurrido-en-mitad-de-la-entrevista-de-susanna-griso-a-feijoo-en-espejo-publico-os-la-han-colado';
const NOOP2 = 'https://www.libertaddigital.com/espana/politica/2026-11-27/puedo-entrar-con-mi-perro-al-colegio-electoral-el-29-n-lo-que-dice-la-normativa-de-acceso-7492049/';
const PUB = 'https://www.publico.es/politica/elecciones-generales-29n-directo-2.html';
const WALL = 'https://www.eldiario.es/andalucia/adelante-andalucia-golpea-puertas-madrid-rebeldia-autonomista-nace-izquierda-nueva-no-conforma_1_13700357.html';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let browser = null;
let profile = null;

const shutdown = async () => {
  if (browser) await browser.close().catch(() => {});
  if (profile) fs.rmSync(profile, { recursive: true, force: true });
};

/** Cierra el contenido y añade una caja de suscripción en Eldiario. */
const simulateWall = () => {
  const observer = new MutationObserver((_mutations, obs) => {
    const root = document.querySelector('.c-content');
    if (!root) return;
    obs.disconnect();
    root.classList.add('is-closed');
    const box = document.createElement('div');
    box.className = 'paywall-box';
    box.textContent = 'Suscríbete para seguir leyendo';
    box.style.height = '260px';
    root.after(box);
  });
  observer.observe(document, { childList: true, subtree: true });
};

(async () => {
  const watchdog = setTimeout(() => {
    console.error('Tiempo agotado');
    shutdown().finally(() => process.exit(1));
  }, 150_000);
  watchdog.unref();

  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gen-verify-'));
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

  // 1. El Debate: gratis, sin cambios ni cajas ocultas por error.
  await page.goto(FREE, { waitUntil: 'domcontentloaded' });
  await sleep(2500);
  const free = await page.evaluate(() => ({
    paragraphs: document.querySelectorAll('.c-article__txt p').length,
    hidden: document.querySelectorAll('[data-ee-hidden]').length,
    title: document.querySelector('h1')?.textContent?.trim(),
  }));
  console.log('gratis:', free);
  assert.ok(free.paragraphs > 3, 'El Debate debe conservar sus párrafos');
  assert.equal(free.hidden, 0, 'Un medio gratis no debe ocultar nada');
  assert.ok(free.title, 'El titular debe seguir presente');

  // 2. HuffPost (subdominio accesible): gratis, sin cambios.
  await page.goto(HUFF, { waitUntil: 'domcontentloaded' });
  await sleep(2000);
  const huff = await page.evaluate(() => ({
    paragraphs: document.querySelectorAll('article p, .article-body p').length,
    hidden: document.querySelectorAll('[data-ee-hidden]').length,
  }));
  console.log('huffpost:', huff);
  assert.ok(huff.paragraphs > 3, 'HuffPost debe conservar sus párrafos');
  assert.equal(huff.hidden, 0, 'HuffPost no debe ocultar nada');

  // 3. Segundo gratuito (Libertad Digital): tampoco debe ocultar nada.
  await page.goto(NOOP2, { waitUntil: 'domcontentloaded' });
  await sleep(2000);
  const ld = await page.evaluate(() => ({
    paragraphs: document.querySelectorAll('p').length,
    hidden: document.querySelectorAll('[data-ee-hidden]').length,
  }));
  console.log('libertad digital:', ld);
  assert.ok(ld.paragraphs > 3, 'Libertad Digital debe conservar sus párrafos');
  assert.equal(ld.hidden, 0, 'Libertad Digital no debe ocultar nada');

  // 4. Eldiario con muro simulado.
  const wallPage = await browser.newPage();
  wallPage.on('pageerror', (e) => errors.push(String(e)));
  await wallPage.evaluateOnNewDocument(simulateWall);
  await wallPage.goto(WALL, { waitUntil: 'domcontentloaded' });
  await sleep(4000);

  const wall = await wallPage.evaluate(() => {
    const visible = (el) => {
      const s = getComputedStyle(el);
      return s.display !== 'none' && el.getBoundingClientRect().height > 0;
    };
    const root = document.querySelector('.c-content');
    const box = document.querySelector('.paywall-box');
    return {
      paragraphs: root?.querySelectorAll('p').length || 0,
      visible: [...(root?.querySelectorAll('p') || [])].filter(visible).length,
      closed: root?.className.includes('is-closed') ?? null,
      box: box ? visible(box) : null,
      title: document.querySelector('h1')?.textContent?.trim(),
    };
  });

  const tabs = await worker.evaluate(() => chrome.tabs.query({}));
  const tab = tabs.find((t) => t.url?.includes('13700357'));
  const badge = tab ? await worker.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tab.id) : '';
  const stored = await worker.evaluate(() => chrome.storage.local.get(['unlockedCount']));

  console.log(JSON.stringify({ ...wall, badge, count: stored.unlockedCount }, null, 2));

  assert.ok(wall.paragraphs > 3, 'El cuerpo debe existir');
  assert.ok(wall.visible > 60, 'El cuerpo visible debe conservarse');
  assert.equal(wall.closed, false, 'No debe quedar la clase de cierre');
  assert.equal(wall.box, false, 'La caja debe ocultarse');
  assert.ok(wall.title, 'El titular debe seguir presente');
  assert.equal(badge, 'ON', 'El distintivo debe indicar desbloqueo');
  assert.ok(stored.unlockedCount >= 1, 'El artículo debe contarse');

  await wallPage.evaluate(() => document.querySelector('.c-content p:nth-child(4)')
    ?.scrollIntoView({ block: 'center' }));
  await sleep(400);
  await wallPage.screenshot({ path: path.join(SHOTS, 'verify-generic.png') });

  // 5. Interruptor: desactivado respeta el cierre.
  await worker.evaluate(() => chrome.storage.local.set({ disabledHosts: ['eldiario.es'] }));
  await wallPage.reload({ waitUntil: 'domcontentloaded' });
  await sleep(3000);
  const off = await wallPage.evaluate(() => ({
    closed: document.querySelector('.c-content')?.classList.contains('is-closed'),
    box: (() => {
      const el = document.querySelector('.paywall-box');
      return el ? el.getBoundingClientRect().height > 0 : null;
    })(),
  }));
  console.log('desactivado:', off);
  assert.equal(off.closed, true, 'Desactivado debe respetar el cierre');
  assert.equal(off.box, true, 'Desactivado debe dejar la caja visible');

  // 6. Público: el cierre se simula con line-clamp y su bloque de pago.
  const pubPage = await browser.newPage();
  const pubErrors = [];
  pubPage.on('pageerror', (e) => pubErrors.push(String(e)));
  await pubPage.evaluateOnNewDocument(() => {
    const observer = new MutationObserver((_mutations, obs) => {
      const root = document.querySelector('article');
      if (!root) return;
      obs.disconnect();
      root.classList.add('line-clamp-6');
      const box = document.getElementById('intext-paywall--price');
      if (box) {
        box.classList.remove('hidden');
        box.style.height = '220px';
        box.textContent = 'Hazte socio para seguir leyendo';
      }
    });
    observer.observe(document, { childList: true, subtree: true });
  });
  await pubPage.goto(PUB, { waitUntil: 'domcontentloaded' });
  await sleep(4000);
  const pub = await pubPage.evaluate(() => ({
    clamped: document.querySelector('article')?.classList.contains('line-clamp-6'),
    arts: document.querySelectorAll('article').length,
    cls: document.querySelector('article')?.className.slice(0, 100),
    marcados: document.querySelectorAll('[data-ee-hidden]').length,
    box: (() => {
      const el = document.getElementById('intext-paywall--price');
      return el ? el.getBoundingClientRect().height > 0 : null;
    })(),
    paragraphs: document.querySelectorAll('article p').length,
  }));
  console.log('publico:', pub);
  assert.equal(pub.clamped, false, 'Público debe perder el recorte');
  assert.equal(pub.box, false, 'El bloque de pago debe ocultarse');
  assert.ok(pub.paragraphs > 5, 'El cuerpo debe conservarse');
  assert.deepEqual(pubErrors.filter((e) => /generic\.js|ee-/.test(e)), []);

  assert.deepEqual(errors.filter((e) => /generic\.js|ee-/.test(e)), [], 'Sin errores propios');

  console.log('\nVerificación genérica correcta.');
  await shutdown();
})().catch(async (err) => {
  console.error('\nFallo:', err.message);
  await shutdown();
  process.exitCode = 1;
});
