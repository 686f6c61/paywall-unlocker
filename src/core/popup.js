/**
 * Panel de control.
 *
 * El estado que se pinta es el real: se pregunta al content script de la
 * pestaña. La lista de medios es local, con su grupo y si tienen muro, para
 * que el buscador y el interruptor funcionen sin red.
 */

const DISABLED_KEY = 'disabledHosts';
const TOTAL_KEY = 'unlockedCount';
const TODAY_KEY = 'unlockedToday';
const DAY_KEY = 'unlockedDay';

/** Fecha local en formato AAAA-MM-DD, el mismo que guarda el service worker. */
const localDay = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** Catálogo local. `s`: wall (con muro) u open (abierto comprobado). */
const MEDIA = [
  { n: 'El Confidencial', h: 'elconfidencial.com', g: 'Generalistas', s: 'wall' },
  { n: 'El Debate', h: 'eldebate.com', g: 'Generalistas', s: 'open' },
  { n: 'Eldiario.es', h: 'eldiario.es', g: 'Generalistas', s: 'wall' },
  { n: 'EL ESPAÑOL', h: 'elespanol.com', g: 'Generalistas', s: 'wall' },
  { n: 'El HuffPost', h: 'huffingtonpost.es', g: 'Generalistas', s: 'open' },
  { n: 'El Mundo', h: 'elmundo.es', g: 'Generalistas', s: 'wall' },
  { n: 'El País', h: 'elpais.com', g: 'Generalistas', s: 'wall' },
  { n: 'La Razón', h: 'larazon.es', g: 'Generalistas', s: 'open' },
  { n: 'Libertad Digital', h: 'libertaddigital.com', g: 'Generalistas', s: 'open' },
  { n: 'Ok Diario', h: 'okdiario.com', g: 'Generalistas', s: 'open' },
  { n: 'Público', h: 'publico.es', g: 'Generalistas', s: 'wall' },
  { n: 'The Objective', h: 'theobjective.com', g: 'Generalistas', s: 'open' },
  { n: 'Vozpópuli', h: 'vozpopuli.com', g: 'Generalistas', s: 'wall' },
  { n: 'El Independiente', h: 'elindependiente.com', g: 'Generalistas', s: 'open' },
  { n: 'InfoLibre', h: 'infolibre.es', g: 'Generalistas', s: 'open' },
  { n: 'CTXT', h: 'ctxt.es', g: 'Generalistas', s: 'open' },
  { n: 'El Plural', h: 'elplural.com', g: 'Generalistas', s: 'open' },
  { n: 'La Vanguardia', h: 'lavanguardia.com', g: 'Generalistas', s: 'wall' },
  { n: 'El Periódico', h: 'elperiodico.com', g: 'Generalistas', s: 'wall' },
  { n: 'ABC', h: 'abc.es', g: 'Generalistas', s: 'wall' },
  { n: 'Invertia', h: 'invertia.com', g: 'Generalistas', s: 'wall' },
  { n: 'El Cultural', h: 'elcultural.com', g: 'Generalistas', s: 'wall' },
  { n: 'Metrópoli Abierta', h: 'metropoliabierta.com', g: 'Generalistas', s: 'wall' },
  { n: 'Crónica Global', h: 'cronicaglobal.com', g: 'Generalistas', s: 'wall' },

  { n: 'El Correo', h: 'elcorreo.com', g: 'Regionales', s: 'wall' },
  { n: 'El Diario Vasco', h: 'diariovasco.com', g: 'Regionales', s: 'wall' },
  { n: 'Sur', h: 'diariosur.es', g: 'Regionales', s: 'wall' },
  { n: 'Ideal', h: 'ideal.es', g: 'Regionales', s: 'wall' },
  { n: 'Hoy', h: 'hoy.es', g: 'Regionales', s: 'wall' },
  { n: 'El Norte de Castilla', h: 'elnortedecastilla.es', g: 'Regionales', s: 'wall' },
  { n: 'La Verdad', h: 'laverdad.es', g: 'Regionales', s: 'wall' },
  { n: 'La Nueva España', h: 'lne.es', g: 'Regionales', s: 'wall' },
  { n: 'Faro de Vigo', h: 'farodevigo.es', g: 'Regionales', s: 'wall' },
  { n: 'La Opinión de Málaga', h: 'laopiniondemalaga.es', g: 'Regionales', s: 'wall' },
  { n: 'La Provincia', h: 'laprovincia.es', g: 'Regionales', s: 'wall' },
  { n: 'Información', h: 'informacion.es', g: 'Regionales', s: 'wall' },
  { n: 'Levante-EMV', h: 'levante-emv.com', g: 'Regionales', s: 'wall' },
  { n: 'La Opinión de Murcia', h: 'laopiniondemurcia.es', g: 'Regionales', s: 'wall' },
  { n: 'El Comercio de Asturias', h: 'elcomercio.es', g: 'Regionales', s: 'wall' },
  { n: 'La Gaceta de Salamanca', h: 'lagacetadesalamanca.es', g: 'Regionales', s: 'wall' },
  { n: 'Diario de Mallorca', h: 'diariodemallorca.es', g: 'Regionales', s: 'wall' },
  { n: 'Diario de Sevilla', h: 'diariodesevilla.es', g: 'Regionales', s: 'wall' },
  { n: 'Málaga Hoy', h: 'malagahoy.es', g: 'Regionales', s: 'wall' },
  { n: 'Diario de Jerez', h: 'diariodejerez.es', g: 'Regionales', s: 'wall' },
  { n: 'Huelva Información', h: 'huelvainformacion.es', g: 'Regionales', s: 'wall' },
  { n: 'Granada Hoy', h: 'granadahoy.com', g: 'Regionales', s: 'wall' },
  { n: 'Diario de Almería', h: 'diariodealmeria.es', g: 'Regionales', s: 'wall' },

  { n: 'As', h: 'as.com', g: 'Deportes', s: 'wall' },
  { n: 'Marca', h: 'marca.com', g: 'Deportes', s: 'open' },
  { n: 'Mundo Deportivo', h: 'mundodeportivo.com', g: 'Deportes', s: 'wall' },
  { n: 'Relevo', h: 'relevo.com', g: 'Deportes', s: 'open' },
  { n: 'Sport', h: 'sport.es', g: 'Deportes', s: 'open' },
  { n: 'Estadio Deportivo', h: 'estadiodeportivo.com', g: 'Deportes', s: 'open' },

  { n: 'Cinco Días', h: 'cincodias.elpais.com', g: 'Economía', s: 'wall' },
  { n: 'El Economista', h: 'eleconomista.es', g: 'Economía', s: 'wall' },
  { n: 'Expansión', h: 'expansion.com', g: 'Economía', s: 'wall' },

  { n: '¡Hola!', h: 'hola.com', g: 'Magazines', s: 'wall' },
  { n: 'Semana', h: 'semana.es', g: 'Magazines', s: 'open' },
  { n: 'Lecturas', h: 'lecturas.com', g: 'Magazines', s: 'open' },
  { n: 'Telva', h: 'telva.com', g: 'Magazines', s: 'wall' },
  { n: 'Vogue', h: 'vogue.es', g: 'Magazines', s: 'wall' },
  { n: 'GQ', h: 'revistagq.com', g: 'Magazines', s: 'wall' },
  { n: 'Vanity Fair', h: 'vanityfair.es', g: 'Magazines', s: 'wall' },
  { n: "Harper's Bazaar", h: 'harpersbazaar.es', g: 'Magazines', s: 'wall' },

  { n: 'National Geographic', h: 'nationalgeographic.com.es', g: 'Divulgación', s: 'wall' },
  { n: 'Muy Interesante', h: 'muyinteresante.es', g: 'Divulgación', s: 'open' },
  { n: 'Computer Hoy', h: 'computerhoy.20minutos.es', g: 'Divulgación', s: 'open' },
  { n: 'Xataka', h: 'xataka.com', g: 'Divulgación', s: 'open' },
  { n: 'Directo al Paladar', h: 'directoalpaladar.com', g: 'Divulgación', s: 'open' },
  { n: 'Vitónica', h: 'vitonica.com', g: 'Divulgación', s: 'open' },
  { n: 'Jot Down', h: 'jotdown.es', g: 'Divulgación', s: 'open' },
  { n: 'Letras Libres', h: 'letraslibres.com', g: 'Divulgación', s: 'open' },
  { n: 'Zenda', h: 'zendalibros.com', g: 'Divulgación', s: 'open' },
];

const GROUPS = ['Generalistas', 'Regionales', 'Deportes', 'Economía', 'Magazines', 'Divulgación'];
const SOURCE_LABEL = { amp: 'AMP', json: 'JSON-LD', dom: 'HTML' };

const el = (id) => document.getElementById(id);
const siteEl = el('site');
const hostEl = el('host');
const stateEl = el('state');
const detailEl = el('detail');
const switchRow = el('switchRow');
const toggle = el('toggle');
const actions = el('actions');
const reload = el('reload');
const openSites = el('openSites');
const todayEl = el('today');
const totalEl = el('total');
const undo = el('undo');
const undoText = el('undoText');

let tab = null;
let host = '';
let media = null;
let undoTimer = 0;
let liveStatus = null;

const normalize = (value) => (value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Ordenado del dominio más específico al más general (`cincodias.elpais.com` antes que `elpais.com`). */
const MEDIA_BY_SPECIFICITY = [...MEDIA].sort((a, b) => b.h.length - a.h.length);

const findMedia = (current) =>
  MEDIA_BY_SPECIFICITY.find((m) => current === m.h || current.endsWith(`.${m.h}`)) || null;

/** Comprueba si el medio activo está desactivado sin mezclar submedios independientes. */
const isMediaDisabled = (current, currentMedia, disabled) =>
  Boolean(currentMedia) && disabled.some((entry) =>
    typeof entry === 'string' &&
    (current === entry || current.endsWith(`.${entry}`)) &&
    findMedia(entry)?.h === currentMedia.h
  );

/** Pinta el estado y su tono. */
const paint = (kind, text, detail = '') => {
  stateEl.textContent = text;
  const tones = {
    unlocked: 'ok', nowall: 'off', off: 'off', unsupported: 'off', checking: 'off', reload: 'warn', noarticle: 'warn',
  };
  stateEl.dataset.tone = tones[kind] || 'off';
  detailEl.textContent = detail;
  detailEl.hidden = !detail;
};

/**
 * Pinta el estado a partir de lo que responde el content script.
 * El objeto llega de la pestaña, así que se coacciona y se sanea cada campo
 * (solo se usan como texto o como booleanos, nunca como HTML).
 * @param {unknown} raw
 */
const paintStatus = (raw) => {
  const status = raw && typeof raw === 'object' ? raw : {};
  if (status.enabled === false) {
    paint('off', 'Desactivado');
    return;
  }
  const enabled = status.enabled === true;
  if (!enabled) {
    paint('off', 'Desactivado');
    return;
  }
  if (status.article === false) {
    paint('noarticle', 'Sin artículo', 'Abre una noticia para desbloquearla.');
    return;
  }
  if (status.open === true) {
    paint('nowall', 'Sin muro', 'Este medio publica en abierto; la extensión no interviene.');
    return;
  }
  if (status.paywall === true) {
    const source = Object.prototype.hasOwnProperty.call(SOURCE_LABEL, status.source)
      ? ` · ${SOURCE_LABEL[status.source]}`
      : '';
    const paragraphs = Number(status.paragraphs);
    const count = Number.isInteger(paragraphs) && paragraphs > 0 ? ` · ${paragraphs} párrafos` : '';
    paint('unlocked', 'Desbloqueado', `Contenido restituido${source}${count}`);
    return;
  }
  if (status.article === true) {
    paint('nowall', 'Sin muro', 'Este artículo se lee completo sin intervenir.');
    return;
  }
  paint('reload', 'Recarga para aplicar');
};

/**
 * Carga el estado del sitio y del contador.
 * @param {{ keepFocus?: boolean }} [options]
 */
const load = async ({ keepFocus = false } = {}) => {
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  tab = active;

  try {
    host = active?.url ? new URL(active.url).hostname.replace(/^www\./, '') : '';
  } catch {
    host = '';
  }

  media = findMedia(host);
  hostEl.textContent = host || 'Sin conexión';
  siteEl.textContent = media?.n || (host ? 'Sitio no cubierto' : 'Sin conexión');

  const stored = await chrome.storage.local.get([DISABLED_KEY, TOTAL_KEY, TODAY_KEY, DAY_KEY]);
  const disabled = Array.isArray(stored[DISABLED_KEY]) ? stored[DISABLED_KEY] : [];
  // El contador de hoy solo vale si el día guardado es el actual.
  const isToday = stored[DAY_KEY] === localDay();
  todayEl.textContent = String((isToday && Number(stored[TODAY_KEY])) || 0);
  totalEl.textContent = String(Number(stored[TOTAL_KEY]) || 0);

  switchRow.hidden = !media;
  actions.hidden = false;

  if (!media) {
    paint('unsupported', 'No cubierto');
    (el('openSites')).textContent = 'Ver medios';
    return;
  }

  toggle.checked = !isMediaDisabled(host, media, disabled);
  paint('checking', 'Comprobando…');

  try {
    // Solo se consulta el content script de la pestaña activa y del marco
    // superior: un iframe incrustado no debe responder por el medio.
    liveStatus = await chrome.tabs.sendMessage(tab.id, { type: 'status' }, { frameId: 0 });
  } catch {
    liveStatus = null;
  }

  if (liveStatus && typeof liveStatus === 'object') {
    paintStatus(liveStatus);
    if (liveStatus.enabled === false) toggle.checked = false;
  } else {
    paint('reload', 'Recarga para aplicar', 'La extensión aún no está activa en esta pestaña.');
  }

  if (!keepFocus && undo.hidden) {
    if (toggle.checked) toggle.focus();
    else reload.focus();
  }
};

/**
 * URL para el informe de incidencia sin parámetros de seguimiento (pueden
 * contener correos o identificadores personales: el informe se comparte tal cual).
 * @param {string} raw
 * @returns {string}
 */
const sanitizedUrl = (raw) => {
  try {
    const parsed = new URL(raw);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return raw.split(/[?#]/)[0];
  }
};

/** Espera a que la pestaña termine de recargar (con respaldo para entornos sin evento). */
const waitForTabReload = (tabId) => new Promise((resolve) => {
  const onUpdated = chrome.tabs?.onUpdated;
  if (!onUpdated?.addListener) {
    window.setTimeout(resolve, 900);
    return;
  }
  let sawLoading = false;
  let fallbackTimer = 0;
  let maxTimer = 0;
  const finish = () => {
    clearTimeout(fallbackTimer);
    clearTimeout(maxTimer);
    onUpdated.removeListener(listener);
    window.setTimeout(resolve, 150);
  };
  const listener = (updatedId, changeInfo) => {
    if (updatedId !== tabId) return;
    if (changeInfo.status === 'loading') {
      sawLoading = true;
      clearTimeout(fallbackTimer);
    } else if (changeInfo.status === 'complete' && sawLoading) {
      finish();
    }
  };
  onUpdated.addListener(listener);
  fallbackTimer = window.setTimeout(() => {
    if (!sawLoading) finish();
  }, 850);
  maxTimer = window.setTimeout(finish, 4000);
});

/**
 * Recarga conservando la posición de scroll.
 * @param {boolean} close Cierra el panel al terminar (solo el botón manual).
 */
const doReload = async (close = false) => {
  if (tab?.id === undefined) return;
  reload.disabled = true;
  reload.textContent = 'Recargando…';
  const reloaded = close ? null : waitForTabReload(tab.id);
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'reloadKeepScroll' }, { frameId: 0 });
  } catch {
    await chrome.tabs.reload(tab.id).catch(() => {});
  }
  if (close) {
    window.setTimeout(() => window.close(), 700);
    return;
  }
  await reloaded;
  reload.disabled = false;
  reload.textContent = 'Recargar';
  await load({ keepFocus: true });
};

/** Muestra la barra de deshacer. */
const showUndo = (text, action) => {
  undoText.textContent = text;
  undo.hidden = false;
  clearTimeout(undoTimer);
  el('undoBtn').onclick = async () => {
    clearTimeout(undoTimer);
    undo.hidden = true;
    await action();
    await doReload(false);
  };
  undoTimer = window.setTimeout(() => { undo.hidden = true; }, 6000);
};

toggle.addEventListener('change', async () => {
  if (!media) return;
  const targetMedia = media;
  const targetHost = targetMedia.h;
  toggle.disabled = true;
  try {
    const stored = await chrome.storage.local.get(DISABLED_KEY);
    const currentList = Array.isArray(stored[DISABLED_KEY])
      ? stored[DISABLED_KEY].filter((entry) => typeof entry === 'string')
      : [];
    const enabledNow = toggle.checked;
    const next = currentList.filter((entry) => findMedia(entry)?.h !== targetHost && entry !== host);
    if (!enabledNow) next.push(targetHost);
    await chrome.storage.local.set({ [DISABLED_KEY]: [...new Set(next)].slice(0, 100) });

    if (!enabledNow) {
      showUndo(`Desactivado en ${targetMedia.n}`, async () => {
        const storedAgain = await chrome.storage.local.get(DISABLED_KEY);
        const againList = Array.isArray(storedAgain[DISABLED_KEY]) ? storedAgain[DISABLED_KEY] : [];
        const cleaned = againList.filter((entry) =>
          typeof entry === 'string' && findMedia(entry)?.h !== targetHost && entry !== host);
        await chrome.storage.local.set({ [DISABLED_KEY]: [...new Set(cleaned)] });
        toggle.checked = true;
      });
    } else {
      clearTimeout(undoTimer);
      undo.hidden = true;
    }
    paint('checking', enabledNow ? 'Aplicando…' : 'Desactivando…');
    await doReload(false);
  } catch {
    // Un fallo de almacenamiento o de recarga no debe dejar el interruptor
    // colgado en estado «desactivado» ni prometer un cambio que no se aplicó.
    toggle.checked = !toggle.checked;
    paint('reload', 'Recarga para aplicar');
    await load({ keepFocus: true }).catch(() => {});
  } finally {
    toggle.disabled = false;
  }
});

reload.addEventListener('click', () => doReload(true));

el('reset').addEventListener('click', () => { el('resetConfirm').hidden = false; });
el('resetNo').addEventListener('click', () => { el('resetConfirm').hidden = true; });
el('resetYes').addEventListener('click', async () => {
  el('resetYes').disabled = true;
  try {
    const reply = await chrome.runtime.sendMessage({ type: 'resetCount' }).catch(() => null);
    if (reply?.ok) {
      todayEl.textContent = '0';
      totalEl.textContent = '0';
    }
    el('resetConfirm').hidden = true;
  } finally {
    el('resetYes').disabled = false;
  }
});

/** Abre la vista de medios. */
const showSites = () => {
  el('view-main').hidden = true;
  el('view-how').hidden = true;
  el('view-sites').hidden = false;
  el('search').focus();
  renderSites('');
};

const showMain = () => {
  el('view-sites').hidden = true;
  el('view-how').hidden = true;
  el('view-main').hidden = false;
  if (media) (toggle.checked ? toggle : reload).focus();
};

const showHow = () => {
  el('view-main').hidden = true;
  el('view-sites').hidden = true;
  el('view-how').hidden = false;
  el('backHow').focus();
};

/** Pinta la lista filtrada por grupos. */
const renderSites = (query) => {
  const needle = normalize(query);
  const container = el('siteGroups');
  container.replaceChildren();
  let shown = 0;

  for (const group of GROUPS) {
    const items = MEDIA.filter((m) => m.g === group &&
      (!needle || normalize(m.n).includes(needle) || normalize(m.h).includes(needle)));
    if (!items.length) continue;

    const section = document.createElement('section');
    const title = document.createElement('h3');
    title.className = 'group__title';
    title.textContent = `${group} (${items.length})`;
    const list = document.createElement('ul');
    list.className = 'group__list';

    for (const item of items) {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'site';
      button.title = `Abrir ${item.n}`;
      const dot = document.createElement('span');
      dot.className = `dot dot--${item.s}`;
      const name = document.createElement('span');
      name.className = 'site__name';
      name.textContent = item.n;
      const tag = document.createElement('span');
      tag.className = 'site__tag';
      tag.textContent = item.s === 'wall' ? 'con muro' : 'abierto';
      button.append(dot, name, tag);
      button.addEventListener('click', async () => {
        if (tab?.id !== undefined) {
          await chrome.tabs.update(tab.id, { url: `https://${item.h}/` });
          window.setTimeout(() => window.close(), 300);
        }
      });
      li.appendChild(button);
      list.appendChild(li);
      shown++;
    }

    section.append(title, list);
    container.appendChild(section);
  }

  el('siteCount').textContent = String(shown);
};

el('search').addEventListener('input', (event) => renderSites(event.target.value));
openSites.addEventListener('click', showSites);
el('back').addEventListener('click', showMain);
el('howto').addEventListener('click', showHow);
el('backHow').addEventListener('click', showMain);

el('copyReport').addEventListener('click', async () => {
    const report = [
    'Paywall Unlocker',
    `Versión: ${chrome.runtime.getManifest().version}`,
    `URL: ${tab?.url ? sanitizedUrl(tab.url) : 'desconocida'}`,
    `Host: ${host || 'desconocido'}`,
    `Estado: ${stateEl.textContent} ${detailEl.textContent}`.trim(),
    `Depuración: ${navigator.userAgent}`,
  ].join('\n');
  try {
    await navigator.clipboard.writeText(report);
    el('copyOk').hidden = false;
    window.setTimeout(() => { el('copyOk').hidden = true; }, 2000);
  } catch {
    el('copyOk').hidden = true;
  }
});

el('version').textContent = `v${chrome.runtime.getManifest().version}`;

load().catch(() => {
  paint('unsupported', 'No se pudo leer la pestaña');
  hostEl.textContent = '';
});
