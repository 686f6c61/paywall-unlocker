/**
 * Desbloqueo del muro de pago de El Confidencial.
 *
 * El HTML sirve dos versiones del cuerpo: `#news-body-cc` con el artículo
 * completo y `.news-body-summary` con un resumen. La plantilla oculta cualquiera
 * de las dos con la clase `newsType__content--closed`, y el muro solo alterna
 * esa clase y rellena la caja `EC_payWallDynamic`.
 *
 * La extensión devuelve el cuerpo a su estado de suscriptor: quita las clases
 * `--closed` del completo, cierra el resumen y oculta la caja y la barra
 * premium. No hace falta ninguna petición de red.
 */
(() => {
  'use strict';

  if (window.top !== window) return;

  const {
    HOST, isVisible, createFrameScheduler, createReporter, initSite, watchNavigation, createArticleWatcher,
  } = window.__eeCommon;

  let enabled = false;
  let paywallSeen = false;

  const reporter = createReporter();

  const hideBoxes = () => {
    document.querySelectorAll('.EC_payWallDynamic, [class*="premiumBar"]').forEach((el) => {
      el.setAttribute('data-ee-hidden', '1');
    });
  };

  /** Abre el cuerpo completo y cierra el resumen. */
  const unlock = () => {
    if (!enabled || !document.body) return;

    const full = document.getElementById('news-body-cc');
    if (!full) {
      reporter.idle();
      return;
    }

    // La caja solo se mide mientras no se haya visto el muro: una vez visto,
    // el estado no cambia hasta cambiar de página.
    const box = document.querySelector('.EC_payWallDynamic');
    paywallSeen ||= [...full.classList].some((name) => name.endsWith('--closed')) ||
      Boolean(box && isVisible(box));

    [...full.classList]
      .filter((name) => name.endsWith('--closed'))
      .forEach((name) => full.classList.remove(name));
    full.removeAttribute('hidden');

    document.querySelectorAll('.news-body-summary').forEach((summary) => {
      summary.classList.add('newsType__content--closed');
      summary.setAttribute('data-ee-hidden', '1');
    });

    hideBoxes();
    document.documentElement.dataset.eeUnlocker = 'on';

    if (paywallSeen) reporter.unlocked();
  };

  const scheduleUnlock = createFrameScheduler(unlock);

  // Vigila el contenedor del artículo: puede aparecer tarde y el sitio puede
  // volver a cerrar el cuerpo.
  const watcher = createArticleWatcher({
    findTarget: () => document.querySelector('.articleContainer'),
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
      document.addEventListener('DOMContentLoaded', () => {
        unlock();
        scheduleUnlock();
      }, { once: true });
    }
    window.addEventListener('load', scheduleUnlock);
    window.addEventListener('pageshow', scheduleUnlock);
    watchNavigation(navigate);
  };

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'status') return;
    sendResponse({
      enabled,
      host: HOST,
      article: Boolean(document.getElementById('news-body-cc')),
      paywall: paywallSeen,
      source: paywallSeen ? 'dom' : null,
      paragraphs: document.querySelectorAll('#news-body-cc p').length,
    });
  });

  initSite(HOST, mount);
})();
