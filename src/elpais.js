/**
 * Desbloqueo del muro de pago de El País y cabeceras con `articleBody` en JSON-LD.
 *
 * Publican el `articleBody` completo en el JSON-LD de la propia página aunque
 * el cliente tape el cuerpo con su script de paywall. La extensión usa ese
 * texto como fuente, sin peticiones adicionales: si el cuerpo visible es más
 * corto que el JSON-LD, lo repone troceado en párrafos con `textContent`.
 */
(() => {
  'use strict';

  if (window.top !== window) return;

  const {
    HOST, isVisible, createFrameScheduler, createReporter, initSite, watchNavigation,
    createArticleWatcher, jsonLdBody, jsonLdToParagraphTexts,
  } = window.__eeCommon;

  /**
   * Selectores del cuerpo por host, en orden de preferencia.
   *
   * Algunas cabeceras conviven con dos plantillas (la antigua `.ft-text` y la
   * nueva `.bbnx-body`); se prueban en orden y se usa la primera que exista.
   * El valor puede ser un selector o una lista de selectores.
   */
  const RULES = {
    'elpais.com': '[data-dtm-region="articulo_cuerpo"]',
    'as.com': '[data-dtm-region="articulo_cuerpo"]',
    'mundodeportivo.com': '.c-detail__body',
    'eleconomista.es': '.Article__paragraphGroup:has(p)',
    'lavanguardia.com': '.article_content',
    'vogue.es': '.article-body__content',
    'revistagq.com': '.article-body__content',
    'vanityfair.es': '.article-body__content',
    'harpersbazaar.es': '.article-body__content',
    'hola.com': '.hm-article__body',
    'nationalgeographic.com.es': '.article-body',
    'elperiodico.com': '.ft-helper-closenews-all',
    'lne.es': '.ft-helper-closenews-all',
    'farodevigo.es': '.ft-helper-closenews-all',
    'laopiniondemalaga.es': '.ft-helper-closenews-all',
    'laprovincia.es': '.ft-helper-closenews-all',
    'informacion.es': '.ft-helper-closenews-all',
    'levante-emv.com': '.ft-helper-closenews-all',
    'laopiniondemurcia.es': '.ft-helper-closenews-all',
    // Prensa Ibérica: convive la plantilla nueva (`.bbnx-body`, Poool) con la
    // antigua (`.ft-text` por párrafo); se prueban en ese orden.
    'diariodemallorca.es': ['.bbnx-body', '.ft-text'],
    'diariodesevilla.es': ['.bbnx-body', '.ft-text'],
    'malagahoy.es': ['.bbnx-body', '.ft-text'],
    'diariodejerez.es': ['.bbnx-body', '.ft-text'],
    'huelvainformacion.es': ['.bbnx-body', '.ft-text'],
    'granadahoy.com': ['.bbnx-body', '.ft-text'],
    'diariodealmeria.es': ['.bbnx-body', '.ft-text'],
  };
  const RAW_RULE = Object.entries(RULES)
    .find(([host]) => HOST === host || HOST.endsWith(`.${host}`))?.[1];
  if (!RAW_RULE) return;
  const SELECTORS = Array.isArray(RAW_RULE) ? RAW_RULE : [RAW_RULE];

  /**
   * Cuerpo del artículo.
   *
   * Prueba los selectores del host en orden. Si el que coincide marca cada
   * párrafo por separado (varios nodos, como `.ft-text`), se usa su contenedor
   * común para no reponer dentro de un `<p>`.
   * @returns {Element|null}
   */
  const bodyOf = () => {
    for (const selector of SELECTORS) {
      const first = document.querySelector(selector);
      if (!first) continue;
      if (!first.matches('p, h2, h3, li, span')) return first;
      const all = [...document.querySelectorAll(selector)];
      let node = first.parentElement;
      while (node && node !== document.body && !all.every((el) => node.contains(el))) {
        node = node.parentElement;
      }
      return node && node !== document.body ? node : first;
    }
    return null;
  };

  let enabled = false;
  let paywallSeen = false;
  let restored = false;
  let cachedScriptCount = -1;
  let cachedTexts = [];
  let cachedLength = 0;

  const reporter = createReporter();

  /** Lee y cachea los párrafos del JSON-LD mientras no cambie el número de scripts. */
  const getJsonLdTexts = () => {
    const count = document.querySelectorAll('script[type="application/ld+json"]').length;
    if (count === cachedScriptCount) return cachedTexts;
    cachedScriptCount = count;
    cachedTexts = jsonLdToParagraphTexts(jsonLdBody());
    cachedLength = cachedTexts.reduce((sum, text) => sum + text.length, 0);
    return cachedTexts;
  };

  /**
   * Repone el cuerpo si el JSON-LD aporta más texto que lo visible.
   * @param {Element} body
   * @returns {boolean}
   */
  const restoreBody = (body) => {
    const texts = getJsonLdTexts();
    if (!texts.length) return false;

    // Solo cuenta lo que el lector ve: los bloques que el muro oculta con
    // `[data-paywall-hidden]` (Poool) o `[hidden]` no son texto visible y
    // sumarlos haría creer que el cuerpo ya está completo.
    const currentLength = [...body.querySelectorAll('p')]
      .filter((p) => !p.closest('[data-paywall-hidden], [hidden], [aria-hidden="true"]'))
      .reduce((sum, p) => sum + p.textContent.length, 0);
    if (cachedLength <= currentLength * 1.1) return false;

    // Si el selector del host marca párrafos sueltos (varios nodos con la
    // misma clase, como `.ft-text`), los nuevos párrafos llevan esa clase para
    // que el cuerpo siga localizándose tras la sustitución.
    const perParagraphClass = SELECTORS.map((selector) => {
      const el = document.querySelector(selector);
      return el && el.matches('p, h2, h3, li, span') ? el.className : '';
    }).find(Boolean) || '';
    const parts = texts.map((chunk) => {
      const p = document.createElement('p');
      p.textContent = chunk;
      if (perParagraphClass) p.className = perParagraphClass;
      return p;
    });
    body.replaceChildren(...parts);
    return true;
  };

  const unlock = () => {
    if (!enabled || !document.body) return;

    const body = bodyOf();
    if (!body) {
      reporter.idle();
      return;
    }

    document.documentElement.dataset.eeUnlocker = 'on';

    const classes = [...body.classList];
    if (classes.some((name) => name.includes('paywall'))) paywallSeen = true;
    classes.filter((name) => name.includes('paywall')).forEach((name) => body.classList.remove(name));
    if (body.style.maxHeight && body.style.maxHeight !== 'none') {
      body.style.maxHeight = 'none';
      paywallSeen = true;
    }
    body.removeAttribute('hidden');

    // Poool parte el cuerpo en bloques `[data-paywall-hidden]` con `hidden`.
    body.querySelectorAll('[data-paywall-hidden]').forEach((block) => {
      block.hidden = false;
      block.removeAttribute('hidden');
      block.removeAttribute('inert');
      block.removeAttribute('aria-hidden');
      block.style.removeProperty('display');
      paywallSeen = true;
    });

    const boxes = [...document.querySelectorAll('[class*="paywall"], [id*="paywall"], [data-paywall]')]
      .filter((box) => box !== body && !box.contains(body));
    const offers = [...body.querySelectorAll(
      '.tp-container-inner, [class*="tp-container"], .subscribeHideForDisplay'
    )];
    paywallSeen ||= [...boxes, ...offers]
      .some((box) => !box.hasAttribute('data-ee-hidden') && isVisible(box));

    boxes.forEach((box) => box.setAttribute('data-ee-hidden', '1'));
    offers.forEach((box) => {
      box.setAttribute('data-ee-hidden', '1');
      const wrapper = box.parentElement;
      if (wrapper && wrapper !== body && !wrapper.className && wrapper.children.length <= 1) {
        wrapper.setAttribute('data-ee-hidden', '1');
      }
    });

    if (restored && body.querySelectorAll('p').length <= 2) restored = false;
    if (!restored && restoreBody(body)) {
      restored = true;
      paywallSeen = true;
      document.documentElement.dataset.eeJson = '1';
    }

    if (paywallSeen) reporter.unlocked();
  };

  const scheduleUnlock = createFrameScheduler(unlock);

  const watcher = createArticleWatcher({
    findTarget: bodyOf,
    observe: {
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden'],
    },
    onMutate: scheduleUnlock,
    onDetach: () => navigate(),
  });

  /** Navegación interna o sustitución del artículo. */
  const navigate = () => {
    paywallSeen = false;
    restored = false;
    cachedScriptCount = -1;
    cachedTexts = [];
    cachedLength = 0;
    delete document.documentElement.dataset.eeJson;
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
    const body = bodyOf();
    sendResponse({
      enabled,
      host: HOST,
      article: Boolean(body),
      paywall: paywallSeen,
      source: document.documentElement.dataset.eeJson ? 'json' : (paywallSeen ? 'dom' : null),
      paragraphs: body ? body.querySelectorAll('p').length : 0,
    });
  });

  initSite(HOST, mount);
})();
