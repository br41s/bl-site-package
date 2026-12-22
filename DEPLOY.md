# Dónde se aloja una web nueva

**Host por defecto: Coolify en el servidor Netcup, proyecto `sites`** (decisión D1 del plan
de Site Launch, 2026-12-15). Las instancias no se crean a mano: las crea el runner del host
(`ops/sites-runner.py`, root, cron cada 5 min), que mantiene el pool de Site Launch en
3 instancias libres y como mucho 10 en este servidor. Runbook, instalación y receta exacta:
[`ops/README.md`](https://github.com/br41s/hermes-sandbox/blob/main/ops/README.md), sección «Sites runner (pool restock)», en `hermes-sandbox`.

Cada instancia del pool:
- App de `br41s/bl-site-package` por la GitHub App, rama `main`, **auto-deploy apagado**
  (se actualiza con cada release, ver `RELEASE.md`), límite de 384 MB, volumen `/app/data`.
- Entorno: `TRUST_PROXY_HOPS=1`, `RENTAL_AUTOMATION_KEY` y las claves del widget compartido
  de Turnstile (`TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY`). Sin `STAGING`.
- Dirección `https://s-<6 caracteres>.sites.biglobster.top` (comodín DNS-only en
  Cloudflare). No lleva el nombre del cliente, y sigue funcionando como dirección de
  reserva cuando el cliente conecta su dominio.
- Espera en blanco (`GET /api/setup/status` = `{"configured": false}`) hasta que Hermes la
  configura con las respuestas del cliente en la página de alta. `RENTAL_AUTOMATION_KEY`
  hace que nadie más pueda completar `/setup` mientras tanto.

Otro hosting (p. ej. el Plesk de Shoroban) es una **excepción** que se acuerda con el
cliente: entonces se sigue `ONBOARDING-INTERNO.md`, «Setup técnico a mano».

---

# Conectar dominio propio

## Requisitos
- Acceso al panel DNS de tu dominio (GoDaddy, Namecheap, Cloudflare, etc.)
- El sitio ya desplegado y funcionando

## Pasos

### 1. Añadir el dominio y configurar el DNS

**En una instancia del pool es automático.** El cliente abre el enlace
`/conectar/dominio?o=…` (en la página de alta y en el email del panel), escribe su dominio y
la página le da los registros: `A @ → 62.83.91.62` y `CNAME www → <su dominio>`, o un solo
`CNAME` a la dirección `s-…` si es un subdominio. Con Cloudflare, en gris (DNS only), o no se
puede emitir el certificado. Solo si el dominio ya apuntaba a nuestro servidor al escribirlo,
pide además un `TXT _biglobster.<dominio>` = `bl-verify=<token del pedido>`.

Hermes comprueba el DNS cada 10 minutos (DoH, y CAA); cuando está bien, el runner añade el
dominio (y `www`, con redirección al dominio sin `www`) a la app de Coolify, Traefik emite el
certificado y Hermes fija `site_url` por el panel, añade el dominio al widget de Turnstile y
avisa al cliente por email. Recordatorios al cliente los días 3 y 10; nos llega un aviso solo
si se atasca. Detalle en `AGENT_RENTAL_SETUP.md` («The customer's own domain») de
`hermes-sandbox`.

**Fuera del pool** (otro hosting), el dominio se añade a mano en ese hosting y el cliente
crea el registro que pida.

### 2. Verificar
Una vez propagado el DNS (puede tardar hasta 24h, normalmente menos de 1h):
- `https://tudominio.com/setup` → debe cargar el wizard
- `https://tudominio.com/panel` → debe cargar el panel
- El certificado HTTPS debe aparecer válido en el navegador
- Si la web tiene más de un idioma: `https://tudominio.com/de/`, `/en/` o `/fr/` debe cargar la
  portada traducida (solo existe cuando esa portada tiene título)

## Variables de entorno recomendadas con dominio propio
No es necesario cambiar ninguna variable de entorno para el dominio. El servidor usa rutas relativas en todo momento.
Los idiomas y el estilo tampoco usan variables de entorno: se eligen en `/setup` y se
guardan en la base de datos. Las URL absolutas de canonical, `hreflang` y sitemap salen
de `site_url` (o la variable `SITE_URL`), así que conviene fijarla en el panel
(Integraciones → URL del sitio) en cuanto el dominio responda.

---

# Sitio privado: usuario y contraseña (`SITE_ACCESS_USER` / `SITE_ACCESS_PASSWORD`)

Para enseñar una web antes de cambiar el DNS, o para una instancia de pruebas que no
debe ver nadie de fuera. **Apagado por defecto:** sin las dos variables, el sitio se
sirve exactamente igual que antes (mismo HTML, mismas cabeceras).

Con las dos puestas, el navegador pide usuario y contraseña (HTTP Basic Auth) para todo
el sitio público: páginas, imágenes subidas, CSS, el wizard `/setup`.

Quedan fuera, porque ya tienen su propio acceso:
- `/api/*`: los agentes, `scripts/fleet-check.mjs`, los formularios y el carrito de la
  propia web, y el aviso de pago de MONEI. **Excepción:** `POST /api/setup/complete` sí
  pide la contraseña, porque mientras el sitio no está configurado quien lo llame primero
  fija la contraseña del panel.
- `/panel` y sus ficheros (`/panel.js`, `/style-panel.css`, `/fonts/`), que tienen su login.
  Las imágenes subidas que enseña el panel sí están protegidas, así que el navegador
  pedirá la contraseña una vez.

Detalles:
- Hacen falta las **dos** variables. Con solo una, la app no arranca (error en el log),
  para que un despliegue a medias no quede abierto sin que nadie se entere.
- Tras 10 intentos fallidos en 15 minutos desde una misma IP, esa IP recibe 429 durante el
  resto de la ventana, también con la contraseña buena.
- Las páginas protegidas salen con `Cache-Control: private, no-store`, para que
  Cloudflare u otra caché compartida no las sirva a quien no tiene la contraseña.
- **Esconde la web, no la convierte en secreta.** Lo que la propia web lee por la API
  pública (textos de las páginas en `/api/site/config`, artículos publicados en
  `/api/blog/posts`, productos) sigue respondiendo sin contraseña en JSON, para quien
  conozca esas rutas. No lo enlaza nada y no se indexa, pero no pongas detrás de esta
  protección nada que no pueda acabar publicado.
- **No sustituye a `STAGING=true`**, que es la que pone `noindex` y cierra `robots.txt` y
  el sitemap. En una instancia de pruebas van las dos.

## Pasos

1. En las variables de entorno de la app: `SITE_ACCESS_USER` y `SITE_ACCESS_PASSWORD`
   (una contraseña larga y aleatoria, p. ej. `openssl rand -base64 24`). Si además es una
   instancia de pruebas, `STAGING=true`.
2. Reinicia o redespliega la app.
3. Comprueba desde fuera:
   - `https://<dominio>/` sin credenciales → pide usuario y contraseña (401).
   - `https://<dominio>/robots.txt` con credenciales → `Disallow: /` si hay `STAGING=true`.
   - `SITE_ACCESS_USER=... SITE_ACCESS_PASSWORD=... scripts/smoke-test.sh https://<dominio>` → verde.
4. Pasa las credenciales a quien gestione Hermes (`BL_SITE_ACCESS_USER` /
   `BL_SITE_ACCESS_PASSWORD` en el perfil del cliente), o la comprobación diaria del
   sitio público del agente de mantenimiento verá 401 en todas las páginas.
5. **En el go-live**, quita las dos variables (y `STAGING`) y reinicia.

---

# Protección anti-spam del panel y el contacto (Cloudflare Turnstile)

**En las instancias del pool es automático:** el runner pone las claves de un widget
compartido (cubre `sites.biglobster.top` y `cliente.biglobster.top`) y Hermes añade el dominio
propio del cliente a un widget con hueco cuando lo conecta. Los pasos de abajo son para una
instancia fuera del pool.

**Obligatorio en toda alta nueva.** Hasta ahora Turnstile se activaba caso por caso, cuando
un cliente ya sufría spam o intentos de acceso al panel (así llegó a activarse en Shoroban).
A partir de ahora se configura en el setup técnico de cualquier cliente nuevo, antes de la
entrega, en vez de esperar a que aparezca el problema. Los clientes ya desplegados sin
Turnstile no se tocan retroactivamente por este cambio.

Protege dos superficies con el mismo par de claves: el formulario de contacto público
(`site/contacto.njk`) y el login del panel (`web/panel.html`). El código ya soporta esto
desde siempre — `src/turnstile.js` activa la comprobación en cuanto detecta una site key y
una secret key configuradas (`isTurnstileConfigured()`); sin claves, ambas superficies
funcionan exactamente igual que antes. Lo único que cambia es que ahora esa configuración
es un paso obligatorio del alta, no una opción que el cliente descubre más tarde en
`INSTRUCCIONES-CLIENTE.md`.

## Requisitos
- El dominio del cliente ya funcionando (ver arriba) — Turnstile se da de alta contra un
  dominio real, no tiene sentido crearlo antes
- Acceso a una cuenta de Cloudflare (gratuita; la del propio BigLobster sirve para todos
  los clientes, no hace falta una por cliente)

## Pasos

### 1. Crear el widget en Cloudflare
1. Entra en [dash.cloudflare.com → Turnstile](https://dash.cloudflare.com/?to=/:account/turnstile)
2. **Add widget** → añade el dominio del cliente
3. Modo **Managed** (el que ya usa Shoroban)
4. Copia la **Site key** y la **Secret key**

### 2. Configurar las claves en el sitio del cliente
Panel del cliente → **Mi sitio web** → pestaña **Integraciones** → bloque
**Protección anti-spam (Turnstile)** → pega ambas claves → **Guardar configuración de
Turnstile**.

Alternativa sin tocar el panel: variables de entorno `TURNSTILE_SITE_KEY` /
`TURNSTILE_SECRET_KEY` en el entorno de la app (tienen prioridad sobre lo guardado en el panel, igual que
el resto de credenciales — ver tabla de variables de entorno en `README.md`).

### 3. Dar de alta la clave de automatización
En cuanto el login tiene Turnstile activo, cualquier acceso automatizado necesita saltárselo
— en concreto los agentes de hermes que publican en el sitio del cliente
(`bl_site_publish_tool.py` en `hermes-sandbox`) y `scripts/fleet-check.mjs`.

- [ ] Genera un valor aleatorio (`openssl rand -hex 32`) y config­úralo como
  `RENTAL_AUTOMATION_KEY` en las variables de entorno del servidor del cliente
  **después** de completar `/setup`: mientras la instalación está sin configurar, esa
  variable hace que `/api/setup/complete` exija la clave en `X-Automation-Key` y el
  asistente del navegador responde 403. Es lo que protege las instancias en blanco del pool
  de Site Launch, que esperan en una URL pública hasta que Hermes las configura
- [ ] Pásaselo a quien gestione Hermes junto con el resto de credenciales del cliente, para
  que sus agentes lo manden en la cabecera `X-Automation-Key`
- [ ] Añade `automation_key_env` a la entrada de este despliegue en `fleet/manifest.json`
  (ver `fleet/README.md`) apuntando a la variable de entorno donde guardes ese valor —
  sin esto, `fleet-check.mjs` no puede leer la contraseña del panel y reporta el
  despliegue como «estado ilegible» en vez de comprobar su versión

### 4. Verificar
- `https://tudominio.com/panel` → debe aparecer el widget de Turnstile antes de poder
  pulsar el botón de acceso
- Entra con la contraseña del panel y resuelve el captcha → debe entrar con normalidad
- `https://tudominio.com/contacto` → debe aparecer el mismo widget antes de poder enviar el
  formulario