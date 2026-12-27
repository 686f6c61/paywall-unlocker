/**
 * Desbloqueo del muro de pago de El Mundo, Expansión y Telva.
 *
 * El Mundo aplica el muro en el cliente con un contador de artículos (módulo
 * `apw`). Cuando se agota, el cuerpo `.ue-c-article__body` queda truncado y el
 * sitio muestra una caja de suscripción. El texto completo sigue disponible en:
 *
 *  1. La versión AMP (`amp.elmundo.es`, enlazada desde `link[rel=amphtml]`),
 *     que publica el cuerpo entero en `div.content`.
 *  2. El `articleBody` del JSON-LD de la página, que también viaja completo.
 *
 * Se usa el AMP como fuente principal y el JSON-LD como respaldo, saneando los
 * nodos mediante lista blanca y verificando que aporten más texto que lo visible.
 */
(() => {
  'use strict';

  if (window.top !== window) return;

  const {
    HOST, isVisible, createFrameScheduler, createReporter, initSite, watchNavigation, clearScrollLock,
    createArticleWatcher, isSafeHttpUrl, sanitizeNode, convertAmpImg, createRemoteBodyLoader,
  } = window.__eeCommon;

  let enabled = false;
  let paywallSeen = false;

  const reporter = createReporter();

  /** Oculta la banda lateral de suscripción. */
  const hideBand = () => {
    document.getElementById('banda_suscripcion')?.setAttribute('data-ee-hidden', '1');
  };

  /**
   * Oculta las cajas del muro y los modales de suscripción de Piano, salvo el
   * propio cuerpo del artículo. Se ocultan fuera del `article` también: el
   * modal de Piano se cuelga en `body`, no dentro del artículo.
   */
  const hideWallBoxes = (article) => {
    const boxes = [
      ...article.querySelectorAll('[class*="paywall"]'),
      ...[...document.querySelectorAll('.tp-modal, [class*="tp-container-inner"], .tp-modal-backdrop')]
        .filter((el) => el !== document.body && el !== document.documentElement),
    ];
    const body = bodyOf(article);
    boxes.forEach((el) => {
      if (el === body || el.contains(body)) return;
      el.setAttribute('data-ee-hidden', '1');
    });
  };

  /**
   * Cuerpo del artículo; si la plantilla no lo marca, el propio artículo.
   * @param {Element} article
   * @returns {Element}
   */
  const bodyOf = (article) => article.querySelector('.ue-article__body, .ue-c-article__body') || article;

  /** Número de párrafos del cuerpo. */
  const countParagraphs = (body) => body.querySelectorAll('p').length;

  /**
   * Sustituye incrustaciones AMP por un enlace http(s), funcional sin runtime AMP.
   * @param {Element} root
   */
  const replaceEmbeds = (root) => {
    root.querySelectorAll('amp-iframe, amp-video, amp-brightcove, amp-twitter, amp-instagram')
      .forEach((el) => {
        const src = el.getAttribute('src') ||
          (el.getAttribute('data-video-id')
            ? `https://players.brightcove.net/${el.getAttribute('data-account') || ''}/default_default/index.html?videoId=${el.getAttribute('data-video-id')}`
            : '');
        if (!src || !isSafeHttpUrl(src)) {
          el.remove();
          return;
        }
        const link = document.createElement('a');
        link.href = src;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.className = 'ee-amp-embed';
        link.textContent = 'Ver contenido incrustado';
        el.replaceWith(link);
      });
  };

  /** Prepara un bloque importado con las clases que espera la plantilla. */
  const prepareBlock = (block) => {
    const clone = document.importNode(block, true);
    if (clone.matches('p') && !clone.classList.contains('ue-c-article__paragraph')) {
      clone.classList.add('ue-c-article__paragraph');
    }
    if (clone.matches('h2, h3') && !clone.classList.contains('ue-c-article__subheadline')) {
      clone.classList.add('ue-c-article__subheadline');
    }
    clone.querySelectorAll('amp-img').forEach((img) => convertAmpImg(img));
    replaceEmbeds(clone);
    sanitizeNode(clone, { prefixIds: true });
    return clone;
  };

  /**
   * Sustituye el cuerpo si el material aporta más texto que lo visible.
   * @param {Element} body
   * @param {Element[]} blocks
   * @returns {boolean}
   */
  const replaceBody = (body, blocks) => {
    const textOf = (nodes) => [...nodes].reduce((sum, el) => sum + el.textContent.length, 0);
    const current = textOf(body.querySelectorAll('p'));
    const incoming = textOf(blocks.filter((el) => el.matches('p')));
    if (incoming <= current * 1.1) return false;

    const fragment = document.createDocumentFragment();
    for (const block of blocks) fragment.appendChild(prepareBlock(block));
    body.replaceChildren(fragment);
    return true;
  };

  const bodyLoader = createRemoteBodyLoader({
    findContainer: () => {
      const article = document.querySelector('article');
      return article ? bodyOf(article) : null;
    },
    extractAmpBlocks: (parsed) => {
      const source = parsed.querySelector('div.content');
      return source
        ? [...source.children].filter((el) => el.matches('p, h2, h3, blockquote, figure'))
        : [];
    },
    applyBlocks: replaceBody,
    onRestored: () => {
      paywallSeen = true;
      const article = document.querySelector('article');
      if (article) hideWallBoxes(article);
      reporter.unlocked();
    },
  });

  /** Desbloquea el artículo y pide el cuerpo cuando hace falta. */
  const unlock = () => {
    if (!enabled || !document.body) return;

    const article = document.querySelector('article');
    if (!article) {
      reporter.idle();
      return;
    }

    // Plantillas de opinión: el muro oculta fragmentos con `.hidden-content`.
    article.querySelectorAll('p .hidden-content').forEach((el) => {
      el.classList.remove('hidden-content');
      paywallSeen = true;
    });

    hideBand();
    hideWallBoxes(article);
    // Si el muro había abierto un modal de Piano, al ocultarlo se quita el
    // bloqueo que deja el scroll: sin esto la página no se puede mover.
    const modalVisible = [...document.querySelectorAll('.tp-modal')]
      .some((el) => el !== document.body && el !== document.documentElement &&
        !el.hasAttribute('data-ee-hidden') && isVisible(el));
    if (!modalVisible) clearScrollLock();
    document.documentElement.dataset.eeUnlocker = 'on';

    // Un cuerpo con pocos párrafos puede estar truncado por el muro duro. Se
    // cuentan solo los del cuerpo: el artículo también incluye relacionados.
    if (countParagraphs(bodyOf(article)) <= 3) bodyLoader.load();

    if (paywallSeen) reporter.unlocked();
  };

  const scheduleUnlock = createFrameScheduler(unlock);

  const watcher = createArticleWatcher({
    findTarget: () => document.querySelector('article'),
    observe: {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class'],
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
    unlock();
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
    const article = document.querySelector('article');
    sendResponse({
      enabled,
      host: HOST,
      article: Boolean(article),
      paywall: paywallSeen,
      source: document.documentElement.dataset.eeAmp ? 'amp'
        : document.documentElement.dataset.eeJson ? 'json'
          : (paywallSeen ? 'dom' : null),
      paragraphs: article ? countParagraphs(bodyOf(article)) : 0,
    });
  });

  initSite(HOST, mount);
})();
