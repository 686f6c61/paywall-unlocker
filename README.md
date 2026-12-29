# Paywall Unlocker

Extensión para Chrome y derivados (Brave, Edge) que muestra los artículos
completos de 73 diarios españoles cuando presentan su muro de pago: 49 con muro
activo hoy y 24 que se leen sin cortes. Funciona sobre el texto que la propia
página ya ha entregado o que el medio publica en su versión AMP: no pide cuenta,
no falsifica cookies de suscripción y no envía datos a ningún servidor propio.

**Web y descarga directa:** https://686f6c61.github.io/paywall-unlocker/ · [Historial de cambios](CHANGELOG.md)

![Popup de la extensión](assets/captura-popup.png)

## Índice

- [Qué hace y qué no hace](#qué-hace-y-qué-no-hace)
- [Medios cubiertos](#medios-cubiertos)
- [Instalación en Chrome](#instalación-en-chrome)
- [Comprobación rápida](#comprobación-rápida)
- [Uso](#uso)
- [Actualización](#actualización)
- [Desinstalación](#desinstalación)
- [Solución de problemas](#solución-de-problemas)
- [Cómo funciona](#cómo-funciona)
- [Permisos y privacidad](#permisos-y-privacidad)
- [Estructura y mantenimiento](#estructura-y-mantenimiento)
- [Desarrollo y pruebas](#desarrollo-y-pruebas)
- [Límites conocidos](#límites-conocidos)
- [Historial de cambios](#historial-de-cambios)
- [Aviso legal](#aviso-legal)

## Qué hace y qué no hace

Sí hace:

- Muestra el cuerpo completo de los artículos con muro, del primer al último
  párrafo, en los medios cubiertos.
- Retira las cajas de oferta y cierra el modal de suscripción si el sitio lo
  abre solo.
- Devuelve el scroll si el modal lo había bloqueado.
- Repone el texto desde la versión AMP o desde el JSON-LD cuando el servidor
  entrega solo el primer párrafo o el cliente lo trunca.
- Enciende un distintivo `ON` mientras el artículo está desbloqueado y guarda un
  contador local.
- Permite desactivar el desbloqueo en un sitio concreto sin desinstalar nada.

No hace:

- No falsifica la cookie de suscripción ni inicia sesión por ti.
- No descarga contenido que el servidor no haya publicado en ninguna versión.
- No elimina publicidad.
- No sincroniza el contador entre equipos.
- No envía telemetría.

## Medios cubiertos

Generalistas: EL ESPAÑOL, Invertia, El Cultural, Metrópoli Abierta,
Crónica Global, El País, El Mundo, ABC, El Confidencial, Eldiario.es,
El Debate, El HuffPost, La Razón, Libertad Digital, Ok Diario, Público, The
Objective, Vozpópuli, El Independiente, InfoLibre, CTXT, El Plural, La
Vanguardia y El Periódico.

Regionales: El Correo, El Diario Vasco, Sur, Ideal, Hoy, El Norte de Castilla,
La Verdad, La Nueva España, Faro de Vigo, La Opinión de Málaga, La Provincia,
Información, Levante-EMV, La Opinión de Murcia, El Comercio de Asturias, La
Gaceta de Salamanca, Diario de Mallorca, Diario de Sevilla, Málaga Hoy, Diario
de Jerez, Huelva Información, Granada Hoy y Diario de Almería.

Deportivos: As, Marca, Mundo Deportivo, Relevo, Sport y Estadio Deportivo.

Economía: Cinco Días, El Economista y Expansión.

Magazines: ¡Hola!, Semana, Lecturas, Telva, Vogue, GQ, Vanity Fair y Harper's
Bazaar.

Divulgación y cultura: National Geographic, Muy Interesante, Computer Hoy,
Xataka, Directo al Paladar, Vitónica, Jot Down, Letras Libres y Zenda.

## Instalación en Chrome

La extensión se instala descomprimida porque no está publicada en la Chrome Web
Store. Son unos minutos y solo hay que hacerlo una vez.

### Antes de empezar

- Usa Google Chrome de escritorio. En Android o iOS no se pueden cargar
  extensiones descomprimidas.
- Descarga el archivo `paywall-unlocker-1.7.11.zip` desde la [web del
  proyecto](https://686f6c61.github.io/paywall-unlocker/#instalar) (o desde
  `dist/paywall-unlocker-1.7.11.zip` si lo empaquetas en local).
- Elige una carpeta estable, por ejemplo `~/Documentos/paywall-unlocker`.
  Chrome guarda la ruta: si luego mueves o borras la carpeta, la extensión deja
  de cargarse.

### Pasos

1. Descomprime el zip dentro de esa carpeta. Dentro debe quedar directamente el
   archivo `manifest.json` junto a `src/` e `icons/`.
2. Abre Chrome y escribe `chrome://extensions/` en la barra de direcciones
   (en Brave, `brave://extensions/`).
3. Activa el interruptor **Modo de desarrollador**, arriba a la derecha.
4. Pulsa **Cargar descomprimida**.
5. Selecciona esa carpeta, la que contiene `manifest.json`. No selecciones la
   carpeta superior.
6. La tarjeta de la extensión aparece en la lista. Pulsa el icono de pieza de
   puzzle de la barra de herramientas y fija «Paywall Unlocker» para tenerla
   a mano.

### Aviso de Chrome al reiniciar

Chrome muestra al arrancar una burbuja que dice que hay extensiones en modo
desarrollador. Pulsa **Mantener** para que no las desactive. Si alguna vez
aparece desactivada, vuelve a `chrome://extensions/` y actívala.

### Después de instalar

Abre un artículo de cualquier medio cubierto. La extensión debe mostrar el
cuerpo completo y encender el distintivo `ON`. Si el medio es gratuito, el
artículo se verá igual que sin la extensión y el distintivo no aparecerá.

![Artículo desbloqueado](assets/captura-articulo.png)

## Comprobación rápida

Para saber que está bien instalada:

1. Abre el popup desde el icono de la barra.
2. Comprueba que el sitio aparece como «Desbloqueo activo» y que el interruptor
   está encendido.
3. Entra en un artículo de pago. Debe verse completo y sin caja de suscripción.
4. El contador del popup debe subir de uno en uno, no con cada recarga.

Si el popup dice «Sitio no cubierto» en un medio de la lista, revisa que estás
en el dominio correcto y no en una página de AMP, autor o etiqueta.

## Uso

El icono abre un panel con el nombre del medio, su estado real («Desbloqueado»,
«Sin muro», «Sin artículo» o «No cubierto»), la fuente usada y el número de
párrafos restituidos.

Desde ahí se puede:

- Recargar sin perder la posición de scroll.
- Desactivar el desbloqueo solo en ese dominio, con opción de deshacer.
- Consultar el contador de hoy y el total, y reiniciarlo con confirmación.
- Buscar entre los 73 medios por nombre o dominio, agrupados por categoría, y
  abrir cualquiera en la pestaña actual.
- Consultar «Cómo funciona» y copiar un informe con la URL y el estado.

El panel sigue el tema claro u oscuro del sistema. La extensión nunca toca un
sitio desactivado. El contador se recorta solo a las 1.000 URL más recientes.

## Actualización

1. Descarga la versión nueva y descomprímela **sobre la misma carpeta**, de
   forma que `manifest.json` se reemplace.
2. Abre `chrome://extensions/`.
3. Pulsa **Recargar** en la tarjeta de la extensión.
4. Refresca las pestañas que tuvieras abiertas.

Si conservas el zip, puedes descomprimirlo en la carpeta de instalación y
sobrescribir. No cambies de carpeta: el identificador de la extensión depende
de la ruta y perderías el contador y las preferencias.

## Desinstalación

1. Abre `chrome://extensions/`.
2. Pulsa **Quitar** en la tarjeta.
3. Borra la carpeta de instalación si ya no la necesitas.

Los datos locales (contador, URL y sitios desactivados) se borran con la
extensión.

## Solución de problemas

**La extensión no aparece en la barra.**
Pulsa el icono de pieza de puzzle y fija «Paywall Unlocker». Si tampoco está
en la lista, vuelve a `chrome://extensions/` y comprueba que la tarjeta existe y
está activa.

**Chrome la desactiva al reiniciar.**
Es el aviso de extensiones en modo desarrollador. Pulsa **Mantener** en la
burbuja o actívala de nuevo en `chrome://extensions/`.

**El popup dice «Sitio no cubierto».**
Estás en un dominio que no está en la lista, probablemente una página de AMP,
un blog o una sección sin artículo. Abre la noticia en su dominio principal.

**El interruptor está apagado y no cambia.**
El popup necesita leer la pestaña activa. Cierra y vuelve a abrir el popup
desde el artículo, no desde `chrome://extensions/` ni desde una pestaña vacía.

**El artículo sigue cortado.**
Comprueba que el interruptor está encendido y recarga. Si persiste, el medio
habrá cambiado su muro: abre una incidencia con la URL y el medio. El README de
mantenimiento indica qué archivo corresponde a cada plataforma.

**El badge `ON` no aparece.**
Solo se enciende cuando la extensión ha tenido que reponer algo. En artículos
gratuitos no aparece, y es lo esperado.

**Otra extensión de paywall interfiere.**
Desactiva la otra extensión para ese sitio o desinstálala. Dos extensiones que
tocan el mismo cuerpo pueden pelearse.

**El contador no sube.**
Solo cuenta artículos con muro y una vez por URL. Recargar el mismo artículo no
lo incrementa.

## Cómo funciona

Cada plataforma tiene una rama independiente. Ninguna toca a las demás.

- **EL ESPAÑOL**: el cuerpo completo viaja en el HTML y el CSS lo oculta con
  `data-user-access="false"`. La extensión pone el atributo en `true`.
- **Vocento (ABC y regionales)**: destapa los nodos `.paywall[hidden]`, oculta
  `ev-paywall` y, en el muro duro, repone desde AMP o desde el JSON-LD.
- **El Confidencial**: quita la clase de cierre del cuerpo, cierra el resumen y
  oculta la caja.
- **El Mundo y Expansión**: reponen desde el AMP del medio y, si falla, desde el
  JSON-LD.
- **El País y cabeceras con `articleBody`**: usan el JSON-LD completo, sin
  peticiones adicionales, y lo trocean en párrafos.
- **Público**: elimina el recorte `line-clamp` y los bloques ocultos.
- **Vozpópuli**: cancela la navegación a `/registro` que su muro de
  consentimiento impone al lector que rechaza las cookies sin cuenta (no hay
  muro de pago) y publica un `__tcfapi` propio que evita la guardia TCF del
  loader.
- **Medios abiertos**: no se toca la página; solo se mantiene el interruptor.

Los cuerpos se vigilan con `MutationObserver` por si la página los vuelve a
truncar; la navegación interna (cambiar de artículo sin recargar) se sigue con
la Navigation API, sin sondeos. Los AMP se procesan con `DOMParser` y los nodos
se sanean. El contador se escribe en una cola desde el service worker para que
dos pestañas no se pisen.

## Permisos y privacidad

- `storage`: contador y hosts desactivados, en local.
- `tabs`: leer la pestaña activa y recargarla desde el popup.
- `host_permissions` solo para `amp.elmundo.es`, necesario para pedir su AMP sin
  las restricciones de CORS.
- `web_accessible_resources`: solo `src/vozpopuli-page.js` y solo para
  `vozpopuli.com`, necesario para su shim en el mundo de la página.
- El resto de sitios se declaran en `content_scripts`, sin permisos amplios.

No hay peticiones a servidores propios ni telemetría. Las únicas peticiones
externas son las versiones AMP de los artículos, al dominio de cada medio.

## Estructura y mantenimiento

| Ruta | Cometido |
| --- | --- |
| `manifest.json` | Manifiesto MV3 y sitios cubiertos |
| `src/core/` | Compartido: `common.js`/`.css` (vigilancia, navegación interna, cargador AMP/JSON-LD, saneado, estilos), `scroll.js`, `background.js` (service worker) y `popup.*` |
| `src/sites/elpais/` | El País, As, Mundo Deportivo, El Economista, La Vanguardia, Vogue, GQ, Vanity Fair, Harper's Bazaar, ¡Hola!, National Geographic, El Periódico, La Nueva España, Faro de Vigo, La Opinión de Málaga, La Provincia, Información, Levante-EMV y La Opinión de Murcia |
| `src/sites/cabeceras-varias/` | Cabeceras Varias: Diario de Mallorca, Diario de Sevilla, Málaga Hoy, Diario de Jerez, Huelva Información, Granada Hoy y Diario de Almería |
| `src/sites/vocento/` | ABC, El Comercio de Asturias, La Gaceta de Salamanca y regionales de Vocento |
| `src/sites/mundo/` | El Mundo, Expansión y Telva |
| `src/sites/elespanol/` | EL ESPAÑOL y cabeceras del grupo |
| `src/sites/elconfidencial/` | El Confidencial |
| `src/sites/vozpopuli/` | Vozpópuli: muro de consentimiento y shim de página |
| `src/sites/generico/` | Público, Eldiario.es y medios abiertos |
| `docs/` | Web estática (GitHub Pages): landing, capturas, descargas y fuentes locales |
| `CHANGELOG.md` | Historial de cambios por versión |
| `tools/fixtures/` | Copias reales para las pruebas |
| `tools/` | Verificación, diagnóstico e iconos |

Para actualizar un medio se toca solo su rama (`src/sites/<plataforma>/`) y su
prueba. Si un medio de una rama compartida cambia de mecanismo, se le da archivo
propio y se mueve su patrón de `matches`.

## Desarrollo y pruebas

```sh
npm install
npm run check
npm run setup-browser
npm run verify-navigation
npm run verify-security
npm run verify-fixtures
npm run verify-economia
npm run verify-vozpopuli
npm run verify
npm run verify-vocento
npm run verify-elmundo
npm run verify-elconfidencial
npm run verify-generic
npm run verify-scroll
npm run edge
npm run icons
```

Chrome 158 retiró `--load-extension` de las compilaciones de marca; las pruebas
usan Chrome for Testing en `.browsers`. El País, Expansión y El Economista
bloquean el navegador de pruebas con DataDome; sus verificaciones usan copias
reales del HTML.

## Historial de cambios

Cada versión está en [CHANGELOG.md](CHANGELOG.md) y en las
[releases de GitHub](https://github.com/686f6c61/paywall-unlocker/releases), con el
zip y su hash.

## Límites conocidos

- Los 24 medios hoy abiertos se comprobaron con varios artículos, pero pueden
  activar un muro cuando quieran y habría que revisarlos.
- La web lista solo los 40 medios con muro activo; los abiertos no se tocan.
- En Vocento y Cabeceras Varias se verificó un representante por plataforma; el
  resto hereda el mecanismo.
- El AMP puede no existir en directos o piezas especiales; el JSON-LD cubre el
  texto, no las imágenes.
- Chrome puede desactivar la extensión tras una actualización del navegador; se
  vuelve a activar en `chrome://extensions/`.
- No está publicada en la Chrome Web Store, así que no se actualiza sola.

## Aviso legal

El texto y las imágenes siguen siendo propiedad de cada medio. La extensión solo
cambia cómo se presenta lo que la página ya entrega; no sustituye a una
suscripción si se quiere apoyar el proyecto editorial.
