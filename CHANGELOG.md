# Historial de cambios

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/).
Cada versión tiene su etiqueta `vX.Y.Z` y su release en GitHub con el zip y su
SHA-256.

## [1.7.11] - 2026-12-29

### Corregido

- El popup no mostraba el icono de la extensión (`src/icons/icon48.png` no
  existía): tras la reorganización por capas la ruta relativa se quedó con un
  `../` de menos. Ahora apunta a `../../icons/icon48.png`.

## [1.7.10] - 2026-12-27

### Corregido

- El Mundo: el modal de suscripción de Piano (`.tp-modal` + `tp-modal-open` en
  el body) bloqueaba el scroll de la página y la extensión no lo retiraba.
  Ahora se oculta el modal (fuera del artículo), se limpia el bloqueo de scroll
  (`clearScrollLock` compartido) y se conserva el cuerpo repuesto. La prueba
  `verify-elmundo.js` lo cubre.
- `clearScrollLock` se aplica al final de cada rama (El País, Cabeceras Varias,
  Vocento y genérico) para no dejar bloqueada la página por un modal de pago.

## [1.7.9] - 2026-12-24

### Cambiado

- Código reorganizado por capas: `src/core/` (común, service worker y popup) y
  `src/sites/<plataforma>/` (una carpeta por plataforma).
- Las cabeceras regionales que no son El Periódico pasan a su rama
  **Cabeceras Varias** (`src/sites/cabeceras-varias/`), con tabla de selectores
  por cabecera.

## [1.7.8] - 2026-12-24

### Añadido

- **Cabeceras Varias**: Diario de Mallorca, Diario de Sevilla, Málaga Hoy, Diario
  de Jerez, Huelva Información, Granada Hoy y Diario de Almería (49 con muro, 73
  medios en total). Usan la plantilla nueva `.bbnx-body` con Poool y el
  `articleBody` del JSON-LD.
- **Vocento**: El Comercio de Asturias y La Gaceta de Salamanca.

- Pruebas de fixture reales para los 9 medios nuevos en `tools/verify-fixtures.js`
  (16 casos en total) y reglas de cuerpo por host con varios selectores.
- Corrección del cuerpo por párrafos: cuando el selector marca párrafos
  sueltos (`.ft-text`) se usa su contenedor común y los nuevos párrafos
  conservan la clase.

### Corregido

- En la plantilla nueva de Cabeceras Varias el muro oculto trae el resto del
  cuerpo en `[data-paywall-hidden]`; el contador de texto visible ahora excluye
  lo que está dentro de esos bloques, para que la rama no crea que el cuerpo
  ya está completo. Esos bloques se destapan al desbloquear.
- En Vocento el muro blando ya no solo aparece en `.paywall[hidden]`: en
  El Comercio y La Gaceta puede estar visible con la clase `pw-open`; se
  destapa igual.

## [1.7.7] - 2026-12-24

### Cambiado

- El proyecto pasa a llamarse **Paywall Unlocker**: extensión, manifiesto, popup, web, README y repositorio (`686f6c61/paywall-unlocker`). GitHub Pages en `https://686f6c61.github.io/paywall-unlocker/`.
- El zip pasa a llamarse `paywall-unlocker-1.7.7.zip`.
- La landing muestra solo los 40 medios con muro activo y la tabla técnica por medio se sustituye por los 9 mecanismos.

## [1.7.6] - 2026-12-24

### Añadido

- **Vozpópuli** como rama propia (`src/vozpopuli.js` y `src/vozpopuli-page.js`):
  su muro de consentimiento redirige a `/registro` al lector que rechaza las
  cookies sin cuenta. La extensión cancela esa navegación desde la Navigation
  API y publica un `__tcfapi` propio que evita la guardia TCF del loader. El
  shim se declara en `web_accessible_resources`, solo para `vozpopuli.com`.
- Pruebas nuevas:
  - `tools/verify-security.js`: saneado AMP, redirecciones, tamaño máximo,
    aviso local, contador e informe sin parámetros de seguimiento.
  - `tools/verify-vozpopuli.js`: los 8 casos del muro de Vozpópuli.
  - `tools/verify-navigation.js`: navegación interna, saneado y subdominios.
  - `tools/verify-fixtures.js` y `tools/check-catalog.js`: unifican y validan
    el catálogo, manifest y documentación.
- Sección técnica en la web con los 9 mecanismos y la lista de medios con muro.

### Cambiado

- La web (`docs/index.html`) se ha rehecho: azul y rojo, tipografía local
  Newsreader y Figtree, demostración con el muro que se abre, lista de los 40
  medios con muro y footer con versión, autor y repositorio. Los medios sin muro
  ya no se listan.
- La web se sirve desde `docs/` con sus fuentes y licencias OFL en
  `docs/fuentes/`.
- Atributos del saneado AMP: ahora se comparan sin depender de mayúsculas,
  espacios ni barras; `rel` se fija a `noopener noreferrer` en los enlaces
  importados; `data:` solo admite imágenes rasterizadas; valores estrictos
  para `sizes`, `width`, `height`, `loading`, `media` y `type`.
- La descarga AMP tiene tope de 2 MB, comprueba `content-type` HTML y sigue
  las redirecciones a mano validando cada salto.
- El service worker valida el remitente, normaliza la URL a http(s), pasa
  `resetCount` por la cola y registra los errores en el diagnóstico.
- El popup sanea el estado que llega de la pestaña, consulta solo el marco
  superior y revierte el interruptor si falla el almacenamiento o la recarga.
- El aviso de «Artículo desbloqueado» es local: no depende de que el service
  worker esté despierto.
- El scroll solo se restaura en la ventana superior y con un tope razonable.
- CI: añade `verify-security` y `verify-vozpopuli` a las pruebas deterministas
  y mantiene el empaquetado y la creación de release.

## [1.7.5] - 2026-11-29

### Corregido

- Opinión de El Mundo: el fallback de `.hidden-content` se aplica de verdad.

## [1.7.4] - 2026-11-29

### Cambiado

- Empaquetado reproducible (`tools/pack-anon.py`) con fechas neutras y hash
  SHA-256 publicado junto al zip.

## [1.7.3] - 2026-11-29

### Añadido

- Cobertura de plantillas de opinión de El Mundo y guía técnica de métodos por
  medio.

## [1.7.2] - 2026-11-29

### Corregido

- Cajas de Piano dentro del cuerpo en El Periódico.
- Auditor real de medios (`tools/audit.js`).

## [1.7.1] - 2026-11-28

### Corregido

- Recorte de creadores de plantillas y primeras correcciones del portafolio.

## [1.7.0] - 2026-11-28

### Añadido

- Primer paquete completo de 64 medios españoles en Chrome MV3.
