/**
 * Localiza un navegador utilizable para las pruebas en macOS, Linux y Windows.
 *
 * Chrome 158 eliminó `--load-extension` en las compilaciones de marca, así que
 * se prefiere el Chrome for Testing descargado en `.browsers` y solo se cae al
 * Chrome del sistema si no existe.
 */
const fs = require('node:fs');
const path = require('node:path');

const FALLBACKS = {
  darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  linux: '/usr/bin/google-chrome',
  win32: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
};

const BINARY_NAMES = new Set(['Google Chrome for Testing', 'chrome', 'chrome.exe']);

/** Comprueba si una ruta es un ejecutable real (evita directorios o wrappers no ejecutables). */
const isExecutableFile = (fullPath) => {
  if (process.platform === 'win32') return true;
  try {
    fs.accessSync(fullPath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

/** Recorre un árbol en busca del binario de Chrome for Testing. */
const findInTree = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findInTree(full);
      if (found) return found;
    } else if (BINARY_NAMES.has(entry.name) && isExecutableFile(full)) {
      return full;
    }
  }
  return null;
};

const resolveBrowser = () => {
  const root = path.resolve(__dirname, '..', '.browsers');
  if (fs.existsSync(root)) {
    const found = findInTree(root);
    if (found) return found;
  }
  return FALLBACKS[process.platform] || FALLBACKS.darwin;
};

/** Argumentos estándar para lanzar Chrome con la extensión cargada (incluye CI Linux). */
resolveBrowser.extensionArgs = (extDir) => [
  `--disable-extensions-except=${extDir}`,
  `--load-extension=${extDir}`,
  '--disable-features=DisableLoadExtensionCommandLineSwitch',
  '--no-first-run',
  ...(process.platform === 'linux' && process.env.CI
    ? ['--no-sandbox', '--disable-setuid-sandbox']
    : []),
];

module.exports = resolveBrowser;
