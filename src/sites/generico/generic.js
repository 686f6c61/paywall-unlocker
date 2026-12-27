/**
 * Desbloqueo para medios cuyo muro es de presentación o no está activo.
 *
 * El Debate publica gratis (`isAccessibleForFree: true`) y Eldiario alterna el
 * cuerpo con clases de cierre sobre `.c-content`; en ambos casos el texto
 * completo está en el HTML. Este script se parametriza por host: si no hay
 * regla de contenido (`content: null`), solo mantiene el interruptor para el
 * popup y no modifica el DOM ni registra observadores.
 */
(() => {
  'use strict';

  if (window.top !== window) return;

  const {
    HOST, clearScrollLock, isVisible, createFrameScheduler, createReporter, initSite, watchNavigation, createArticleWatcher,
  } = window.__eeCommon;

  const RULES = {
    'eldebate.com': { content: null },
    'huffingtonpost.es': { content: null },
    'larazon.es': { content: null },
    'libertaddigital.com': { content: null },
    'okdiario.com': { content: null },
    'theobjective.com': { content: null },
    'marca.com': { content: null },
    'relevo.com': { content: null },
    'semana.es': { content: null },
    'lecturas.com': { content: null },
    'sport.es': { content: null },
    'estadiodeportivo.com': { content: null },
    'muyinteresante.es': { content: null },
    'computerhoy.20minutos.es': { content: null },
    'xataka.com': { content: null },
    'directoalpaladar.com': { content: null },
    'vitonica.com': { content: null },
    'jotdown.es': { content: null },
    'letraslibres.com': { content: null },
    'zendalibros.com': { content: null },
    'elindependiente.com': { content: null },
    'infolibre.es': { content: null },
    'ctxt.es': { content: null },
    'elplural.com': { content: null },
    'publico.es': {
      content: 'article',
      closedClasses: ['line-clamp', 'is-closed'],
      boxes: '[id*="paywall"], [class*="paywall"]',
    },
    'eldiario.es': {
      content: '.c-content',
      closedClasses: ['--closed', 'paywall', 'is-closed'],
      boxes: '[class*="paywall"], [data-paywall]',
    },
  };

  const RULE = Object.entries(RULES)
    .find(([host]) => HOST === host || HOST.endsWith(`.${host}`))?.[1];
  if (!RULE) return;

  let enabled = false;
  let paywallSeen = false;

  const reporter = createReporter();

  /** Quita el cierre del contenedor y oculta las cajas de suscripción. */
  const unlock = () => {
    if (!enabled || !RULE.content || !document.body) return;

    const root = document.querySelector(RULE.content);
    if (!root) {
      reporter.idle();
      return;
    }

    document.documentElement.dataset.eeUnlocker = 'on';

    const closing = [...root.classList]
      .filter((name) => RULE.closedClasses.some((fragment) => name.includes(fragment)));
    const hadMaxHeight = Boolean(root.style.maxHeight && root.style.maxHeight !== 'none');
    paywallSeen ||= closing.length > 0 || root.hidden || hadMaxHeight;

    closing.forEach((name) => root.classList.remove(name));
    root.removeAttribute('hidden');
    if (hadMaxHeight) root.style.maxHeight = 'none';

    const boxes = [...document.querySelectorAll(RULE.boxes)]
      .filter((box) => box !== root && !box.contains(root));
    paywallSeen ||= boxes.some((box) => !box.hasAttribute('data-ee-hidden') && isVisible(box));
    boxes.forEach((box) => box.setAttribute('data-ee-hidden', '1'));

    clearScrollLock();
    if (paywallSeen) reporter.unlocked();
  };

  const scheduleUnlock = createFrameScheduler(unlock);

  const watcher = RULE.content ? createArticleWatcher({
    findTarget: () => document.querySelector(RULE.content),
    observe: {
      attributes: true,
      attributeFilter: ['class', 'hidden', 'style'],
    },
    onMutate: scheduleUnlock,
    onDetach: () => navigate(),
  }) : null;

  /** Navegación interna o sustitución del artículo. */
  const navigate = () => {
    paywallSeen = false;
    reporter.reset();
    watcher?.seek();
    unlock();
  };

  /** Arranca la vigilancia; en medios abiertos no toca el DOM ni registra listeners. */
  const mount = () => {
    enabled = true;
    if (!RULE.content) return;

    document.documentElement.dataset.eeUnlocker = 'on';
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
    const root = RULE.content ? document.querySelector(RULE.content) : null;
    sendResponse({
      enabled,
      host: HOST,
      article: RULE.content ? Boolean(root) : null,
      open: !RULE.content,
      paywall: paywallSeen,
      source: paywallSeen ? 'dom' : null,
      paragraphs: root ? root.querySelectorAll('p').length : 0,
    });
  });

  initSite(HOST, mount);
})();
