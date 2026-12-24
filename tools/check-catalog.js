/**
 * Comprobación rápida y sin red de consistencia entre manifiesto, reglas de
 * ramas, catálogo del popup, documentación y archivos referenciados.
 *
 * Uso: node tools/check-catalog.js
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const manifest = JSON.parse(read('manifest.json'));
const pkg = JSON.parse(read('package.json'));
const popupSrc = read('src/core/popup.js');
const elpaisSrc = read('src/sites/elpais/elpais.js');
const genericSrc = read('src/sites/generico/generic.js');
const readme = read('README.md');
const landing = read('docs/index.html');

// 1. Versión sincronizada y existencia de todos los archivos declarados en manifest.json.
assert.equal(manifest.version, pkg.version, 'manifest.json y package.json deben tener la misma versión');

const declaredFiles = [
  manifest.background.service_worker,
  manifest.action.default_popup,
  ...Object.values(manifest.icons),
  ...Object.values(manifest.action.default_icon),
  ...manifest.content_scripts.flatMap((entry) => [...(entry.js || []), ...(entry.css || [])]),
];
for (const rel of new Set(declaredFiles)) {
  assert.ok(fs.existsSync(path.join(ROOT, rel)), `Falta el archivo declarado en manifest.json: ${rel}`);
}

// 2. Extraer hosts del manifest, popup.js, elpais.js y generic.js.
const extractHost = (pattern) => pattern.replace(/^\*:\/\/(\*\.)?/, '').replace(/\/\*$/, '');

const manifestHostsByScript = new Map();
const allManifestHosts = new Set();
for (const entry of manifest.content_scripts) {
  const branch = entry.js.at(-1);
  const hosts = new Set(entry.matches.map(extractHost));
  manifestHostsByScript.set(branch, hosts);
  for (const h of hosts) allManifestHosts.add(h);
}

const mediaEntries = [...popupSrc.matchAll(
  /\{\s*n:\s*(['"])(.*?)\1,\s*h:\s*'([^']+)',\s*g:\s*'([^']+)',\s*s:\s*'(wall|open)'\s*\}/g
)].map((m) => ({ n: m[2], h: m[3], g: m[4], s: m[5] }));

assert.ok(mediaEntries.length >= 64, `Se esperaban al menos 64 medios en popup.js, hay ${mediaEntries.length}`);

// 3. Cobertura bidireccional entre manifest.json y popup.js MEDIA.
const popupHosts = new Set(mediaEntries.map((m) => m.h));
const coveredByManifest = (host) =>
  [...allManifestHosts].some((m) => host === m || host.endsWith(`.${m}`));

for (const m of mediaEntries) {
  assert.ok(coveredByManifest(m.h), `${m.n} (${m.h}) figura en popup.js pero no en manifest.json`);
}
for (const h of allManifestHosts) {
  assert.ok(popupHosts.has(h), `${h} figura en manifest.json pero no en popup.js`);
}

// 4. Reglas internas de cada rama alineadas con manifest.json y estado wall/open.
const extractRuleHosts = (source) =>
  new Set([...source.matchAll(/^\s+'([^']+)':\s*['\[]/gm)].map((m) => m[1]));

const elpaisRuleHosts = extractRuleHosts(elpaisSrc);
for (const h of manifestHostsByScript.get('src/sites/elpais/elpais.js')) {
  assert.ok(elpaisRuleHosts.has(h), `${h} está asignado a elpais.js en manifest.json pero falta en RULES`);
}
const variasSrc = read('src/sites/cabeceras-varias/cabeceras-varias.js');
const variasRuleHosts = extractRuleHosts(variasSrc);
for (const h of manifestHostsByScript.get('src/sites/cabeceras-varias/cabeceras-varias.js')) {
  assert.ok(variasRuleHosts.has(h), `${h} está asignado a cabeceras-varias.js en manifest.json pero falta en RULES`);
}
const genericRules = new Map();
for (const match of genericSrc.matchAll(/^\s+'([^']+)':\s*\{\s*content:\s*(null|'[^']+')/gm)) {
  genericRules.set(match[1], match[2] !== 'null');
}
for (const h of manifestHostsByScript.get('src/sites/generico/generic.js')) {
  assert.ok(genericRules.has(h), `${h} está asignado a generic.js en manifest.json pero falta en RULES`);
  const item = mediaEntries.find((m) => m.h === h);
  const expectedStatus = genericRules.get(h) ? 'wall' : 'open';
  assert.equal(item.s, expectedStatus, `popup.js marca ${item.n} como '${item.s}' pero generic.js espera '${expectedStatus}'`);
}

// 5. Documentación (README.md y docs/index.html) sincronizada con el catálogo.
const readmeFlat = readme.replace(/\s+/g, ' ');
const missingReadme = mediaEntries.filter((m) => !readmeFlat.includes(m.n)).map((m) => m.n);
assert.deepEqual(missingReadme, [], `Medios ausentes en README.md: ${missingReadme.join(', ')}`);

// La landing solo lista los medios con muro activo (los demás no se tocan).
const landingFlat = landing.replace(/\s+/g, ' ');
const wallMedia = mediaEntries.filter((m) => m.s === 'wall');
const missingLanding = wallMedia.filter((m) => !landingFlat.includes(m.n)).map((m) => m.n);
assert.deepEqual(missingLanding, [], `Medios con muro ausentes en docs/index.html: ${missingLanding.join(', ')}`);

// 6. Resolución de especificidad: Cinco Días no debe quedar sombreado por El País.
const bySpecificity = [...mediaEntries].sort((a, b) => b.h.length - a.h.length);
const findMedia = (host) => bySpecificity.find((m) => host === m.h || host.endsWith(`.${m.h}`)) || null;
assert.equal(findMedia('cincodias.elpais.com')?.n, 'Cinco Días');
assert.equal(findMedia('elpais.com')?.n, 'El País');
assert.equal(findMedia('amp.elmundo.es')?.n, 'El Mundo');

console.log(`Catálogo coherente: ${mediaEntries.length} medios (${mediaEntries.filter((m) => m.s === 'wall').length} con muro, ${mediaEntries.filter((m) => m.s === 'open').length} abiertos), v${manifest.version}.`);
