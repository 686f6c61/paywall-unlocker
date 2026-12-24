/**
 * Desbloqueo del muro de consentimiento de Vozpópuli.
 *
 * Qué hace el muro (comprobado en diciembre de 2026): no hay muro de pago. El
 * sitio publica la noticia completa en el HTML (`.post-container`) y un script
 * propio en `<head>`, dentro del núcleo `vp-consent-core`, empuja al lector a
 * `/registro?next=<noticia>` cuando ha rechazado las cookies y no tiene
 * sesión. La regla es puramente local y vive en el mundo de la página:
 *
 *  1. Un fragmento inline del `<head>` comprueba la cookie `euconsent-v2`
 *     (rechazo guardado) y, si no hay `localStorage.vp_user`, llama a
 *     `location.replace('/registro?next=…')`. Se ejecuta antes de que cargue
 *     cualquier recurso externo, así que no da tiempo a inyectar un shim.
 *  2. Cuando Didomi comunica una decisión, la guardia TCF registrada con
 *     `__tcfapi('addEventListener')` repite la regla y vuelve a navegar.
 *
 * La extensión no finge una sesión ni toca cookies: cancela la navegación a
 * `/registro` desde la Navigation API del content script (el mundo aislado
 * comparte la navegación del documento, así que `event.preventDefault()` frena
 * también el `location.replace` del mundo principal) y además inyecta el shim
 * `src/sites/vozpopuli/vozpopuli-page.js` en el mundo principal para neutralizar la guardia
 * TCF y la redirección de arranque en los casos lentos (Didomi, bfcache).
 *
 * El resultado es que la noticia se queda en pantalla, completa, sin red.
 */
(() => {
  'use strict';

  if (window.top !== window) return;

  const {
    HOST, isHostDisabled, createReporter, initSite, watchNavigation, createArticleWatcher, createFrameScheduler,
  } = window.__eeCommon;

  /** Ruta del muro cuya navegación se cancela. */
  const BLOCKED_PATH = /^\/registro(?:\/|$)/;

  /**
   * Cancela las navegaciones del documento hacia `/registro`.
   *
   * El content script comparte el documento con la página: la Navigation API
   * le entrega el mismo evento `navigate` que a la página, también cuando la
   * navegación la inicia `location.replace` desde el mundo principal.
   */
  const guardRegisterNavigation = () => {
    const navigation = window.navigation;
    if (!navigation?.addEventListener) return () => {};
    const onNavigate = (event) => {
      if (event.navigationType !== 'replace') return;
      try {
        const path = new URL(event.destination?.url || '', location.href).pathname;
        if (BLOCKED_PATH.test(path)) event.preventDefault();
      } catch {
        /* URL no válida: no se toca. */
      }
    };
    navigation.addEventListener('navigate', onNavigate);
    return () => navigation.removeEventListener('navigate', onNavigate);
  };

  // La guarda se instala ya, antes de que `initSite` (asíncrono) confirme el
  // interruptor: el fragmento inline del `<head>` redirige antes que nadie.
  // Si el sitio está desactivado, se retira junto con la instalación.
  const releaseGuard = guardRegisterNavigation();

  /**
   * Inyecta el shim en el mundo de la página.
   *
   * Es un recurso web-accessible porque la CSP del sitio bloquea los scripts
   * inline y `blob:` pero permite `chrome-extension://<id>/`. No llega a tiempo
   * de adelantarse al fragmento inline del `<head>` (eso lo cubre
   * `guardRegisterNavigation`), pero sí neutraliza la guardia TCF y refuerza la
   * redirección cuando Didomi o una restauración de bfcache vuelven a decidir.
   */
  const installShim = () => {
    if (document.getElementById('ee-vozpopuli-shim')) return;
    try {
      const script = document.createElement('script');
      script.id = 'ee-vozpopuli-shim';
      script.src = chrome.runtime.getURL('src/sites/vozpopuli/vozpopuli-page.js');
      (document.head || document.documentElement).appendChild(script);
    } catch {
      /* Sin recurso web-accessible, la guarda de navegación sigue activa. */
    }
  };

  let enabled = false;
  const reporter = createReporter();

  /** Cuerpo del artículo: el HTML lo entrega entero. */
  const findBody = () => document.querySelector('.post-container');

  /** La propia página de registro no es un artículo. */
  const isRegisterPage = () => {
    const path = location.pathname.replace(/\/+$/, '') || '/';
    return path === '/registro' || path.startsWith('/registro/');
  };

  /** Marca el artículo como desbloqueado si está en el DOM. */
  const unlock = () => {
    if (!enabled || !document.body || isRegisterPage()) return;
    const body = findBody();
    if (!body) {
      reporter.idle();
      return;
    }
    document.documentElement.dataset.eeUnlocker = 'on';
    reporter.unlocked();
  };

  const scheduleUnlock = createFrameScheduler(unlock);

  const watcher = createArticleWatcher({
    findTarget: findBody,
    observe: { childList: true, subtree: true },
    onMutate: scheduleUnlock,
    onDetach: () => navigate(),
  });

  /** Navegación interna o sustitución del artículo. */
  const navigate = () => {
    reporter.reset();
    watcher.seek();
    unlock();
  };

  /** Arranca la vigilancia cuando el sitio está activado. */
  const mount = () => {
    enabled = true;
    installShim();

    watcher.seek();
    unlock();

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', scheduleUnlock, { once: true });
    }
    window.addEventListener('load', scheduleUnlock);
    window.addEventListener('pageshow', scheduleUnlock);
    watchNavigation(navigate);
  };

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'status') return;
    const body = findBody();
    const article = Boolean(body) && !isRegisterPage();
    sendResponse({
      enabled,
      host: HOST,
      article: Boolean(body) || isRegisterPage(),
      paywall: article,
      source: article ? 'dom' : null,
      paragraphs: body ? body.querySelectorAll('p').length : 0,
    });
  });

  // `initSite` solo invoca el callback si el sitio está activado; si no, la
  // guarda instalada al arrancar debe retirarse para respetar el interruptor.
  // Se repite la lectura de `disabledHosts` con la misma regla que `initSite`
  // porque el callback no informa de si llegó a arrancar.
  let started = false;
  initSite(HOST, () => {
    started = true;
    mount();
  });
  chrome.storage.local.get('disabledHosts')
    .then((stored) => {
      const disabled = Array.isArray(stored.disabledHosts) ? stored.disabledHosts : [];
      if (!started && isHostDisabled(HOST, disabled)) releaseGuard();
    })
    .catch(() => {});
})();
