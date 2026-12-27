/**
 * Desbloqueo del muro de pago de ABC y regionales de Vocento.
 *
 * Vocento usa dos niveles:
 *
 *  1. Muro blando: el HTML trae el resto del artículo en nodos `.paywall` con
 *     el atributo `hidden`, y un componente `<ev-paywall>` pinta la oferta.
 *     Basta con destapar los nodos y ocultar el componente.
 *
 *  2. Muro duro: tras varias visitas el servidor solo entrega el primer
 *     párrafo y no manda bloque oculto. La versión AMP del mismo artículo
 *     (`_amp.html`, enlazada desde `link[rel=amphtml]`) o el JSON-LD sirven el
 *     texto completo, así que se descargan y se repone el cuerpo.
 */
(() => {
  'use strict';

  if (window.top !== window) return;

  const {
    HOST, clearScrollLock, createFrameScheduler, createReporter, initSite, watchNavigation,
    createArticleWatcher, sanitizeNode, convertAmpImg, createRemoteBodyLoader,
  } = window.__eeCommon;

  let enabled = false;
  let paywallSeen = false;

  const reporter = createReporter();

  /** Oculta la oferta de pago incrustada sin quitarla del DOM. */
  const hideOffer = () => {
    document.querySelectorAll('ev-paywall').forEach((el) => {
      el.setAttribute('data-ee-hidden', '1');
    });
  };

  /**
   * Destapa el muro blando.
   *
   * En El Comercio y La Gaceta las variantes nuevas usan `.paywall` sin el
   * atributo `hidden` (clase `pw-open` o directamente visible) dentro del
   * propio cuerpo; antes solo se buscaba `.paywall[hidden]`.
   * @returns {boolean} si había contenido oculto o marcado como muro.
   */
  const revealHiddenContent = () => {
    const blocks = document.querySelectorAll('.paywall');
    if (!blocks.length) return false;
    let hadWall = false;
    blocks.forEach((el) => {
      if (el.closest('ev-paywall')) return;
      if (el.hidden || el.getAttribute('aria-hidden') === 'true' || /\bpw-open\b/.test(el.className)) {
        hadWall = true;
      }
      el.hidden = false;
      el.removeAttribute('aria-hidden');
    });
    return hadWall;
  };

  /**
   * Localiza el contenedor del cuerpo (la plantilla incluye varios `.v-d`,
   * como relacionadas o piezas vacías; se elige el que contiene párrafos).
   * @returns {Element|null}
   */
  const findContainer = () => [...document.querySelectorAll('.v-d')]
    .find((el) => el.querySelector('p.v-d-p')) || null;

  /** Sustituye el cuerpo si el material aporta más texto que lo visible. */
  const replaceBody = (container, content) => {
    const textOf = (nodes) => [...nodes].reduce((sum, el) => sum + el.textContent.length, 0);
    const currentLength = textOf(container.querySelectorAll('p.v-d-p'));
    const incomingLength = textOf(content.filter((el) => el.matches('p')));
    if (incomingLength <= currentLength * 1.1) return false;

    const clones = [];
    for (const block of content) {
      const clone = document.importNode(block, true);
      if (clone.matches('p')) clone.classList.add('v-d-p');
      clone.querySelectorAll('amp-img').forEach((img) => convertAmpImg(img, { withClass: true }));
      sanitizeNode(clone);
      clones.push(clone);
    }
    if (!clones.length) return false;

    // Se conservan los hijos que no son texto ni cajas (autor, anuncios) y se
    // reconstruye el cuerpo detrás de ellos.
    const preserved = [...container.children].filter((el) =>
      !el.matches('p.v-d-p, .paywall') && !el.querySelector('p.v-d-p'));
    container.replaceChildren(...preserved, ...clones);
    return true;
  };

  const bodyLoader = createRemoteBodyLoader({
    findContainer,
    extractAmpBlocks: (parsed) => {
      const source = parsed.querySelector('div.v-d');
      return source
        ? [...source.children].filter((el) =>
          el.matches('p.v-d-p, figure.v-a-img-c, h2, h3, ul, ol, blockquote'))
        : [];
    },
    applyBlocks: replaceBody,
    onRestored: () => {
      paywallSeen = true;
      reporter.unlocked();
    },
  });

  /** Número de párrafos del cuerpo. */
  const countParagraphs = (container) => container.querySelectorAll('p.v-d-p').length;

  /** Desbloquea el artículo y, si el muro es duro, pide AMP o JSON-LD. */
  const unlock = () => {
    if (!enabled || !document.body) return;

    const container = findContainer();
    if (!container) {
      reporter.idle();
      return;
    }

    if (revealHiddenContent()) paywallSeen = true;
    hideOffer();

    if (countParagraphs(container) <= 2) bodyLoader.load();

    document.documentElement.dataset.eeUnlocker = 'on';
    clearScrollLock();
    if (paywallSeen) reporter.unlocked();
  };

  const scheduleUnlock = createFrameScheduler(unlock);

  const watcher = createArticleWatcher({
    findTarget: findContainer,
    observe: {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['hidden'],
    },
    onMutate: scheduleUnlock,
    onDetach: () => navigate(),
  });

  /** Navegación interna o sustitución del artículo. */
  const navigate = () => {
    paywallSeen = false;
    bodyLoader.reset();
    reporter.reset();
    watcher.seek();
    scheduleUnlock();
  };

  /** Arranca la vigilancia; se llama una vez se sabe que el sitio está activado. */
  const mount = () => {
    enabled = true;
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
    const container = findContainer();
    sendResponse({
      enabled,
      host: HOST,
      article: Boolean(container),
      paywall: paywallSeen,
      source: document.documentElement.dataset.eeAmp ? 'amp'
        : document.documentElement.dataset.eeJson ? 'json'
          : (paywallSeen ? 'dom' : null),
      paragraphs: container ? countParagraphs(container) : 0,
    });
  });

  initSite(HOST, mount);
})();
