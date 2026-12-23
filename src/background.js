/**
 * Service worker: distintivo de la extensión y contador de artículos.
 *
 * Todas las escrituras del contador pasan por una cola para que dos pestañas
 * simultáneas no se pisen (leer-modificar-escribir sin bloqueo perdería
 * incrementos). El content script solo envía mensajes.
 */

const TOTAL_KEY = 'unlockedCount';
const COUNTED_KEY = 'countedUrls';
const TODAY_KEY = 'unlockedToday';
const DAY_KEY = 'unlockedDay';

/** Fecha local en formato AAAA-MM-DD. */
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Tope de URL recordadas; con 200 se recontaban artículos antiguos. */
const MAX_COUNTED_URLS = 1000;

/** Tope del diagnóstico para que no crezca mientras vive el service worker. */
const MAX_DIAGNOSTIC = 100;

/** Cola de escritura: cada tarea espera a la anterior. */
let queue = Promise.resolve();

/**
 * Encola una escritura y devuelve su resultado. La cola en sí nunca queda
 * rechazada, para que un fallo no frene las tareas siguientes.
 * @param {() => Promise<*>} task
 * @returns {Promise<*>}
 */
const enqueue = (task) => {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
};

/** Diagnóstico acotado, accesible desde las pruebas. */
const diagnostic = { calls: [], errors: [], unlocked: 0 };

/** @param {Array} list @param {string} item */
const remember = (list, item) => {
  if (list.length >= MAX_DIAGNOSTIC) list.shift();
  list.push(item);
};
self.__ee = diagnostic;

/**
 * Pinta el distintivo de una pestaña concreta.
 * @param {number} tabId
 * @param {string} text
 * @param {string} color
 */
const setBadge = (tabId, text, color) => {
  chrome.action.setBadgeBackgroundColor({ tabId, color }).catch((e) => remember(diagnostic.errors, String(e)));
  chrome.action.setBadgeText({ tabId, text }).catch((e) => remember(diagnostic.errors, String(e)));
  remember(diagnostic.calls, `${tabId}:${text}`);
};

/**
 * Registra un fallo en el diagnóstico acotado: si la URL o el mensaje no son
 * válidos queda constancia en lugar de perderse sin rastro.
 * @param {unknown} error
 */
const recordError = (error) => remember(diagnostic.errors, String(error).slice(0, 160));

/**
 * Normaliza una URL de artículo sin hash ni parámetros de seguimiento.
 * Solo admite http(s): cualquier otro esquema o valor no textual se rechaza.
 * @param {unknown} raw
 * @returns {string} URL canónica o cadena vacía si no es válida.
 */
const canonicalUrl = (raw) => {
  if (typeof raw !== 'string' || raw.length > 2048) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return '';
  }
};

/**
 * Suma una URL al contador una sola vez.
 * @param {string} rawUrl
 * @returns {Promise<void>}
 */
const countUrl = (rawUrl) => enqueue(async () => {
  const url = canonicalUrl(rawUrl);
  if (!url) throw new Error('URL de contador no válida');
  const stored = await chrome.storage.local.get([COUNTED_KEY, TOTAL_KEY, TODAY_KEY, DAY_KEY]);
  const counted = Array.isArray(stored[COUNTED_KEY]) ? stored[COUNTED_KEY] : [];
  if (counted.includes(url)) return;

  const day = today();
  const todayCount = stored[DAY_KEY] === day ? Number(stored[TODAY_KEY]) || 0 : 0;

  await chrome.storage.local.set({
    [COUNTED_KEY]: [url, ...counted].slice(0, MAX_COUNTED_URLS),
    [TOTAL_KEY]: (Number(stored[TOTAL_KEY]) || 0) + 1,
    [TODAY_KEY]: todayCount + 1,
    [DAY_KEY]: day,
  });
}).catch(recordError);

/**
 * Indica si el remitente del mensaje es una pestaña de un host cubierto.
 *
 * Los content scripts solo se inyectan en esos hosts, así que cualquier otro
 * remitente (una extensión ajena, una página no cubierta o un subframe de
 * anuncios incrustado en un medio) se ignora sin efecto. El popup también es
 * remitente legítimo: no tiene `sender.tab` y su origen es la propia extensión.
 * @param {chrome.runtime.MessageSender} sender
 * @returns {boolean}
 */
const isTrustedSender = (sender) => {
  if (sender.id !== chrome.runtime.id) return false;
  if (!sender.tab) return true;
  if (sender.frameId !== undefined && sender.frameId !== 0) return false;
  let host = '';
  try {
    host = new URL(sender.url || sender.tab.url || '').hostname;
  } catch {
    return false;
  }
  return Boolean(host) && isCovered(host);
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const tabId = sender.tab?.id;
  if (!message || typeof message !== 'object' || !isTrustedSender(sender)) return;

  if (message.type === 'unlocked' && tabId !== undefined) {
    const url = canonicalUrl(message.url);
    if (!url) {
      recordError('unlocked con URL no válida');
      return;
    }
    diagnostic.unlocked++;
    countUrl(url);
    setBadge(tabId, 'ON', '#1f7a3f');
    return;
  }

  if (message.type === 'resetCount') {
    // Pasa por la misma cola que los incrementos para no pisarlos ni ser pisado.
    enqueue(() => chrome.storage.local.set({
      [TOTAL_KEY]: 0, [TODAY_KEY]: 0, [COUNTED_KEY]: [], [DAY_KEY]: today(),
    })).then(() => sendResponse({ ok: true }), (error) => {
      recordError(error);
      sendResponse({ ok: false });
    });
    return true;
  }

  if (message.type === 'idle' && tabId !== undefined) {
    setBadge(tabId, '', '#1f7a3f');
  }
});

/**
 * Hosts cubiertos, tomados del manifest para no tocar el distintivo fuera de
 * ellos. De cada patrón (`*://*.dominio/*`) se queda el dominio sin el `*.`.
 * @param {Array<{matches: string[]}>} contentScripts
 * @returns {string[]}
 */
const coveredHosts = (contentScripts) => [...new Set(
  contentScripts.flatMap((entry) => entry.matches)
    .map((pattern) => pattern.slice(pattern.indexOf('://') + 3).split('/')[0].replace(/^\*\./, ''))
)];

const COVERED = coveredHosts(chrome.runtime.getManifest().content_scripts);

/** Un subdominio (`cincodias.elpais.com`, `amp.elmundo.es`) también está cubierto. */
const isCovered = (host) => COVERED.some((covered) => host === covered || host.endsWith(`.${covered}`));

// Al confirmarse una navegación a otra página se retira el distintivo anterior.
// Chrome ya lo restablece por su cuenta al navegar; esto lo garantiza aunque
// deje de hacerlo. Los subframes (por ejemplo, el AMP de El Mundo) también
// emiten `loading` y no deben apagarlo.
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status !== 'loading' || !changeInfo.url) return;
  let host = '';
  try {
    host = new URL(changeInfo.url).hostname;
  } catch {
    return;
  }
  if (isCovered(host)) setBadge(tabId, '', '#1f7a3f');
});
