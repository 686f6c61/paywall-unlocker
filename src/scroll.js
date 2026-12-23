/**
 * Conserva la posición de scroll al recargar desde el popup.
 *
 * Se inyecta antes que la rama de cada medio en todas las hojas. El popup pide
 * `reloadKeepScroll`; el script guarda la posición en `sessionStorage` (por
 * pestaña y por origen), recarga y la restaura al volver.
 */
(() => {
  'use strict';

  const KEY = 'ee-scroll';

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'reloadKeepScroll') return;
    if (window.top !== window) return;

    try {
      const value = Math.round(window.scrollY);
      if (Number.isFinite(value) && value >= 0) sessionStorage.setItem(KEY, String(value));
    } catch {
      /* Sin almacenamiento se recarga igualmente. */
    }
    sendResponse({ ok: true });
    window.location.reload();
  });

  let saved = NaN;
  try {
    saved = Number(sessionStorage.getItem(KEY));
  } catch {
    saved = NaN;
  }
  // Solo se aceptan posiciones razonables: un valor manipulado desde el
  // documento (p. ej. `1e21`) desbordaría el scroll.
  if (!Number.isFinite(saved) || saved <= 0 || saved > 1e7) return;

  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* Nada que borrar. */
  }
  window.addEventListener('load', () => {
    window.setTimeout(() => window.scrollTo(0, saved), 40);
  }, { once: true });
})();
