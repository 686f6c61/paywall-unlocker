/**
 * Genera los PNG del icono a partir de assets/icon.svg.
 *
 * Chrome exige PNG en el manifiesto y el SVG no vale como icono. En macOS se
 * rasteriza a 128 px con Chrome sin interfaz y se reducen las tallas con `sips`;
 * en Linux/Windows se rasteriza cada tamaño directamente con Chrome.
 */
const puppeteer = require('puppeteer-core');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const CHROME = require('./browser')();
const ROOT = path.resolve(__dirname, '..');
const SVG = fs.readFileSync(path.join(ROOT, 'assets', 'icon.svg'), 'utf8');

const renderSvg = async (page, size, outPath) => {
  await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${SVG}`,
    { waitUntil: 'load' }
  );
  await page.screenshot({ path: outPath, omitBackground: true });
};

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    defaultViewport: { width: 128, height: 128, deviceScaleFactor: 1 },
  });
  const page = await browser.newPage();

  fs.mkdirSync(path.join(ROOT, 'icons'), { recursive: true });
  const master = path.join(ROOT, 'icons', 'icon128.png');
  await renderSvg(page, 128, master);

  if (process.platform === 'darwin') {
    await browser.close();
    for (const size of [48, 32, 16]) {
      execFileSync('sips', ['-z', String(size), String(size), master,
        '--out', path.join(ROOT, 'icons', `icon${size}.png`)], { stdio: 'ignore' });
    }
  } else {
    for (const size of [48, 32, 16]) {
      await renderSvg(page, size, path.join(ROOT, 'icons', `icon${size}.png`));
    }
    await browser.close();
  }

  console.log('Iconos generados en icons/');
})();
