/**
 * Utilidades compartidas por los content scripts de cada medio.
 *
 * Se inyecta entre `scroll.js` y la rama del medio (ver `manifest.json`) y
 * expone un único objeto en el mundo aislado de la extensión. Reúne lo que
 * los seis medios repetían: el interruptor por sitio, la vigilancia del
 * contenedor del artículo, la navegación interna, el aviso al service worker,
 * la carga desde AMP con respaldo JSON-LD y el saneado mediante lista blanca.
 */
(() => {
  'use strict';

  /** Tiempo máximo de búsqueda inicial del contenedor del artículo. */
  const WATCH_TIMEOUT_MS = 30000;

  /** Ventana adicional sobre el documento tras localizar el artículo con la página cargada. */
  const POST_ATTACH_WATCH_MS = 6000;

  /** Espera antes de reintentar una descarga AMP/JSON-LD cuando aún no había fuente. */
  const FETCH_RETRY_MS = 8000;

  /** Tiempo máximo de espera de una petición AMP. */
  const FETCH_TIMEOUT_MS = 12000;

  /** Tamaño máximo admitido para el documento AMP (evita consumir memoria con respuestas enormes). */
  const MAX_AMP_BYTES = 2 * 1024 * 1024;

  /** Redirecciones máximas seguidas al descargar el AMP. */
  const MAX_REDIRECTS = 3;

  /** Párrafos de hasta esta longitud se respetan; los mayores se parten en frases. */
  const LONG_PARAGRAPH = 1200;

  /** Longitud objetivo de los párrafos reconstruidos por frases. */
  const PARAGRAPH_CHARS = 700;

  /** Subdominios que constituyen un medio independiente en el catálogo. */
  const SUBSITE_HOSTS = ['cincodias.elpais.com'];

  /** Etiquetas cuyo contenido completo debe descartarse al importar de AMP. */
  const DROP_ELEMENTS = [
    'script', 'style', 'svg', 'math', 'iframe', 'object', 'embed',
    'form', 'input', 'button', 'select', 'textarea', 'link', 'meta',
    'base', 'template', 'noscript', 'audio', 'video', 'canvas',
  ].join(', ');

  /** Lista blanca de etiquetas permitidas al importar contenido de AMP. */
  const SAFE_TAGS = new Set([
    'p', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote',
    'figure', 'figcaption', 'picture', 'source', 'img', 'a',
    'strong', 'em', 'b', 'i', 'u', 's', 'sub', 'sup', 'mark',
    'small', 'abbr', 'cite', 'code', 'time', 'span', 'br', 'hr', 'div',
  ]);

  /** Atributos globales permitidos en nodos saneados. */
  const GLOBAL_ATTRS = new Set(['class', 'lang', 'dir', 'title', 'aria-label']);

  /**
   * Atributos específicos permitidos por etiqueta.
   *
   * `rel` no está: los enlaces importados siempre se fijan a
   * `noopener noreferrer`, de modo que la fuente no puede colar `opener` ni
   * `import`. `poster`, `action` o `formaction` tampoco: sus etiquetas no pasan
   * la lista blanca y admitirlas solo abriría vectores encubiertos.
   */
  const TAG_ATTRS = {
    a: new Set(['href', 'target']),
    img: new Set(['src', 'srcset', 'sizes', 'alt', 'width', 'height', 'loading', 'decoding']),
    source: new Set(['src', 'srcset', 'sizes', 'media', 'type', 'width', 'height']),
    time: new Set(['datetime']),
    ol: new Set(['start', 'reversed']),
  };

  /** Atributos con formato cerrado: no admiten `url(...)`, esquemas ni comillas. */
  const VALUE_ATTRS = new Set([
    'sizes', 'width', 'height', 'decoding', 'loading', 'media', 'type', 'start', 'reversed', 'datetime',
  ]);

  /** Host sin el prefijo `www.`: es la clave base del sitio actual. */
  const HOST = location.hostname.replace(/^www\./, '');

  /** Clave de navegación sin el hash: un salto de ancla no cambia de página. */
  const navKey = () => location.pathname + location.search;

  /** URL canónica del artículo sin hash ni parámetros de seguimiento. */
  const canonicalArticleUrl = () => `${location.origin}${location.pathname}`;

  /** Dominio registrable (contemplando `.com.es`). */
  const registrableDomain = (hostname) => {
    const parts = (hostname || '').toLowerCase().split('.').filter(Boolean);
    if (parts.length >= 3 && parts.at(-2) === 'com' && parts.at(-1) === 'es') {
      return parts.slice(-3).join('.');
    }
    return parts.slice(-2).join('.');
  };

  /** Submedio específico si el host pertenece a uno, o `null` si usa el dominio raíz. */
  const subsiteOf = (host) =>
    SUBSITE_HOSTS.find((sub) => host === sub || host.endsWith(`.${sub}`)) || null;

  /**
   * Comprueba si `host` está desactivado en `disabledHosts`, respetando tanto
   * subdominios (`amp.elmundo.es`) como submedios propios (`cincodias.elpais.com`).
   * @param {string} host
   * @param {string[]} disabled
   * @returns {boolean}
   */
  const isHostDisabled = (host, disabled) => {
    if (!Array.isArray(disabled) || !disabled.length) return false;
    const sub = subsiteOf(host);
    return disabled.some((entry) =>
      typeof entry === 'string' &&
      (host === entry || host.endsWith(`.${entry}`)) &&
      subsiteOf(entry) === sub
    );
  };

  /**
   * Indica si un elemento se está pintando de verdad.
   * @param {Element} el
   * @returns {boolean}
   */
  const isVisible = (el) => {
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' &&
      Number(style.opacity) > 0 && rect.width > 0 && rect.height > 0;
  };

  /**
   * Agenda como máximo una ejecución de `fn` por fotograma de animación.
   * @param {() => void} fn
   * @returns {() => void}
   */
  const createFrameScheduler = (fn) => {
    let pending = 0;
    return () => {
      if (pending) return;
      pending = requestAnimationFrame(() => {
        pending = 0;
        fn();
      });
    };
  };

  /**
   * Devuelve el scroll a la página si un modal de suscripción lo había
   * bloqueado (Piano añade `tp-modal-open` al body y `overflow: hidden` al
   * documento). Solo toca estilos inline y clases de bloqueo conocidas, para
   * no pisar el diseño del medio.
   *
   * Se llama tras ocultar la caja del muro: si no hay ningún modal visible
   * delante, el lector debe poder seguir bajando por el artículo.
   */
  const clearScrollLock = () => {
    for (const el of [document.documentElement, document.body]) {
      if (!el) continue;
      if (el.style.overflow && el.style.overflow.includes('hidden')) el.style.overflow = '';
      if (el.style.position === 'fixed') el.style.position = '';
    }
    for (const cls of ['tp-modal-open', 'modal-open', 'no-scroll', 'tp-modal-open--fixed']) {
      document.body?.classList.remove(cls);
      document.documentElement.classList.remove(cls);
    }
  };

  /** Muestra un aviso efímero de que el artículo se ha abierto. */
  const showToast = () => {
    if (document.visibilityState !== 'visible' || document.getElementById('ee-unlocker-toast')) return;

    const toast = document.createElement('div');
    toast.id = 'ee-unlocker-toast';
    toast.setAttribute('role', 'status');
    // El texto se fija antes de insertar: así existe aunque el navegador
    // no ejecute `requestAnimationFrame` (pestaña en segundo plano, pruebas).
    toast.textContent = 'Artículo desbloqueado';
    document.documentElement.appendChild(toast);
    window.setTimeout(() => toast.remove(), 2800);
  };

  /**
   * Avisa al service worker: apaga el distintivo en las páginas sin artículo
   * y suma cada artículo una sola vez por ruta canónica mientras no se salga de él.
   */
  const createReporter = () => {
    let idleKey = '';
    let countedUrl = '';

    return {
      /** Olvida la página sin artículo ya avisada: se llama al cambiar de página. */
      reset() {
        idleKey = '';
      },

      idle() {
        if (idleKey === navKey()) return;
        idleKey = navKey();
        countedUrl = '';
        chrome.runtime.sendMessage({ type: 'idle' }).catch(() => {});
      },

      async unlocked() {
        const url = canonicalArticleUrl();
        if (countedUrl === url) return;
        countedUrl = url;

        // El aviso es local: si el mensaje al service worker falla (worker
        // dormido, extensión recargada), el artículo ya está desbloqueado y se
        // muestra igualmente mientras se reintenta el contador. Se difiere al
        // siguiente turno para no alterar el DOM durante la pasada de desbloqueo.
        try {
          setTimeout(() => {
            try {
              showToast();
            } catch {
              /* Sin DOM disponible no hay aviso. */
            }
          }, 0);
        } catch {
          /* Entorno sin temporizadores (pruebas): sin aviso. */
        }
        try {
          await chrome.runtime.sendMessage({
            type: 'unlocked',
            host: HOST,
            url,
          });
        } catch {
          // Si el mensaje no llega, se permite reintentar en la siguiente pasada.
          countedUrl = '';
        }
      },
    };
  };

  /**
   * Lee el interruptor por sitio y arranca la rama del medio si está activado.
   * Ante un fallo de almacenamiento se arranca igualmente.
   * @param {string} host
   * @param {() => void} onStart
   */
  const initSite = async (host, onStart) => {
    let disabled = [];
    try {
      const stored = await chrome.storage.local.get('disabledHosts');
      if (Array.isArray(stored.disabledHosts)) disabled = stored.disabledHosts;
    } catch {
      /* Sin almacenamiento no hay interruptor que respetar. */
    }
    if (!isHostDisabled(host, disabled)) onStart();
  };

  /**
   * Avisa de la navegación interna: el medio cambia el contenido sin recargar.
   * @param {() => void} onNavigate
   */
  const watchNavigation = (onNavigate) => {
    let last = navKey();
    window.navigation?.addEventListener('navigatesuccess', () => {
      const current = navKey();
      if (current === last) return;
      last = current;
      onNavigate();
    });
  };

  /**
   * Vigila el contenedor del artículo.
   *
   * Mientras no existe se observa el documento y se busca en cada mutación. En
   * cuanto aparece se le engancha un observador propio (con las opciones de
   * `observe`) y otro sobre sus ancestros, para notar si el medio sustituye el
   * nodo y volver a buscarlo. Una vez localizado el contenedor con el documento
   * cargado, el observador global se acota a una ventana breve para capturar
   * cajas tardías sin penalizar la página durante medio minuto.
   *
   * @param {object} options
   * @param {() => Element|null} options.findTarget
   * @param {MutationObserverInit} options.observe
   * @param {() => void} options.onMutate
   * @param {() => void} options.onDetach
   * @returns {{ seek: () => void }}
   */
  const createArticleWatcher = ({ findTarget, observe, onMutate, onDetach }) => {
    let watched = null;
    let targetObserver = null;
    let ancestorsObserver = null;
    let documentObserver = null;
    let timeout = 0;
    let shortened = false;

    const stopWatching = () => {
      targetObserver?.disconnect();
      ancestorsObserver?.disconnect();
      targetObserver = ancestorsObserver = null;
      watched = null;
    };

    const stopSeeking = () => {
      documentObserver?.disconnect();
      documentObserver = null;
      clearTimeout(timeout);
      timeout = 0;
      shortened = false;
    };

    const scheduleShortStop = () => {
      if (shortened || !documentObserver || !watched) return;
      if (document.readyState === 'complete') {
        shortened = true;
        clearTimeout(timeout);
        timeout = window.setTimeout(stopSeeking, POST_ATTACH_WATCH_MS);
      } else {
        window.addEventListener('load', () => {
          if (!shortened && documentObserver && watched) {
            shortened = true;
            clearTimeout(timeout);
            timeout = window.setTimeout(stopSeeking, POST_ATTACH_WATCH_MS);
          }
        }, { once: true });
      }
    };

    const watchAncestors = (target) => {
      const observer = new MutationObserver(() => {
        observer.disconnect();
        if (!target.isConnected) {
          stopWatching();
          onDetach();
          return;
        }
        watchAncestors(target);
      });
      ancestorsObserver = observer;
      for (let node = target.parentNode; node; node = node.parentNode) {
        observer.observe(node, { childList: true });
      }
    };

    const attach = () => {
      const target = findTarget();
      if (!target || target === watched) return;
      stopWatching();
      watched = target;
      targetObserver = new MutationObserver(onMutate);
      targetObserver.observe(target, observe);
      watchAncestors(target);
      scheduleShortStop();
      onMutate();
    };

    return {
      /** Empieza (o reinicia) la búsqueda del contenedor, también tras una navegación. */
      seek() {
        shortened = false;
        if (!documentObserver) {
          documentObserver = new MutationObserver(() => {
            attach();
            onMutate();
          });
        }
        documentObserver.observe(document, { childList: true, subtree: true });
        clearTimeout(timeout);
        timeout = window.setTimeout(stopSeeking, WATCH_TIMEOUT_MS);
        attach();
      },
    };
  };

  /** Extrae el `articleBody` más largo del JSON-LD de la página. */
  const jsonLdBody = () => {
    let best = '';
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      let data;
      try {
        data = JSON.parse(script.textContent);
      } catch {
        continue;
      }
      const items = Array.isArray(data) ? data : [data, ...(data?.['@graph'] || [])];
      for (const item of items) {
        if (typeof item?.articleBody === 'string' && item.articleBody.length > best.length) {
          best = item.articleBody;
        }
      }
    }
    return best;
  };

  /**
   * Convierte una cadena de JSON-LD en texto plano sin usar `innerHTML` sobre
   * el documento vivo (compatible con Trusted Types y sin truncar signos `<`).
   * @param {string} raw
   * @returns {string}
   */
  const extractPlainText = (raw) => {
    if (!raw) return '';
    const hasTags = /<[a-z!/]/i.test(raw);
    const hasEntities = /&(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]+);/i.test(raw);
    if (!hasTags && !hasEntities) return raw;

    const html = hasTags ? raw : raw.replace(/</g, '&lt;');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script, style').forEach((el) => el.remove());
    return doc.body?.textContent || '';
  };

  /**
   * Trocea el `articleBody` del JSON-LD en cadenas de texto por párrafo.
   * @param {string} raw
   * @returns {string[]}
   */
  const jsonLdToParagraphTexts = (raw) => {
    const text = extractPlainText(raw).replace(/[^\S\n]+/g, ' ').trim();
    if (!text) return [];

    return text.split(/\n+/).flatMap((part) => {
      const paragraph = part.trim();
      if (!paragraph) return [];
      if (paragraph.length <= LONG_PARAGRAPH) return [paragraph];

      const sentences = paragraph.split(/(?<=[.!?…])\s+(?=[A-ZÁÉÍÓÚÑ¿¡«"(])/);
      const chunks = [];
      let current = '';
      for (const sentence of sentences) {
        if (current && current.length + sentence.length > PARAGRAPH_CHARS) {
          chunks.push(current);
          current = sentence;
        } else {
          current = current ? `${current} ${sentence}` : sentence;
        }
      }
      if (current) chunks.push(current);
      return chunks;
    });
  };

  /**
   * Trocea el `articleBody` del JSON-LD en nodos `<p>`.
   * @param {string} raw
   * @returns {HTMLParagraphElement[]}
   */
  const jsonLdToParagraphs = (raw) =>
    jsonLdToParagraphTexts(raw).map((chunk) => {
      const p = document.createElement('p');
      p.textContent = chunk;
      return p;
    });

  /**
   * Admite solo URLs http(s); las relativas se resuelven contra la página.
   * @param {string} raw
   * @returns {boolean}
   */
  const isSafeHttpUrl = (raw) => {
    try {
      return /^https?:$/.test(new URL(raw, location.href).protocol);
    } catch {
      return false;
    }
  };

  /**
   * Comprueba que una URL AMP use HTTPS y pertenezca al mismo dominio registrable.
   * @param {string} raw
   * @param {string} [host]
   * @returns {boolean}
   */
  const isSameSiteHttps = (raw, host = HOST) => {
    try {
      const url = new URL(raw, location.href);
      return url.protocol === 'https:' &&
        registrableDomain(url.hostname) === registrableDomain(host);
    } catch {
      return false;
    }
  };

  /**
   * Normaliza una ruta de atributo para compararla sin depender de mayúsculas,
   * espacios ni barras invertidas iniciales: `src`, `SRC` o ` src` son el mismo
   * atributo para el navegador. Las variaciones con espacios o caracteres de
   * control se descartan de entrada porque el navegador también las normaliza.
   * @param {string} name
   * @returns {string}
   */
  const attrKey = (name) => name.toLowerCase().replace(/^[\s/\\]+/, '');

  /**
   * Comprueba que una URL `data:` de imagen rasterizada sea segura: solo PNG,
   * JPEG, GIF, WebP o AVIF en base64, sin variantes SVG ni parámetros extra.
   * @param {string} raw
   * @returns {boolean}
   */
  const isRasterDataUrl = (raw) => /^data:image\/(png|jpe?g|gif|webp|avif);base64,[A-Za-z0-9+/=\s]+$/i.test(raw);

  /**
   * Filtra un atributo `srcset` conservando únicamente candidatos con URL http(s)
   * válida y respetando comas internas de transformaciones CDN (`w_400,h_300`).
   * @param {string} raw
   * @returns {string}
   */
  const sanitizeSrcset = (raw) => {
    if (!raw || !raw.trim()) return '';
    const candidates = raw.trim().split(/,\s+(?=\S)|(?<=\s\d+(?:\.\d+)?[wx]),\s*/);
    const valid = [];
    for (const entry of candidates) {
      const parts = entry.trim().split(/\s+/);
      if (!parts[0] || parts.length > 2) continue;
      if (!isSafeHttpUrl(parts[0])) continue;
      if (parts[1] && !/^\d+(?:\.\d+)?[wx]$/.test(parts[1])) continue;
      valid.push(parts.join(' '));
    }
    return valid.join(', ');
  };

  /**
   * Sanea un nodo importado de AMP mediante lista blanca estricta de etiquetas
   * y atributos: descarta ejecutables (`script`, `svg`, `math`, formularios,
   * manejadores `on*`, estilos inline y esquemas activos).
   *
   * @param {Element} node
   * @param {{ prefixIds?: boolean }} [options]
   */
  const sanitizeNode = (node, { prefixIds = false } = {}) => {
    node.querySelectorAll(DROP_ELEMENTS).forEach((el) => el.remove());

    for (const el of [...node.querySelectorAll('*')]) {
      if (!SAFE_TAGS.has(el.tagName.toLowerCase())) {
        el.replaceWith(...el.childNodes);
      }
    }

    for (const el of [node, ...node.querySelectorAll('*')]) {
      const tag = el.tagName.toLowerCase();
      const allowedForTag = TAG_ATTRS[tag];
      const savedId = el.getAttribute('id');

      for (const attr of [...el.attributes]) {
        const name = attrKey(attr.name);
        if (name === 'id') {
          el.removeAttribute(attr.name);
          continue;
        }
        if (!GLOBAL_ATTRS.has(name) && !allowedForTag?.has(name)) {
          el.removeAttribute(attr.name);
          continue;
        }
        if (name === 'href') {
          const isAnchor = prefixIds && /^#[A-Za-z0-9_.:-]+$/.test(attr.value.trim());
          if (!isAnchor && !isSafeHttpUrl(attr.value)) el.removeAttribute(attr.name);
        } else if (name === 'src') {
          const isRasterData = tag === 'img' && isRasterDataUrl(attr.value.trim());
          if (!isSafeHttpUrl(attr.value) && !isRasterData) el.removeAttribute(attr.name);
        } else if (name === 'srcset') {
          const clean = sanitizeSrcset(attr.value);
          if (clean) el.setAttribute('srcset', clean);
          else el.removeAttribute(attr.name);
        } else if (name === 'target') {
          if (attr.value !== '_blank') el.removeAttribute(attr.name);
        } else if (VALUE_ATTRS.has(name) && !/^[A-Za-z0-9._:+%,\-\s]*$/.test(attr.value)) {
          // Valores estrictamente tipados: una URL aquí sería un vector encubierto.
          el.removeAttribute(attr.name);
        }
      }

      if (tag === 'a' && el.getAttribute('target') === '_blank') {
        el.setAttribute('rel', 'noopener noreferrer');
      }
      if (prefixIds && savedId) {
        el.id = `ee-${savedId.replace(/[^A-Za-z0-9_-]/g, '')}`;
      }
    }

    if (!prefixIds) return;
    node.querySelectorAll('a[href^="#"]').forEach((a) => {
      const hash = a.getAttribute('href').slice(1);
      if (/^[A-Za-z0-9_.:-]+$/.test(hash)) a.setAttribute('href', `#ee-${hash}`);
      else a.removeAttribute('href');
    });
  };

  /**
   * Convierte un `amp-img` en un `img` normal, que la página sí pinta.
   * @param {Element} ampImg
   * @param {{ withClass?: boolean }} [options]
   */
  const convertAmpImg = (ampImg, { withClass = false } = {}) => {
    const img = document.createElement('img');
    for (const attr of ['src', 'srcset', 'sizes', 'alt', 'width', 'height']) {
      if (ampImg.hasAttribute(attr)) img.setAttribute(attr, ampImg.getAttribute(attr));
    }
    if (withClass) {
      const classes = (ampImg.getAttribute('class') || '').split(/\s+/)
        .filter((name) => name && !name.startsWith('i-amphtml-'));
      if (classes.length) img.className = classes.join(' ');
    }
    img.loading = 'lazy';
    ampImg.replaceWith(img);
  };

  /**
   * Descarga el AMP con límite de tiempo y tamaño.
   *
   * La rama del medio ya comprueba que `link[rel=amphtml]` use HTTPS y el mismo
   * dominio registrable, pero una redirección podría sacar la petición a otro
   * origen (con menor privacidad) o devolver un cuerpo enorme. Por eso se sigue
   * la cadena de redirecciones a mano, validando cada salto con `isSameSiteHttps`,
   * y se lee el cuerpo por streaming con un tope de bytes.
   * @param {string} url
   * @returns {Promise<string|null>} HTML del documento o `null` si no es válido.
   */
  const fetchAmpDocument = async (url) => {
    const tryFetch = async (credentials) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
      let reader = null;
      try {
        let current = url;
        for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
          if (!isSameSiteHttps(current)) return null;
          const response = await fetch(current, {
            credentials,
            signal: controller.signal,
            redirect: 'manual',
          });
          const type = response.headers.get('content-type') || '';
          if (type && !/text\/html|application\/xhtml/i.test(type)) {
            response.body?.cancel?.().catch?.(() => {});
            return null;
          }
          if (response.status >= 300 && response.status < 400) {
            const location = response.headers.get('location');
            response.body?.cancel?.().catch?.(() => {});
            if (!location) return null;
            current = new URL(location, current).href;
            if (hop === MAX_REDIRECTS) return null;
            continue;
          }
          if (!response.ok || !response.body) return null;
          reader = response.body.getReader();
          const decoder = new TextDecoder('utf-8');
          let total = 0;
          let text = '';
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > MAX_AMP_BYTES) return null;
            text += decoder.decode(value, { stream: true });
          }
          text += decoder.decode();
          reader = null;
          return text;
        }
        return null;
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
        // Cualquier salida anticipada (tope de tamaño, error de lectura, tiempo
        // agotado) cancela el cuerpo para no dejar la conexión abierta.
        reader?.cancel?.().catch?.(() => {});
      }
    };

    const html = await tryFetch('include');
    return html ?? tryFetch('omit');
  };

  /**
   * Crea un cargador asíncrono con control de generación y reintentos que
   * intenta reponer el cuerpo desde la versión AMP del medio y cae al JSON-LD.
   *
   * @param {object} options
   * @param {() => Element|null} options.findContainer
   * @param {(doc: Document) => Element[]} options.extractAmpBlocks
   * @param {(container: Element, blocks: Element[]) => boolean} options.applyBlocks
   * @param {(container: Element) => void} options.onRestored
   */
  const createRemoteBodyLoader = ({ findContainer, extractAmpBlocks, applyBlocks, onRestored }) => {
    let fetching = false;
    let fetched = false;
    let retryAt = 0;
    let generation = 0;

    return {
      reset() {
        generation++;
        fetching = false;
        fetched = false;
        retryAt = 0;
        delete document.documentElement.dataset.eeAmp;
        delete document.documentElement.dataset.eeJson;
      },

      async load() {
        if (fetching || fetched || Date.now() < retryAt) return;

        const container = findContainer();
        if (!container) return;

        const rawAmpUrl = document.querySelector('link[rel="amphtml"]')?.href;
        const ampUrl = rawAmpUrl && isSameSiteHttps(rawAmpUrl) ? rawAmpUrl : '';
        const currentGeneration = generation;
        fetching = true;
        let restored = false;
        let attempted = false;

        try {
          if (ampUrl) {
            attempted = true;
            try {
              const html = await fetchAmpDocument(ampUrl);
              if (html) {
                const parsed = new DOMParser().parseFromString(html, 'text/html');
                const isAmp = parsed.documentElement.hasAttribute('amp') ||
                  parsed.documentElement.hasAttribute('⚡');
                const blocks = isAmp ? extractAmpBlocks(parsed) : [];

                if (blocks.length && currentGeneration === generation && applyBlocks(container, blocks)) {
                  document.documentElement.dataset.eeAmp = '1';
                  restored = true;
                }
              }
            } catch {
              /* Se intenta el respaldo por JSON-LD. */
            }
          }

          if (!restored && currentGeneration === generation) {
            const blocks = jsonLdToParagraphs(jsonLdBody());
            if (blocks.length) attempted = true;
            if (blocks.length && currentGeneration === generation && applyBlocks(container, blocks)) {
              document.documentElement.dataset.eeJson = '1';
              restored = true;
            }
          }

          if (currentGeneration !== generation) return;
          if (!attempted) {
            retryAt = Date.now() + FETCH_RETRY_MS;
            return;
          }

          fetched = true;
          if (restored) onRestored(container);
        } finally {
          if (currentGeneration === generation) fetching = false;
        }
      },
    };
  };

  window.__eeCommon = {
    HOST,
    isHostDisabled,
    isVisible,
    createFrameScheduler,
    showToast: () => {
      try {
        showToast();
      } catch {
        /* Entorno sin DOM (pruebas unitarias). */
      }
    },
    createReporter,
    initSite,
    watchNavigation,
    createArticleWatcher,
    jsonLdBody,
    jsonLdToParagraphTexts,
    jsonLdToParagraphs,
    clearScrollLock,
    isSafeHttpUrl,
    isSameSiteHttps,
    sanitizeSrcset,
    sanitizeNode,
    convertAmpImg,
    createRemoteBodyLoader,
  };
})();
