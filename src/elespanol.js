/**
 * Desbloqueo del muro de pago de EL ESPAÑOL y cabeceras del grupo.
 *
 * Cómo funciona el muro (comprobado en noviembre de 2026): el servidor entrega
 * el artículo completo dentro de `.content-not-granted-paywall`, pero el CSS
 * oculta todo lo que sigue a `.full-suscriptor-container` mientras el atributo
 * `data-user-access` del nodo `.Story` valga `false`. El muro es, por tanto,
 * puramente de presentación: basta con poner ese atributo en `true` para que
 * las reglas del propio sitio muestren el texto y escondan la oferta.
 *
 * Este script:
 *  1. Fuerza `data-user-access="true"` lo antes posible y lo restaura si el
 *     sitio lo revierte.
 *  2. Retira bloqueos de scroll y desenfoques residuales.
 *  3. Cierra los modales de suscripción que el sitio abre automáticamente.
 *  4. Avisa al service worker para el contador y el distintivo.
 *
 * No se toca la cookie de suscripción ni se piden datos: el desbloqueo es
 * local y desaparece al desactivar la extensión.
 */
(() => {
  'use strict';

  // En iframes de anuncios no hay artículo; el trabajo solo tiene sentido arriba.
  if (window.top !== window) return;

  const {
    HOST, isVisible, createFrameScheduler, createReporter, initSite, watchNavigation, createArticleWatcher,
  } = window.__eeCommon;

  /** Ventana durante la que se cierran solos los modales que abre el sitio. */
  const AUTO_DISMISS_MS = 8000;

  let enabled = false;
  let autoDismissUntil = 0;
  let loginOpen = false;
  let paywallSeen = false;

  const reporter = createReporter();

  /** Indica si queda algún modal de pago a la vista. */
  const paywallModalVisible = () =>
    [...document.querySelectorAll('.tp-modal, .modal-upsell, [class*="paywall-modal"]')]
      .some((el) => !el.hasAttribute('data-ee-hidden') && isVisible(el));

  /**
   * Muestra el artículo completo.
   *
   * Se limita a alinear el DOM con el estado de un suscriptor. El CSS del
   * propio medio se encarga del resto, de modo que el diseño, las imágenes y
   * los componentes incrustados conservan su aspecto original.
   */
  const unlock = () => {
    if (!enabled || !document.body) return;

    const story = document.querySelector('.Story');
    if (!story && !document.querySelector('.content-not-granted-paywall')) {
      reporter.idle();
      return;
    }

    // Solo se avisa y se cuenta cuando el artículo llegaba con muro. Se mira
    // antes de tocar el atributo: el bloque de muro es la señal fiable; la
    // simple ausencia de `data-user-access` también se da en artículos gratis.
    if (story && (story.getAttribute('data-user-access') === 'false' ||
      document.querySelector('.content-not-granted-paywall'))) {
      paywallSeen = true;
    }

    if (story && story.getAttribute('data-user-access') !== 'true') {
      story.setAttribute('data-user-access', 'true');
    }

    document.documentElement.dataset.eeUnlocker = 'on';

    // Refuerzo por si el atributo no llega a aplicarse (variantes del grupo).
    // Con el acceso abierto no se vuelve a ocultar el modal que lo contiene.
    document.querySelectorAll('.full-suscriptor-container').forEach((el) => {
      el.setAttribute('data-ee-hidden', '1');
    });
    if (!loginOpen) {
      document.querySelectorAll('.modal-upsell').forEach((el) => {
        el.setAttribute('data-ee-hidden', '1');
      });
    }

    // Solo se tocan los nodos que traen desenfoque o recorte en línea.
    document.querySelectorAll(
      '.article-body__content[style], .article-body__content [style*="filter"], ' +
      '.article-body__content [style*="max-height"]'
    ).forEach((el) => {
      if (el.style.filter && el.style.filter !== 'none') el.style.filter = 'none';
      if (el.style.maxHeight && el.style.maxHeight !== 'none') el.style.maxHeight = 'none';
    });

    // Dentro ya se comprueba que no quede un modal legítimo delante.
    clearScrollLock();
    dismissPaywallModals();
    if (paywallSeen) reporter.unlocked();
  };

  /** Agenda una única pasada de desbloqueo por fotograma. */
  const scheduleUnlock = createFrameScheduler(unlock);

  /**
   * Devuelve el scroll a la página mientras no haya un modal legítimo delante.
   * Solo actúa sobre estilos inline para no pisar el diseño del medio.
   */
  const clearScrollLock = () => {
    if (paywallModalVisible()) return;
    for (const el of [document.documentElement, document.body]) {
      if (!el) continue;
      if (el.style.overflow.includes('hidden')) el.style.overflow = '';
      if (el.style.position === 'fixed') el.style.position = '';
    }
    for (const cls of ['tp-modal-open', 'modal-open', 'no-scroll']) {
      document.body?.classList.remove(cls);
      document.documentElement.classList.remove(cls);
    }
  };

  /**
   * Cierra los modales de suscripción automáticos.
   *
   * Se distinguen de los de acceso por su contenido (oferta, precio, iframe de
   * pago). Solo se cierran durante los primeros segundos de vida de la página
   * para no interferir si la persona abre el formulario de acceso a propósito.
   */
  const dismissPaywallModals = () => {
    if (loginOpen || Date.now() > autoDismissUntil) return;

    const candidates = document.querySelectorAll(
      '.modal-upsell, .tp-modal, [class*="paywall-modal"], [id*="paywall-modal"]'
    );

    for (const modal of candidates) {
      if (modal.hasAttribute('data-ee-hidden') || !isVisible(modal)) continue;

      const text = modal.textContent || '';
      const looksLikeOffer = /suscr[ií]b|premium|oferta|6,99|eur|€/i.test(text) ||
        Boolean(modal.querySelector('iframe[src*="offer"], iframe[src*="tinypass"], iframe[src*="checkout"]'));
      if (!looksLikeOffer) continue;

      // Se prefiere el botón real de cierre; el atributo es el último recurso.
      const close = modal.querySelector(
        'button.tp-close, .tp-close, .modal-upsell__close, ' +
        'button[aria-label*="cerrar" i], [role="button"][aria-label*="cerrar" i]'
      );
      if (close instanceof HTMLElement && isVisible(close)) close.click();

      requestAnimationFrame(() => {
        if (!isVisible(modal)) return;
        modal.setAttribute('data-ee-hidden', '1');
        clearScrollLock();
      });
    }
  };

  /**
   * Al pulsar un control de acceso se destapan los modales reutilizados.
   *
   * Piano reaprovecha el mismo nodo para la oferta y para el login. Sin esto,
   * la marca de ocultación dejaría el formulario invisible hasta recargar.
   * @param {MouseEvent} event
   */
  const revealLoginControls = (event) => {
    if (Date.now() < autoDismissUntil) return;

    const control = event.target instanceof Element
      ? event.target.closest('a, button, [class*="login"], [role="button"]')
      : null;
    if (!control) return;

    const hint = [control.textContent, control.id, control.className,
      control.dataset.type, control.dataset.subtype, control.getAttribute('aria-label'),
      control.getAttribute('href')].join(' ');
    if (!/login|iniciar|acces|entrar|suscr|cuenta/i.test(hint)) return;

    loginOpen = true;
    document.querySelectorAll(
      '.tp-modal[data-ee-hidden], .modal-upsell[data-ee-hidden], [class*="paywall-modal"][data-ee-hidden]'
    ).forEach((el) => el.removeAttribute('data-ee-hidden'));
  };

  /** Vigila la aparición de modales durante la ventana de cierre automático. */
  const watchModals = () => {
    if (!document.body) return;
    const observer = new MutationObserver(dismissPaywallModals);
    observer.observe(document.body, { childList: true, subtree: true });
    window.setTimeout(() => observer.disconnect(), AUTO_DISMISS_MS + 1000);
  };

  // El artículo puede llegar después (document_start) o cambiar de estado si el
  // propio medio reevalúa el acceso.
  const watcher = createArticleWatcher({
    findTarget: () => document.querySelector('.Story'),
    observe: { attributes: true, attributeFilter: ['data-user-access'] },
    onMutate: scheduleUnlock,
    onDetach: () => navigate(),
  });

  /** Navegación interna (Marfeel cambia el contenido sin recargar) o sustitución del artículo. */
  const navigate = () => {
    autoDismissUntil = Date.now() + AUTO_DISMISS_MS;
    paywallSeen = false;
    loginOpen = false;
    reporter.reset();
    watcher.seek();
    scheduleUnlock();
  };

  /** Arranca la vigilancia; se llama una vez se sabe que el sitio está activado. */
  const mount = () => {
    enabled = true;
    autoDismissUntil = Date.now() + AUTO_DISMISS_MS;
    document.documentElement.dataset.eeUnlocker = 'on';

    watcher.seek();

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => {
        watchModals();
        scheduleUnlock();
      }, { once: true });
    } else {
      watchModals();
    }

    document.addEventListener('click', revealLoginControls, true);
    window.addEventListener('load', scheduleUnlock);
    window.addEventListener('pageshow', scheduleUnlock);
    watchNavigation(navigate);
  };

  // Respuesta al popup para pintar el estado real de la pestaña.
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'status') return;
    sendResponse({
      enabled,
      host: HOST,
      article: Boolean(document.querySelector('.Story, .content-not-granted-paywall')),
      paywall: paywallSeen,
      source: paywallSeen ? 'dom' : null,
      paragraphs: document.querySelectorAll('.article-body__content p.paragraph').length,
    });
  });

  initSite(HOST, mount);
})();
