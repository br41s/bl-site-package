# Proceso de release — Uso interno

Documento interno para el equipo de BigLobster. Describe cómo sacar un cambio
del paquete `bl-site-package` a producción sin romper los sitios de los
clientes.

`bl-site-package` es un paquete compartido: el mismo código corre en nuestra
instancia de pruebas en Coolify **y** en el entorno de cada cliente. Por eso
todo cambio pasa primero por pruebas antes de tocar a ningún cliente.

**Nuestro entorno de pruebas** es el canario: la app `s-he6wun` de Coolify (una
instancia del pool de Site Launch), servida en `https://cliente.biglobster.top` y
en su dirección de pool `https://s-he6wun.sites.biglobster.top`. Desde el
2026-12-16 es **un cliente de verdad del flujo de alta**: se creó como un
cliente nuevo por `/conectar` (pedido `canary-20261215`, negocio ficticio
«Bicicletas Ondina (demo)») y la sirve el perfil de Hermes `bl-canario`, con sus
agentes. **Auto-despliega `main`** en cada push (fuente GitHub App
`br41s-coolify`; las demás apps del pool no, ver el paso 7). Cada cambio llega
ahí antes que a ningún cliente. La referencia anterior (app `bl-site-package`,
perfil `bl-cliente`) está parada, no borrada.

**Está oculta y no se indexa.** Corre con `STAGING=true` (cabecera `noindex` y
`robots.txt`/sitemap cerrados) y con la protección de acceso
(`SITE_ACCESS_USER` / `SITE_ACCESS_PASSWORD`, ver `DEPLOY.md`; el perfil
`bl-canario` guarda las mismas como `BL_SITE_ACCESS_*`). Su contenido lo escriben
sus propios agentes, como el de cualquier cliente: no le lances
`scripts/seed-demo.mjs --write` (sección «Contenido de la instancia de pruebas»).

**Los entornos de cliente son distintos entre sí.** El primer cliente,
Shoroban, corre sobre **Plesk/Passenger (Debian)** en `shoroban.com`
(producción, dominio principal desde 2026-08-19). `prueba.shoroban.com` fue el
staging usado para validar antes del corte; **está retirado desde 2026-09-10**
y ya no figura en `fleet/manifest.json`. Shoroban se valida contra la instancia
de pruebas compartida (paso 6) y luego contra su propia producción. Otros
clientes futuros pueden usar un hosting, distribución o panel diferentes. No
asumas que "cliente" == "Plesk": cada uno se verifica por separado.

---

## Flujo (staging-first)

1. **Cambio en una rama** → abre PR contra `main`.
2. **Bump de versión** en la rama, antes de mergear: `npm version patch`
   (o `minor`/`major` según el alcance) — actualiza `package.json` +
   `package-lock.json` y crea un tag `vX.Y.Z` local. Push del tag junto con
   la rama: `git push origin <rama> --tags`. Todas las instancias
   comparten el mismo `package.json`, así que sin este paso `GET
   /api/site/status` reporta la misma versión para siempre y el check de
   "instancia desactualizada" del agente de mantenimiento (hermes-sandbox)
   queda inerte — ver el aviso en la sección de abajo.

   Antes de mergear, verifica que el bump está hecho:
   ```bash
   node scripts/check-version-bump.mjs
   ```
   **Esto lo verifica CI**: el job `Version bump` de
   `.github/workflows/ci.yml` corre ese mismo script en cada PR y sale en
   `FAIL` si la rama cambia código sin bump. Ejecútalo también en local si
   quieres saberlo antes de abrir el PR. Están exentos los cambios que no
   llegan a ejecutarse en ninguna instancia: documentación (`.md`),
   `.github/`, `fleet/` y `scripts/`.

   El job solo corre en `pull_request`: en un push a `main`, `HEAD` *es*
   `origin/main`, así que el script no vería cambios y pasaría sin comprobar
   nada. **Un cambio que llegue a `main` sin PR se salta esta puerta** — y
   esta cuenta no puede forzar protección de rama, así que la regla sigue
   siendo abrir PR para todo lo que toque código.

   Hasta 2026-09-20 este script era solo local y nadie estaba obligado a
   ejecutarlo. Así se mergeó el wrapper de tablas (PR #81) sin bump: el CI
   estaba verde, que era lo único que se miraba. Se corrigió después con
   v1.8.4, ya en `main`, y el hueco entre el merge y el bump dejó a
   `fleet-check.mjs` informando de instancias al día que no lo estaban.
3. **Revisión** → corre `/review` sobre la rama (los cambios de nivel sistema
   son *advisory*: los revisa una persona antes de mergear).
4. **Merge a `main`.**
5. **Espera al despliegue automático** de la app `bl-site-package` en Coolify
   (instancia de pruebas, `https://cliente.biglobster.top`): el merge a `main` lo
   lanza solo. Antes del smoke test, confirma que ya corre la versión nueva:
   ```bash
   FLEET_PASSWORD_BLCLIENTE=... FLEET_AUTOMATION_KEY_BLCLIENTE=... node scripts/fleet-check.mjs
   ```
   `FLEET_PASSWORD_BLCLIENTE` es la contraseña del panel del canario (la del
   correo de alta de `canary-20261215`); el nombre de la variable se mantiene.
   `FLEET_AUTOMATION_KEY_BLCLIENTE` es su clave de automatización: el canario
   tiene Turnstile en el login y sin ella sale «estado ilegible». Las dos están
   en el `.env` del perfil de Hermes `bl-canario` (`BL_SITE_PANEL_PASSWORD`,
   `BL_SITE_AUTOMATION_KEY`); léelas de ahí en el mismo comando, sin pegarlas.
   Si sigue `DESACTUALIZADA` pasados unos minutos, el webhook no llegó:
   redespliega a mano desde Coolify. Sin esta comprobación, el smoke test podría
   estar mirando la versión anterior.
6. **Smoke test** contra pruebas, con las credenciales de la protección de
   acceso en el entorno (nunca como argumento):
   ```bash
   SITE_ACCESS_USER=... SITE_ACCESS_PASSWORD=... scripts/smoke-test.sh https://cliente.biglobster.top
   ```
   Debe salir en verde (exit 0). Si falla, **para**: no se toca a ningún
   cliente hasta arreglarlo. Con las dos variables puestas, el script comprueba
   además que `/` responde 401 sin credenciales: si sale 200, la protección
   está apagada.

   Ojo con lo que este paso comprueba de verdad: la instancia de pruebas tiene
   páginas, blog e imágenes ficticias, pero **no tiene catálogo** (los productos
   solo llegan por el feed de un distribuidor). Un fallo que solo aparezca con
   el catálogo pasa este paso sin despeinarse.

   Contra el entorno de un cliente conviene fijar un suelo absoluto, porque el
   fichero de baseline es local a la máquina desde la que lo lances:
   ```bash
   MIN_PRODUCTS=14000 scripts/smoke-test.sh https://shoroban.com
   ```
7. **Solo con pruebas en verde**, despliega en el entorno de cada cliente uno
   a uno, y corre el smoke test contra cada uno:
   ```bash
   scripts/smoke-test.sh https://shoroban.com          # producción del cliente
   ```
   Shoroban no tiene staging propio: se retiró `prueba.shoroban.com` y la
   validación previa es el paso 6 contra la instancia de pruebas compartida.
   Ojo con lo que eso deja fuera — pruebas no tiene catálogo, así que un fallo
   que solo aparezca con 14.000 productos llega directo a producción del cliente. Mira el diff con ojo
   crítico antes del paso 7.

Regla de oro: **nunca** se despliega directamente a un cliente sin que el
cambio haya estado verde en pruebas primero.

**Las instancias del pool de Site Launch siguen la release igual que la
referencia.** Son las apps del proyecto `sites` de Coolify, libres o ya de un
cliente (`DEPLOY.md`, «Dónde se aloja una web nueva»), y tienen el
auto-deploy apagado a propósito: un merge a `main` no las toca. En el paso 7,
con la referencia en verde, se redespliega cada una desde Coolify como un
cliente más, con su smoke test. Una instancia del pool corre siempre la última
release verde en la referencia, nunca `main` por delante de ella. Hermes avisa
de una que se queda atrás (`app_drift` y las sondas horarias del registro).

Ojo: el runner crea las instancias nuevas desde `main`. Entre un merge y el
smoke test verde de la referencia, una instancia creada en ese hueco lleva una
versión sin verificar. Mientras no se pueda fijar un tag (pendiente del plan
de Site Launch: tag en la fuente de Coolify o imagen por `vX.Y.Z`), no
mergees a `main` si no vas a seguir la release hasta el paso 6 ese mismo día.

**Comprueba la versión tras el deploy** con el chequeo de flota:

```bash
FLEET_PASSWORD_SHOROBAN_PROD=... node scripts/fleet-check.mjs
```

Cada despliegue de `fleet/manifest.json` debe reportar el `vX.Y.Z` del paso 2.
Una instancia `DESACTUALIZADA` sigue en el `package.json` viejo — no se
reinició (ver la sección de rebuild/restart más abajo) o el `git pull`/deploy
no se completó. (`GET /api/site/status` requiere autenticación; el script hace
el login por ti con la contraseña del panel de cada instancia.)

**Resuelto (2026-09-10):** la entrada `shoroban-staging` se ha borrado de
`fleet/manifest.json`. Apuntaba a `https://prueba.shoroban.com`, que dejó de
servir la app (a 2026-09-10 devolvía un 404 de Apache en todas las rutas,
incluida `/`), y mientras estuvo redirigiendo hacía que `fleet-check.mjs`
reportara dos veces la misma instancia de producción. Shoroban queda con una
sola entrada, `shoroban-prod`.

---

## Funciones nuevas: apagadas en los clientes, encendidas en el canario

Regla de Brais (2026-12-09). Cambia el papel de la instancia de pruebas: deja
de estar sin configurar.

1. **Lo que cambia lo que ve un visitante, o las URLs, sale apagado.** Una
   función nueva que altere el HTML público o las direcciones del sitio llega
   a cada cliente desactivada y se enciende cliente a cliente desde `/setup` o
   el panel. Las correcciones, la seguridad y el rendimiento sin cambio visible
   salen encendidos para todos.
2. **Un cliente que no enciende nada no ve cambiar su HTML.** Lo garantiza
   `src/build/single-language-snapshot.test.js`: construye un despliegue con la
   forma del de Shoroban (un idioma, aspecto Clásico, catálogo, B2B, blog,
   WhatsApp; datos inventados en `src/build/fixtures/shoroban-like.js`) y
   compara el hash de cada página con `fixtures/single-language-snapshot.json`.
   Una página nueva, perdida o distinta hace fallar `npm test`. Si un cambio
   *debe* alterar esas páginas (una corrección visible, por ejemplo), se
   regenera con
   `UPDATE_SNAPSHOT=1 node --test src/build/single-language-snapshot.test.js`
   y la PR dice qué cambia y por qué. Solo se normalizan el año del pie y el
   orden de las líneas del sitemap: Eleventy ordena `collections.all` por la
   fecha de creación de cada fichero fuente, que depende del checkout y no del
   código.
3. **Canario obligatorio.** La instancia de referencia
   (`https://cliente.biglobster.top`, `role: reference` en
   `fleet/manifest.json`) es un cliente de Site Launch y corre lo mismo que un
   cliente recién dado de alta, vigilada (Brais, 2026-12-16; antes corría con
   todas las opciones encendidas). Una opción se enciende ahí antes de dársela a
   ningún cliente. Todo cambio del repo se despliega ahí primero (pasos 5 y 6
   del flujo) y solo pasa a un cliente cuando está en verde: `fleet-check` y el
   agente de mantenimiento sin alertas. Si falla, se arregla ahí antes de
   seguir.
4. Las opciones no se retiran por falta de uso.

**Opciones excluyentes.** Algunas no caben todas en una instancia: los cinco
estilos (`site_style`: Clásico, Cálida, Editorial, Studio, Despacho) son uno
por sitio. La referencia corre uno, y se cambia al estilo que toque un cambio
mientras se valida; los otros cuatro quedan cubiertos en cada `npm test` por los
tests de build por estilo (`src/build/layout-*.test.js`,
`src/build/calida-sections.test.js`), que construyen cada estilo con contenido
de ejemplo, en uno y en varios idiomas. Lo que esos tests no ven es el aspecto:
un cambio de CSS o de plantilla de un estilo se mira además en local, con
capturas de escritorio y móvil, antes del merge.

---

## Inventario de la flota (`fleet/manifest.json`)

Qué despliegues existen, de qué cliente son, dónde corren y cómo se
actualizan vive en `fleet/manifest.json` — no en la memoria de nadie. Dar de
alta un cliente nuevo es añadir sus entradas ahí en una PR (`npm test` valida
el fichero). Detalle de campos y uso en `fleet/README.md`.

`scripts/fleet-check.mjs` recorre el manifest y reporta, por despliegue,
disponibilidad y versión frente a la última publicada en `main`. Sale con
código ≠ 0 si algo está caído o desactualizado, igual que el smoke test. El
agente de mantenimiento (hermes) hace este mismo chequeo en continuo con las
credenciales de su perfil; el script es la vista bajo demanda del operador.

---

## Qué cubre pruebas y qué NO

Nuestra instancia de pruebas corre sobre **Alpine/Docker** (multi-stage
`Dockerfile`, base `node:22-alpine`). Los entornos de cliente corren sobre otra
cosa: el primero, Shoroban, sobre **Plesk/Passenger (Debian)**
(`passenger-startup.cjs`, Node 22); otros clientes pueden diferir. Son entornos
distintos del de pruebas y, potencialmente, distintos entre sí.

Pruebas **sí** detecta:
- Endpoints rotos (500, 404 donde no toca).
- Fallos de arranque (el server no levanta, el build de Eleventy peta).
- Regresiones en funcionalidad compartida (panel, blog, catálogo, reservas).
- Errores de datos/lógica que afectan a todos los clientes por igual.

Pruebas **no** detecta problemas específicos del entorno de cada cliente:
- Compilación de módulos nativos (`better-sqlite3`) en el SO del cliente
  (p. ej. Debian) vs Alpine.
- Rutas, permisos y versión de Node concretas de ese hosting/panel.
- Variables de entorno o almacenamiento mal configurados en un cliente concreto.
- Estado del dominio/DNS/HTTPS de cada cliente.

Por eso la verificación por cliente (paso 7) sigue siendo obligatoria aunque
pruebas esté en verde.

---

## Smoke test

`scripts/smoke-test.sh <base-url>` comprueba los endpoints clave tras un
deploy. Solo necesita `bash` + `curl`. Sale con código distinto de cero si
falla cualquier check, así que sirve para bloquear un release.

Comprueba:
- `GET /api/site/config` → 200 + JSON (arrancaron DB y capa de config).
- `GET /api/blog/posts` → 200 (funciona la ruta de artículos).
- `GET /` → 200 (se sirve el build de Eleventy).
- `GET /setup` → 200 (wizard accesible).
- `GET /panel` → 200 ó 302 (la ruta está cableada; 302 = aún sin configurar,
  redirige a `/setup`).
- `GET /data/app.db` → **NO 200** (404/403). Puerta de seguridad: un 200 aquí
  significa que el document root está sirviendo el directorio `data/` de la app
  y la base de datos es descargable (el incidente de Shoroban). Es un fallo duro.
- `GET /.env` → **NO 200** (404/403). Misma clase de fuga: ficheros internos
  expuestos por un docroot mal configurado.

Como los checks de `/` y `/api/site/config` exigen exactamente 200, un arranque
roto (p. ej. el crash de ABI de `better-sqlite3`, que devuelve 500 en todo el
sitio) también los hace fallar: el smoke test bloquea tanto una fuga de datos
como un arranque caído.

**Contra un sitio con protección de acceso** (`SITE_ACCESS_USER` /
`SITE_ACCESS_PASSWORD` en el servidor, ver `DEPLOY.md`), pon las mismas dos
variables en tu entorno antes de lanzarlo. El script las manda en una cabecera
`Authorization` leída de un fichero temporal `0600`, nunca en la línea de comandos
ni en la salida, y añade un check: `GET /` sin credenciales → **401**. Con solo una
de las dos puestas, sale con código 2 sin hacer ninguna petición.

---

## Contenido de la instancia de pruebas (`scripts/seed-demo.mjs`)

> **Desde el 2026-12-16 no se usa contra `cliente.biglobster.top`.** La referencia
> es ahora un cliente de Site Launch y su contenido lo escriben sus agentes;
> `--write` lo pisaría. El script queda para una instancia de demo aparte.

La instancia de pruebas muestra un negocio **ficticio** («Bicicletas Ondina (demo)»,
en un pueblo inventado), para que cada superficie que la plataforma sabe pintar
tenga algo que enseñar: páginas, tarjetas y FAQ de Cálida, bloques de Servicios,
blog con portadas, juego de portada y legales. No usa marcas, personas, teléfonos
ni correos reales: el teléfono es del rango que Ofcom reserva para ficción y el
correo es de `example.com`. Las imágenes se dibujan en código (formas, sin caras).

```bash
FLEET_PASSWORD_BLCLIENTE=... SITE_ACCESS_USER=... SITE_ACCESS_PASSWORD=... \
  node scripts/seed-demo.mjs https://cliente.biglobster.top            # solo enseña el plan
FLEET_PASSWORD_BLCLIENTE=... SITE_ACCESS_USER=... SITE_ACCESS_PASSWORD=... \
  node scripts/seed-demo.mjs https://cliente.biglobster.top --write    # escribe
```

- **Sin `--write` no escribe nada.** Con `--write`, primero guarda una copia de la
  configuración pública y de los artículos en `.seed-backups/` (fuera de git).
- **Es idempotente:** la segunda pasada no crea ni cambia nada. Los artículos se
  identifican por título y solo se reescriben si cambian. Los que no son del
  contenido demo se dejan como están. El dry run también lo refleja: calcula la URL
  que el servidor daría a cada imagen (el hash de su WebP), así que sobre una
  instancia ya sembrada dice «subiría 0» y «updated 0».
- En una instancia **sin configurar** completa el setup con la contraseña de
  `FLEET_PASSWORD_BLCLIENTE` (la del manifest). Si ya está configurada con otro
  nombre, avisa y no lo cambia: el nombre y el sector solo se cambian con el reset
  del panel, que borra la configuración y los artículos.
- **No hay catálogo ni B2B:** ninguna ruta de la API crea productos (solo llegan
  por el feed del distribuidor) y una cuenta B2B manda un email al crearse.
- **Escribe los tres idiomas: español (por defecto), alemán e inglés.** Pone
  `site_languages = es,de,en`, así que la instancia sirve `/de/` y `/en/` además
  del español. Las páginas en alemán e inglés son traducciones (textos por
  idioma); los artículos son 4 por idioma, enlazados al original con
  `translation_of`, con la misma portada y el mismo enlace del CTA. Las traducciones
  se sirven en `/de/blog/<slug>` y `/en/blog/<slug>`, nunca en `/blog/<slug>`: la `url`
  de cada artículo en `GET /api/blog/posts` es la que hay que comprobar. El sitemap
  sale vacío aquí a propósito (`STAGING=true`), tenga o no `site_url`.
- El contenido vive en `scripts/seed-demo-content.mjs`: `es` es la fuente y `de`
  y `en` son traducciones con la misma forma. Para otro idioma, añade su objeto y
  su código a `SITE_LANGUAGES`.
- Las preguntas frecuentes van con el título de cada idioma («Preguntas
  frecuentes», «Häufige Fragen», «Frequently asked questions»), que el parser
  (`FAQ_HEADING_TEXT` en `src/content/structured-data.js`) reconoce.
- **Solo sirve en una instancia cuyo idioma principal sea el español** (o sin
  configurar). Si es otro, se para antes de escribir: el español iría a los textos
  del idioma principal.

---

## Cuándo hace falta rebuild/restart (plantillas y código vs. contenido)

`_site/` (el build de Eleventy) **no está en el volumen persistente**: se regenera
desde cero en cada arranque (`buildOnStartup`, `src/server.js`). Además, los cambios
de CONTENIDO (textos de página, blog) escritos desde el panel o el agente disparan un
rebuild en caliente (`scheduleRebuild`). Consecuencia práctica al desplegar:

- **Cambios de contenido** (un texto, un artículo): se ven solos, sin reiniciar.
- **Cambios de plantilla, CSS o código** (una release del paquete — p. ej. el render
  Markdown de las páginas o un campo de config nuevo como `page_index_body`):
  **necesitan reiniciar la app.** El reinicio (a) carga el código nuevo y (b) regenera
  `_site/` con las plantillas nuevas. No hace falta un `npm run build` aparte.
  - En **Coolify** el despliegue del paso 5 (automático, o a mano si el webhook no
    llega) reconstruye la imagen y reinicia el contenedor.
  - En **Plesk** es el `touch tmp/restart.txt` (o *Restart App*) del runbook de abajo,
    tras el `git pull`. Solo hace falta `npm ci` si cambiaron dependencias.

  Sin reinicio, el servidor sigue con el código viejo (un campo de config nuevo se
  rechaza en la allowlist de `/api/site/texts` y no se expone en `site.js`) y sirve el
  `_site/` antiguo (las páginas no reflejan el cambio de plantilla). Ojo con el orden:
  si un agente de contenidos (onboarding/gap-hunter) ya está apuntando a un campo nuevo,
  reinicia el sitio del cliente **antes** de su próxima ejecución.

---

## Limpieza de imágenes subidas (`data/uploads`)

Las imágenes de portada de blog (`articles.image_url`) y las de página
(`page_*_image`) se guardan como WebP con nombre por hash de contenido en
`data/uploads`, sobre el volumen persistente. Al reemplazar una portada o borrar
un artículo, el fichero antiguo queda huérfano. Con el gap-hunter de Hermes
regenerando portadas a diario, sin limpieza el directorio crecería sin límite.

`src/media/cleanup-uploads.js` hace un barrido periódico (al arrancar y luego a
diario, `30 4 * * *`) que borra los `*.webp` de `data/uploads` **no referenciados
por ninguna** `articles.image_url` ni config `page_*_image`. Detalles del diseño:

- **Solo toca ficheros con nombre-hash** (`^[a-f0-9]{32}\.webp$`, lo que produce
  `optimizeToWebp`). Los `logo.*` y cualquier otro fichero quedan intactos por
  construcción, no por un caso especial.
- **Hash compartido a salvo**: si varias filas apuntan al mismo fichero, basta
  con que una lo referencie para conservarlo.
- **Ventana de gracia de 1 h**: una subida se escribe en disco antes de que la
  petición posterior guarde la fila que la referencia; saltarse los ficheros
  recién modificados evita borrar una subida a medio flujo.

No requiere configuración ni intervención en el despliegue. No borra nada que
esté referenciado.

---

## Copias de seguridad (`GET /api/site/backup`) y cómo restaurar

El agente Website Maintenance (Hermes) descarga **una copia al día** de cada
sitio y guarda las **tres últimas**. El sitio solo la genera; guardarla, rotarla
y avisar si falla es cosa de Hermes.

**Qué devuelve.** `GET /api/site/backup` con el mismo token de panel que
`/api/site/status` (`POST /api/auth/login`). Responde un `.tar.gz`
(`bl-site-backup-AAAAMMDD-HHMMSS.tar.gz`, hora UTC) con `Content-Length` y
`X-Backup-Sha256`, el SHA-256 del fichero entero: Hermes lo compara con lo que
guardó antes de borrar la copia más antigua. Dentro:

| Entrada | Qué es |
|---|---|
| `app.db` | Copia **consistente** de la base de datos (API de backup online de SQLite, no una copia del fichero). Un solo fichero, sin `-wal` ni `-shm`. |
| `uploads/` | Todo `UPLOADS_DIR` (logo, portadas, imágenes de página), con sus rutas. Sin ficheros ocultos (los `.logo-*.tmp` a medio escribir) ni enlaces simbólicos. |
| `backup.json` | `app_version` (la release que escribió la copia), `created_at`, número de ficheros en `uploads/`. |

No incluye nada regenerable: ni `_site*` (se reconstruye al arrancar) ni
`data/tmp` (el feed se vuelve a descargar). **La copia contiene secretos**:
la contraseña del panel, el `jwt_secret`, la key de OpenRouter y los pedidos y
mensajes de los clientes. Se guarda como la propia `app.db`: fuera de cualquier
directorio servido y sin permisos de lectura para otros usuarios.

**Cómo se genera.** En un directorio temporal `.backup-*` junto a `DB_PATH`
(nunca en memoria ni en un directorio servido), y solo después se envía. Una
petición a la vez por proceso: la segunda recibe `503 {"error":"backup_in_progress"}`.
Si el cliente corta la descarga, el trabajo se aborta y el temporal se borra;
si el proceso muere a medias (un reinicio de Passenger), la siguiente copia
borra los temporales de más de 6 h.

**Coste medido** (en local, catálogo sintético con la forma del de Shoroban,
2026-12-15; la DB real de Shoroban no se ha medido):

| Datos | `app.db` | Archivo | Tiempo | Pausa máx. del event loop |
|---|---|---|---|---|
| 20.444 productos, 150 imágenes | 49 MB | 23 MB | 1,4 s | 36 ms |
| 81.776 productos, 1.000 imágenes | 193 MB | 115 MB | 5,9 s | 42 ms |

Crece de forma lineal con la DB. En disco hace falta, mientras dura, el tamaño
de `app.db` más el del archivo comprimido, junto a `DB_PATH`.

### Restaurar una copia (manual, a propósito)

No hay endpoint de restauración: sobrescribir la base de datos de un cliente por
HTTP es demasiado peligroso. **Ensayado en la instancia de referencia**
(`cliente.biglobster.top`) el 2026-12-15 con 1.38.2: copia de 173 KB, la web
vuelve idéntica (portada, blog, imágenes, panel) en unos 90 s de arranque.

1. **Comprueba la copia.** `sha256sum bl-site-backup-….tar.gz` debe dar el
   `X-Backup-Sha256` que Hermes guardó con ella. `tar -tzf` debe listar
   `backup.json`, `app.db` y `uploads/`.
2. **Mira la versión.** `tar -xzOf bl-site-backup-….tar.gz backup.json`: el
   código desplegado debe ser esa `app_version` o una posterior, nunca anterior.
3. **Extrae fuera del document root**, p. ej. en `~/restauracion/`:
   `tar -xzf bl-site-backup-….tar.gz -C ~/restauracion`. Si hay `sqlite3`,
   `sqlite3 ~/restauracion/app.db "PRAGMA integrity_check"` debe decir `ok`.
4. **Para la app.** Docker/Coolify: para el contenedor. Plesk: desactiva Node.js
   en el dominio. Con la app en marcha, el proceso seguiría escribiendo en la
   base de datos antigua.
5. **Aparta los datos actuales, no los borres.** Renombra los **tres** ficheros
   de la base de datos (`app.db`, `app.db-wal`, `app.db-shm` en la carpeta de
   `DB_PATH`), por ejemplo con el sufijo `.antes-restauracion`, y lo mismo con
   la carpeta de `UPLOADS_DIR`. Un `app.db-wal` viejo que se quede junto a la
   `app.db` restaurada se aplicaría encima y la corrompería.
   Si prefieres no renombrar: copia los tres ficheros y la carpeta de uploads a
   otra carpeta (`cp -a`), y después vacía `app.db-wal` y `app.db-shm`
   (`: > app.db-wal`), nunca los dejes con su contenido. Un `-wal` vacío
   equivale a no tenerlo.
6. **Copia la copia en su sitio.** `~/restauracion/app.db` a la ruta de
   `DB_PATH`, y `~/restauracion/uploads/` como la nueva carpeta de
   `UPLOADS_DIR`, con el mismo propietario y permisos que tenían.
   Si la carpeta de uploads actual tiene ficheros que no están en la copia,
   sobran: la copia es la verdad. Quítalos o déjalos; no rompen nada, pero
   ocupan sitio.
7. **Arranca la app.** Reconstruye el sitio entero al arrancar.
   Docker/Coolify: `docker start <contenedor>` arranca la misma imagen; no hace
   falta redeploy. El arranque reconstruye la web con 11ty antes de escuchar
   (unos 90 s en la referencia).
8. **Verifica.** `scripts/smoke-test.sh https://<dominio>` en verde y
   `curl -s https://<dominio>/api/site/config | head -c 120` con el
   `company_name` del cliente. La contraseña del panel y el `jwt_secret` vuelven
   a los de la fecha de la copia, así que las sesiones abiertas caducan y Hermes
   vuelve a iniciar sesión solo.
   La referencia está detrás de una contraseña de acceso (HTTP Basic): sin ella
   las páginas públicas dan 401. `/api/*` y `/panel` quedan fuera de esa
   protección (salvo `POST /api/setup/complete`), así que el `curl` de
   `/api/site/config` responde igual. `Content-Length` puede no llegar
   detrás de Cloudflare: la integridad la da `X-Backup-Sha256`.

Cuando todo esté bien, los ficheros `.antes-restauracion` se pueden borrar a mano.

---

## Estructura de directorios y document root (seguridad)

**Regla de oro: el document root del servidor web solo puede servir estáticos
públicos. Nunca puede ser la raíz de la aplicación.** La raíz contiene
`data/app.db` (base de datos SQLite con la contraseña del panel en texto plano,
el `JWT_SECRET`, la API key de OpenRouter del cliente y los mensajes de
contacto), además de `src/`, `node_modules/`, `.env` y `.git/`.

En la instancia de pruebas (contenedor Node, Express sirve todo) el problema no se da: Express es
el único servidor y **nunca** sirve la raíz de la app — solo `_site/` (build de
Eleventy), `web/` (assets del panel/setup) y `/uploads`. Una petición a
`/data/app.db` cae en el 404. No hay nginx sirviendo ficheros directamente.

En **Plesk** (y cualquier hosting donde nginx/apache sirve estáticos del
document root directamente, antes de pasar a la app), si el document root ==
raíz de la app, `GET /data/app.db` lo sirve el servidor web sin pasar por
Express y **descarga la base de datos entera**. Esto le pasó a Shoroban.

**El paquete incluye `public/`** como frontera del document root. Es un
directorio (casi) vacío a propósito: su único fin es ser el document root en
Plesk, de modo que nginx solo pueda servir lo que haya dentro (nada sensible) y
todo lo demás se proxye a Passenger → Express, que decide qué se sirve. No metas
en `public/` nada de la app.

Defensa en profundidad, además de la estructura:
- **Guard de arranque** (`src/db/database.js`): si `DB_PATH` resuelve dentro de
  un directorio que la app sirve (`_site/`, `web/`, `public/`, `data/uploads/`),
  el proceso **se niega a arrancar** — antes incluso de abrir/crear el fichero.
- **Deny de `/data`** (`src/server.js`): ninguna ruta bajo `/data` se sirve por
  HTTP (404), aunque un futuro montaje estático o un symlink lo intentara.
- **Puertas del smoke test**: `/data/app.db` y `/.env` deben devolver NO-200.

---

## Runbook de despliegue en cliente Plesk/Passenger

Procedimiento razonado para el go-live y las actualizaciones en un servidor
Plesk/Passenger (Debian). Documentado a partir del rollout de Shoroban. **No se
aplica hasta que el cambio esté verde en pruebas** — ver flujo
staging-first arriba. Pasos, en orden:

1. **Document root correcto (CRÍTICO, seguridad).** En Plesk → *Node.js*:

   | Campo (Plesk)                    | Valor              |
   | -------------------------------- | ------------------ |
   | **Raíz de la aplicación** (Application Root) | `/httpdocs`        |
   | **Raíz del documento** (Document Root)       | `/httpdocs/public` |
   | **Archivo de inicio** (Startup File)         | `passenger-startup.cjs` |

   Plesk mismo lo avisa: *"set the document root to a subdirectory of the
   application root (like public/) for security."* Con esto nginx solo sirve
   `public/`; `data/`, `src/`, `node_modules/`, `.env` y `package.json` quedan
   fuera de su alcance.

   **Gotchas (los pisamos en Shoroban):**
   - Los dos campos se confunden con facilidad. Solo cambia el **Document Root**
     a `public/`; el **Application Root** se queda en `/httpdocs`. Si inviertes
     los dos, Passenger busca `passenger-startup.cjs` dentro de `public/`, no lo
     encuentra, y todo el sitio da 500.
   - **`public/` tiene que existir ANTES** de poner el Document Root, o Plesk
     rechaza el valor (*"El nombre de archivo /httpdocs/public no es válido"*).
     Se crea con el `git pull` (el repo trae `public/.gitkeep`); si aún no has
     hecho pull, créalo a mano en *Administrador de archivos* → `httpdocs` →
     *Crear → Directorio* → `public`.
   - Con el Document Root ya en `public/`, comprueba desde fuera que el código
     dejó de ser servible: `GET /src/server.js` y `GET /package.json` deben dar
     **404** (el smoke test lo verifica).

2. **Backup de `data/` FUERA de `httpdocs`** (nunca re-clonar el repo encima; se
   perdería la DB). Copia `data/` a una ruta fuera del document root, p. ej.
   `~/bl-data/`, y usa esa ruta como `DB_PATH` (ver punto 6).

3. **Traer el código**: `git pull --ff-only` (no re-clonar).

4. **Versión de Node**: debe ser **22.x, 22.12 o superior** (`engines` en
   `package.json` exige `>=22`), y debe coincidir con la versión contra la que
   se compiló el módulo nativo `better-sqlite3`. En Plesk se fija en la config
   Node del dominio. Node 20 ya no vale: `better-sqlite3` no publica binario
   para su ABI (ver cabecera del `Dockerfile`) y `sanitize-html` exige
   `>=22.12.0`, la primera 22.x que hace `require()` de un módulo ESM.

5. **Instalar dependencias**: `npm ci --omit=dev`.
   - **Al cambiar la versión de Node hay que RECONSTRUIR el binario nativo**:
     `npm rebuild better-sqlite3` (o un `npm ci` limpio). Si no, al arrancar
     salta un `NODE_MODULE_VERSION` mismatch (ABI). Caso real de Shoroban:
     binario compilado para Node 24 (ABI 137) contra runtime Node 22 (ABI 127)
     → 500 en todo el sitio.

6. **Variables de entorno** (Plesk → Node → Environment variables):
   - `DB_PATH` = ruta a la DB **fuera del document root** (la del backup del
     punto 2, p. ej. `/var/www/vhosts/<dominio>/bl-data/app.db`). Es el estándar,
     no opcional.
   - `STAGING=true` en el subdominio de staging (`prueba.<dominio>`); en go-live,
     **quitarla** y poner `SITE_URL=https://<dominio>`.
   - Para enseñar la web antes de cambiar el DNS, `SITE_ACCESS_USER` y
     `SITE_ACCESS_PASSWORD` (ver `DEPLOY.md`); en go-live, **quitarlas**.
   - **NO** definir `OPENROUTER_API_KEY`: el código la prioriza sobre la key BYOK
     que el cliente introduce en `/setup`, así que definirla aquí ignora en
     silencio la del cliente.

7. **Reiniciar Passenger**: `touch tmp/restart.txt` en la raíz de la app, o el
   botón *Restart App* en Plesk.

8. **Smoke test**: `scripts/smoke-test.sh https://<dominio>` (o el de staging).
   Debe salir en verde, incluidas las puertas de seguridad `/data/app.db`,
   `/.env`, `/src/server.js` y `/package.json` (todas NO-200). Córrelo desde tu
   máquina (o cualquier host con `curl`): es un chequeo HTTP externo, no hace
   falta ejecutarlo dentro del contenedor/servidor.

9. **Verifica que la DB es la correcta, no una vacía.** Si `DB_PATH` apunta a una
   ruta donde no está el `app.db` poblado, la app **crea uno vacío ahí sin
   avisar** y `/panel` redirige a `/setup` (config perdida en apariencia). Tras
   el deploy comprueba que la config del cliente está:
   ```bash
   curl -s https://<dominio>/api/site/config | head -c 120   # company_name != null
   scripts/smoke-test.sh https://<dominio>                    # /panel → 200 si ya está configurado
   ```
   Ojo con WAL: `better-sqlite3` usa `journal_mode=WAL`, así que la DB son TRES
   ficheros (`app.db`, `app.db-wal`, `app.db-shm`). Si mueves/copias la DB, muévelos
   los tres juntos, o los datos recientes (que viven en el `-wal`) se pierden.

### Sin SSH: los mismos pasos desde el panel de Plesk

Shoroban se opera **sin acceso SSH**: todo lo de arriba se hace desde el panel.
Validado en el rollout de v1.8.11 (2026-09-25), que incluía un cambio de
binario nativo (`sharp`/libvips) y salió en verde a la primera.

| Paso del runbook | En el panel de Plesk (dominio → …) |
| ---------------- | ---------------------------------- |
| 3. `git pull --ff-only` | *Git* → **Pull Updates** (o *Deploy* si el modo es manual) |
| 4. Versión de Node | *Node.js* → clic en el número de versión → 22.12 o superior. *Application Mode* en **production** (fija `NODE_ENV`, y así el `npm install` omite `devDependencies`) |
| 5. `npm ci --omit=dev` | *Node.js* → **NPM Install**. Ejecuta `npm install`, no `npm ci`: con `package-lock.json` en el repo instala las mismas versiones, pero **no vacía `node_modules`**. Ver el aviso de abajo |
| 7. `touch tmp/restart.txt` | *Node.js* → **Restart App** |
| 8–9. Smoke test y comprobación de DB | Desde tu máquina, como dice el runbook: son chequeos HTTP externos |

**Aviso sobre NPM Install vs `npm ci`.** Si tras *Restart App* el sitio da 500
y la release cambió un módulo nativo (`better-sqlite3`, `sharp`), lo más
probable es un binario viejo que `npm install` no reemplazó. Para ver el error
real: *Node.js* → **Run script** → nombre `start`. Passenger oculta los errores
de arranque, pero ese comando arranca la app en primer plano y los imprime
(un `EADDRINUSE :::3000` ahí **no** es un error: significa que Passenger ya la
tiene corriendo). Si es un ABI mismatch o un fallo de `sharp`, hay que hacer un
`npm ci` de verdad: *Run script* solo ejecuta scripts de `package.json`, así que
habría que añadir uno (p. ej. `"deps:clean": "npm ci --omit=dev"`) en una
release y lanzarlo desde ahí. No existe hoy porque no ha hecho falta.

**Ver errores de arranque en Passenger**: en modo producción Passenger oculta
los errores de arranque (muestra una página genérica). Para verlos: ejecuta
`npm start` desde *Node.js* → **Run script** (nombre `start`) en Plesk, o pon temporalmente la app
en modo *development*. Ahí verás el ABI mismatch, un `DB_PATH` mal puesto, etc.
Nota: si `npm start` da `EADDRINUSE: :::3000`, **no es un error de la app** —
significa que Passenger ya la está corriendo en ese puerto; de hecho confirma
que arranca bien. Passenger gestiona el proceso: no lo lances a mano en paralelo,
usa *Reiniciar app*.

---

## Vulnerabilidades npm (`npm audit`)

**Estado a 2026-09-23 (v1.8.10): `npm audit --omit=dev` limpio, 0 avisos.**
Se resolvieron 10 avisos (5 high, 5 moderate) con `npm audit fix` **sin
`--force`**: todas las versiones corregidas caen dentro de los rangos de
`package.json`, así que solo cambió el `package-lock.json`. Entre ellos,
`multer` 2.4.0, `sharp` 0.35.4, `sanitize-html` 2.17.7, `express` 4.22.3 y
`qs` 6.16.0.

**Resuelto también el aviso antiguo de `brace-expansion`** ([GHSA-mh99-v99m-4gvg],
cadena `@11ty/eleventy` → `@11ty/recursive-copy` → `minimatch@3.1.5`). Estuvo
diferido porque la única versión parcheada era la 5.x, ESM puro e incompatible
con el `require()` de `minimatch@3`. Desde entonces se publicó un parche en la
rama 1.x (`brace-expansion@1.1.21`, sigue siendo CommonJS), que es la que usa
ahora el lockfile.

Regla que se mantiene: **nunca** `npm audit fix --force`. En este paquete ha
propuesto degradar `@11ty/eleventy` en lugar de arreglar nada. Si un aviso solo
se cierra con un salto de versión mayor, se evalúa en su propia PR.

[GHSA-mh99-v99m-4gvg]: https://github.com/advisories/GHSA-mh99-v99m-4gvg
