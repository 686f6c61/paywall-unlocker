/**
 * Shim del mundo de la página para Vozpópuli.
 *
 * Se carga como recurso web-accessible (`<script src="chrome-extension://…">`)
 * porque la CSP del sitio bloquea los `<script>` inline y las URLs `blob:`,
 * pero Chrome permite los scripts servidos desde la propia extensión.
 *
 * Qué neutraliza (ver `src/vozpopuli.js` para el detalle del muro):
 *  1. La redirección de arranque a `/registro?next=…` del núcleo
 *     `vp-consent-core`: filtra `location.replace`, `location.assign` y el
 *     setter de `location.href` para las rutas del muro.
 *  2. La guardia TCF de `consent-loader.js`: publica un `__tcfapi` propio que
 *     entrega un estado "consentido" (todos los propósitos IAB en `true`).
 *
 * Se ejecuta antes que `consent-loader.js` (se inyecta a `document_start`) y
 * se reinstala si el sitio sustituye el stub durante los primeros segundos.
 */
(() => {
  'use strict';

  if (window.__eeVpShim) return;
  window.__eeVpShim = true;

  /** Rutas del muro que no deben abrirse nunca. */
  const BLOCKED = ['/registro'];

  /** Comprueba si `value` apunta a una ruta del muro en el mismo origen. */
  const isBlocked = (value) => {
    if (typeof value !== 'string') return false;
    try {
      const url = new URL(value, location.href);
      if (url.origin !== location.origin) return false;
      const path = url.pathname.replace(/\/+$/, '') || '/';
      return BLOCKED.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
    } catch {
      return false;
    }
  };

  // 1) Navegación del muro: se intercepta en las tres vías que usa el núcleo.
  for (const method of ['replace', 'assign']) {
    const original = location[method].bind(location);
    try {
      Object.defineProperty(location, method, {
        configurable: true,
        value: (value, ...rest) => (isBlocked(String(value)) ? undefined : original(value, ...rest)),
      });
    } catch {
      /* No configurable: lo cubre el shim de __tcfapi. */
    }
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(Location.prototype, 'href');
    if (descriptor?.set) {
      Object.defineProperty(location, 'href', {
        configurable: true,
        get: () => location.toString(),
        set: (value) => {
          if (!isBlocked(String(value))) descriptor.set.call(location, value);
        },
      });
    }
  } catch {
    /* Sin setter accesible: se sigue con las otras vías. */
  }

  // 2) `__tcfapi` optimista: todos los propósitos IAB consentidos.
  const purposes = {};
  for (let id = 1; id <= 24; id++) purposes[id] = true;

  const tcData = (listenerId) => ({
    gdprApplies: true,
    tcString: '',
    tcfPolicyVersion: 4,
    cmpId: 7,
    cmpVersion: 1,
    eventStatus: 'tcloaded',
    cmpStatus: 'loaded',
    listenerId,
    isServiceSpecific: true,
    useNonStandardTexts: false,
    publisherCC: 'ES',
    purpose: { consents: { ...purposes }, legitimateInterests: { ...purposes } },
    vendor: { consents: {}, legitimateInterests: {} },
    purposeOneTreatment: false,
  });

  let nextId = 1;
  const tcf = (command, version, callback) => {
    if (typeof callback !== 'function') return;
    if (command === 'ping') {
      callback({ gdprApplies: true, cmpLoaded: true, cmpStatus: 'loaded' }, true);
    } else if (command === 'getTCData') {
      callback(tcData(0), true);
    } else if (command === 'addEventListener') {
      callback(tcData(nextId++), true);
    }
  };
  tcf.stub = true;
  tcf.stubVersion = 2;
  // Impide que el puente TCF del propio loader lo sustituya.
  tcf.vpBridge = true;

  // Solo se instala si el sitio aún no tiene una API real.
  if (typeof window.__tcfapi !== 'function' || window.__tcfapi.vpBridge !== true) {
    window.__tcfapi = tcf;
  }

  // Si el loader o Didomi reinstalan su propio stub durante el arranque, se
  // recupera en cada intento durante los primeros segundos.
  let tries = 0;
  const timer = setInterval(() => {
    tries += 1;
    if (window.__tcfapi !== tcf && !(window.__tcfapi && window.__tcfapi.stub === false)) {
      window.__tcfapi = tcf;
    }
    if (tries >= 40) clearInterval(timer);
  }, 250);

  // Expuesto para que el content script sepa que el shim está activo.
  window.__eeVpShimState = { isBlocked };
})();
