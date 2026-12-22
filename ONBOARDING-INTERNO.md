# Checklist de onboarding — Uso interno BigLobster

Este documento es para el equipo de BigLobster. No compartir con el cliente.

---

## Lo normal: alta automática (Site Launch)

Una web pedida en biglobster.top se instala sola. Nadie del equipo toca nada salvo que
llegue un aviso. Lo que antes eran los pasos 1-4, 6 y 7 de abajo lo hacen ahora el runner
del host y Hermes:

| Paso | Quién lo hace |
| --- | --- |
| 1-3. Instancia, entorno y volumen | El runner del host (`ops/sites-runner.py`) crea instancias en blanco en Coolify (Netcup, proyecto `sites`) y mantiene 3 libres. Receta en `DEPLOY.md`, «Dónde se aloja una web nueva» |
| 4. `/setup` | Hermes, con el cuestionario que el cliente rellena en la página de alta (`/conectar`). La contraseña del panel sale en pantalla y en el email del panel |
| 6. Dominio | El cliente, en `/conectar/dominio`; Hermes comprueba el DNS y el runner añade el dominio (`DEPLOY.md`, «Conectar dominio propio») |
| 7. Turnstile | El runner pone el widget compartido; Hermes añade el dominio del cliente |
| Chat Assistant | El runner crea la bandeja de Chatwoot y Hermes pone el widget en la web por la API del panel (`chat_widget_base_url`, `chat_widget_website_token`) |

Runbook del runner (instalación, tareas, avisos): [`ops/README.md`](https://github.com/br41s/hermes-sandbox/blob/main/ops/README.md), sección «Sites runner (pool restock)», en `hermes-sandbox`.

**El checklist de abajo queda para las excepciones:**

- Pedidos que nos llegan directamente (por email o WhatsApp, con `FORMULARIO-CLIENTE.md`) y que
  montamos nosotros.
- Un cliente en otro hosting (p. ej. el Plesk de Shoroban).
- Un alta automática que avisa de un fallo y hay que terminar a mano.
- Lo que la alta automática no cubre: los pasos 5b-5d (catálogo, portada de la tienda, área de
  profesionales), MONEI y los agentes que siguen siendo a mano.

---

## Antes de la reunión de venta

- [ ] Enviar formulario de recogida de datos al cliente (ver FORMULARIO-CLIENTE.md)
- [ ] Confirmar plan de web, nivel de inteligencia y agentes adicionales elegidos (del formulario, o de su selección en biglobster.top/agentes-en-alquiler.html si vino por ahí)
- [ ] Confirmar en qué plataforma está su web: una web de BigLobster sigue este checklist; **una web en WordPress no lleva instancia**, ver [Clientes con WordPress](#clientes-con-wordpress-sin-instancia); cualquier otra plataforma, todavía no (su camino es la oferta de web gratis o Site Launch)
- [ ] Confirmar los 3-5 temas que venden y por los que quieren que se les encuentre (del formulario). Es la lista cerrada de los agentes que escriben: se pasa al alta de Hermes con `--topics`
- [ ] Pedir acceso a Google Search Console: el cliente añade nuestra cuenta de servicio como usuario **Restringido** (Ajustes → Usuarios y permisos). La alta por la web muestra los pasos y la dirección al terminar. La primera revisión del lunes guarda los datos de partida
- [ ] Confirmar si tienen dominio propio o necesitan uno
- [ ] Confirmar email donde quieren recibir los mensajes de contacto
- [ ] Confirmar que tienen logo en PNG, JPG o WebP de máx. 2 MB (mejor PNG con fondo transparente; el panel no acepta SVG)

---

## Setup técnico a mano (solo excepciones, 20 minutos)

### 1. Crear la instancia

> **Host por defecto: Coolify en Netcup, proyecto `sites`**, con la receta del runner
> (`DEPLOY.md`, «Dónde se aloja una web nueva»). Para una web que montamos nosotros, toma una
> instancia libre del pool en vez de crear otra. Otro hosting se acuerda con el cliente.

### 2. Configurar variables de entorno

En el entorno de la app (variables de entorno):

- [ ] `PANEL_PASSWORD` → contraseña acordada con el cliente
- [ ] `JWT_SECRET` → string aleatorio de 32+ caracteres (usa: `openssl rand -hex 32`)
- [ ] `PORT` → `8080`
- [ ] **NO** configures `OPENROUTER_API_KEY` aquí — el código la prioriza sobre la que el cliente introduce en `/setup`, así que si se pone aquí la del cliente queda ignorada en silencio. La API Key es BYOK: la introduce el cliente (o tú, temporalmente, ver paso 4).
- [ ] Pago con tarjeta con MONEI (solo si está contratado): el cliente abre cuenta en MONEI y activa los métodos de pago que quiera; `MONEI_API_KEY` = clave de **Ajustes → Acceso API** del panel de MONEI (`pk_test_…` para probar, `pk_live_…` en producción) y `site_url`/`SITE_URL` con `https`. Reinicia la app (reconstruye las páginas legales). Prueba en modo test con la tarjeta `4444 4444 4444 4422` (12/34, CVC 123) y «Complete» en el simulador 3D Secure: el pedido debe quedar *Confirmada*. No hace falta dar de alta ninguna URL en MONEI: la dirección del aviso viaja con cada pago.
- [ ] Complemento WhatsApp (solo si está contratado): `KNOWLEDGE_API_TOKEN`, `CHATWOOT_BASE_URL`, `CHATWOOT_ACCOUNT_ID` y `CHATWOOT_API_TOKEN` según [`ONBOARDING-WHATSAPP.md`](ONBOARDING-WHATSAPP.md). Sin ellas `/api/knowledge` responde 404 y la pestaña WhatsApp de Mensajes avisa de que no está configurada. Además hay que marcar la casilla **Tengo contratado el asistente de IA** en panel → Integraciones (`whatsapp_bot_enabled` = `1`, activa los avisos de `/uso-de-ia` y `/privacidad`). El chat de la web son dos datos del mismo bloque (`chat_widget_base_url`, `chat_widget_website_token`), que también se pueden guardar por `POST /api/site/texts` o fijar con `CHAT_WIDGET_BASE_URL` / `CHAT_WIDGET_WEBSITE_TOKEN`

### 3. Configurar volumen persistente

- [ ] Volumen persistente `bl-data` montado en `/app/data`

### 4. Primer acceso y configuración

- [ ] Abrir `https://[url-instancia]/setup`
- [ ] Paso 1: nombre de empresa y sector
- [ ] Paso 2: introducir OPENROUTER_API_KEY — si el cliente ya te la compartió, úsala directamente. Si no, usa temporalmente una key de BigLobster desde el panel (**Mi sitio web → Modelo IA**) solo para poder redactar el contenido inicial, y sustitúyela por la del cliente antes de la entrega (ver checklist de entrega)
- [ ] Paso 3: confirmar contraseña del panel
- [ ] Acceder a `https://[url-instancia]/panel`

### 5. Personalización inicial

- [ ] Mi sitio web → Logo → subir logo del cliente
- [ ] Mi sitio web → Páginas → rellenar textos de las 5 páginas (o usar el agente)
- [ ] Mi sitio web → Notificaciones → configurar email del cliente
  - Las instancias del pool (Site Launch) ya envían por el relay de BigLobster (`RELAY_SMTP_*`, Brevo): al dueño le llegan los avisos de contacto y pedidos con solo tener el email de avisos. La copia al visitante y la confirmación del pedido al cliente solo salen con el SMTP propio del cliente (el relay no escribe a direcciones que teclea un desconocido): configúralo aquí si los quiere; en cuanto lo guarda completo, deja de usarse el relay.
  - Si la instancia corre en el servidor Netcup (Coolify), el puerto **no** puede ser 587 ni 465: ese servidor los bloquea de salida (2026-12-06). Usa `2525` con Brevo (`smtp-relay.brevo.com`) o `2587` con Resend (`smtp.resend.com`). Gmail no tiene puerto alternativo: no sirve desde ese servidor.
- [ ] Mi sitio web → Datos legales → rellenar razón social, NIF/CIF, domicilio, email legal, Registro Mercantil, entregas y envíos, y arbitraje de consumo (del formulario, sección 1a). Estos datos los tecleas tú o el cliente — el agente de chat no puede escribirlos, a propósito
- [ ] Blog → crear 2-3 artículos iniciales con el agente
- [ ] Verificar que la web pública muestra el contenido correctamente, incluidas `/aviso-legal`, `/privacidad`, `/cookies` y, si hay catálogo, `/condiciones` (con datos legales, o con el texto genérico si el cliente aún no los tiene)

**Si el cliente contrató agentes adicionales** (Content Gap Hunter, SEO/GEO On-Site, Infographic Engineer, Off-Site GEO Scout, Product Sheet Writer): si los compró en biglobster.top, los conecta él mismo con el enlace del correo de bienvenida (ver [Altas por la web](#altas-por-la-web-web-de-biglobster)). Si no, o si el aviso dice que hay que activarlos a mano, el alta es manual vía un perfil de Hermes dedicado (ver `AGENT_RENTAL_SETUP.md` en el repo `hermes-sandbox`); contacta con quien gestione Hermes para darlo de alta caso por caso. Los agentes que generan imágenes (Content Gap Hunter y el Agente de Contenido Inicial) las generan con la misma clave de OpenRouter del cliente (BYOK): no hace falta ninguna otra clave. FAL ya no se usa en los alquileres; el modelo de imagen lo fija Hermes. Sin clave propia de OpenRouter en su perfil, publican solo texto, sin imágenes.

### 5b. Catálogo del distribuidor (solo si el cliente vende de un feed)

- [ ] Panel → Productos → Sincronización → rellenar host, puerto, usuario, contraseña y **códigos de proveedor** (se los da el distribuidor; en Liderpapel son los bloques del feed que forman el catálogo del cliente, separados por comas, p. ej. `CSP, GC2, GC3, GC4, GC5` — el feed trae varios y solo se publican los configurados; preguntar al cliente cuáles puede pedir)
- [ ] Pulsar **Sincronizar ahora** y esperar: la primera pasada descarga el feed entero (~175 MB en Liderpapel) y puede tardar varios minutos. No pulsar dos veces
- [ ] Verificar que Productos → Catálogo lista artículos y que una ficha se ve bien en la web pública
- [ ] Productos → **Precios** → por defecto la web vende al precio de catálogo del proveedor (ajuste 0 %). Si el cliente quiere vender por encima o por debajo, poner el ajuste general y, si lo pide, uno distinto en categorías concretas. Comprobar el precio de una ficha en la web pública contra el catálogo impreso después del guardado

**Comprueba antes que el hosting del cliente permite salida por el puerto 22.** El servidor del cliente es quien se conecta al sFTP del distribuidor, no nosotros: si su hosting bloquea la salida SSH, la sincronización falla con `Timed out while waiting for handshake` y **la web no da ningún otro síntoma** — sigue sirviendo el catálogo de la última pasada buena. Le pasó a Shoroban y costó horas localizarlo. Para descartarlo desde el propio panel, apunta el campo *Host* a `github.com` temporalmente y sincroniza: si da el mismo timeout, el bloqueo es del hosting y no del distribuidor. Devuelve el host a su valor real después.

- [ ] Si el cliente cobra por **transferencia** (apartado 1e del formulario): Pedidos → *Pago por transferencia* → titular, IBAN y BIC → **Guardar datos bancarios**. El panel rechaza un IBAN con dígitos de control incorrectos. Comprobar con una reserva de prueba que salen los datos (y el email al cliente, si hay SMTP); borrarla después
- [ ] Si el cliente contrató el **Product Sheet Writer**, avísalo a quien gestione Hermes (ver más abajo): ese agente solo sirve si hay catálogo conectado

### 5c. Portada de la tienda (solo si hay catálogo)

Los bloques vienen activados de fábrica y se calculan solos, así que **no hay nada que hacer para que funcionen**. Este paso es solo para dejarlos con la cara del cliente antes de la entrega.

- [ ] Panel → Productos → **Portada** → ajustar los títulos al tono del cliente y el orden con ↑/↓ (por defecto: lo más vendido, destacados, novedades, categorías, marcas)
- [ ] Decidir si activan **Marcas** — viene desactivado: solo luce si el feed trae marcas de verdad, y añade una página por marca
- [ ] Si el cliente quiere empujar productos concretos: Productos → Catálogo → buscar, marcar ★, **Guardar destacados**, y poner Destacados en modo manual desde la pestaña Portada
- [ ] Verificar en la web pública que `/productos/` muestra los bloques por encima de la rejilla

Dos cosas que **hay que avisarle al cliente en la entrega**, o las reportará como fallos:

- **«Lo más vendido» no aparecerá al principio.** Solo cuenta reservas que él haya confirmado desde la sección Pedidos; los carritos sin confirmar no cuentan, a propósito (`POST /api/reservations` es público y anónimo). Aparece solo en cuanto confirme pedidos.
- **«Novedades» no significa nada hasta la segunda sincronización**, porque la carga inicial da de alta todo el catálogo a la vez.

### 5d. Área de profesionales (solo si hay catálogo y el cliente vende a empresas)

Viene **desactivada**. Solo se activa si el cliente lo ha pedido en el formulario (apartado 1d).

- [ ] Panel → **Profesionales** → marcar *Activar el área de profesionales* y **Guardar**
- [ ] Poner el **descuento general** y los **descuentos por categoría** que haya pedido el cliente (vacío = usa el general; 0 = sin descuento en esa categoría)
- [ ] Si nos ha pasado empresas para dar de alta: crear cada cuenta (empresa, CIF, email). La web envía a cada empresa un enlace para elegir su contraseña, así que **el email (SMTP) tiene que estar configurado antes**; si no, el panel muestra el enlace para enviarlo a mano
- [ ] Comprobar que la **URL del sitio** (`site_url` o `SITE_URL`) está puesta: sin ella, *¿Has olvidado tu contraseña?* en `/profesionales` no envía nada (por seguridad no se construye el enlace a partir de la petición). El botón del panel funciona igual
- [ ] Verificar en la web pública que el pie muestra *Área de profesionales* y que, entrando con una cuenta de prueba (con un email nuestro, para recibir el enlace), el catálogo enseña los precios **sin IVA**. Borrar la cuenta de prueba después

Avisa al cliente en la entrega de que **las empresas ven los precios sin IVA** y de que sus reservas llegan sin IVA, con el IVA y el total con IVA desglosados en Pedidos y en el email de aviso.

### 6. Dominio (si procede)

> **En una instancia del pool lo hace el cliente** con el enlace `/conectar/dominio` (ver
> `DEPLOY.md`). A mano solo fuera del pool.
- [ ] Pasar al cliente el registro DNS a configurar
- [ ] Verificar que el dominio resuelve correctamente (esperar hasta 1h)
- [ ] Verificar que HTTPS está activo

### 7. Protección anti-spam (Turnstile) — obligatorio

En una instancia del pool ya viene puesto (widget compartido). A mano solo fuera del pool.
Ya no es algo que se activa solo si el cliente empieza a recibir spam: se configura en toda
alta nueva, antes de la entrega. Pasos completos en la sección *Protección anti-spam del
panel y el contacto (Cloudflare Turnstile)* de [`DEPLOY.md`](DEPLOY.md).

- [ ] Widget creado en Cloudflare Turnstile para el dominio del cliente
- [ ] Site key y secret key guardadas en el panel (o en variables de entorno)
- [ ] `RENTAL_AUTOMATION_KEY` configurada y compartida con quien gestione Hermes
  - Ponla **después** de completar `/setup` (paso 4): con `RENTAL_AUTOMATION_KEY` en el entorno, `/api/setup/complete` solo acepta peticiones que traigan esa clave (las instancias en blanco del pool de Site Launch las configura Hermes así), y el asistente del navegador responde 403
- [ ] Entrada del despliegue en `fleet/manifest.json` actualizada con `automation_key_env`
- [ ] Verificado: el widget aparece en `/panel` y en `/contacto`

---

## Entrega al cliente (30 minutos)

- [ ] Confirmar que la API Key de OpenRouter configurada en **Modelo IA** es la del cliente, no una temporal de BigLobster
- [ ] Si el cliente usa imágenes con IA: confirmar que la clave de OpenRouter de su perfil de Hermes es la suya (BYOK): las imágenes se cobran ahí
- [ ] Compartir URL del panel + contraseña
- [ ] Mostrar cómo publicar un artículo
- [ ] Mostrar cómo usar el agente de chat
- [ ] Mostrar dónde ver los mensajes de contacto
- [ ] Si hay catálogo: mostrar Productos → Portada y explicar los dos avisos del paso 5c (lo más vendido necesita pedidos confirmados; novedades necesita una segunda sincronización)
- [ ] Si se activó el área de profesionales: mostrar la sección Profesionales (descuentos y alta de empresas) y recordar que las empresas ven y reservan **sin IVA**
- [ ] Confirmar que el widget de Turnstile del paso 7 aparece en `/panel` y en `/contacto`
- [ ] Entregar `INSTRUCCIONES-CLIENTE.md` exportado a PDF: `npm run pdf -- INSTRUCCIONES-CLIENTE.md` (necesita Chrome/Chromium instalado; ver la cabecera del script para las variables si no lo encuentra solo)
- [ ] Acordar canal de soporte (WhatsApp, email, etc.)

---

## Post-entrega (primera semana)

- [ ] Verificar a las 24h que el cliente accedió al panel
- [ ] Verificar que los mensajes de contacto llegan al email configurado
- [ ] Resolver dudas iniciales del cliente
- [ ] Anotar feedback para mejoras del producto

---

## Altas por la web (web de BigLobster)

Lo mismo que en WordPress, ahora también para webs de BigLobster: el cliente paga en
biglobster.top y el correo de bienvenida lleva el enlace `https://hermes.biglobster.top/conectar?o=…`
(válido 14 días). Nos llega un aviso solo si algo necesita nuestra mano.

El correo presenta la instalación como algo que hace el cliente (se vende así, bajo el MoR de
Stripe): ya no ofrece «ignora este enlace y lo hacemos nosotros», y termina con «Si algo falla
durante la instalación, escríbenos a hola@biglobster.top». Esas consultas llegan a `hola@`.

**Cliente que ya tiene web de BigLobster y compra agentes**

- [ ] El cliente escribe la dirección de su web, la página la reconoce como web de BigLobster y
  le pide la **contraseña de su panel**, que comprueba contra su propia web antes de crear nada.
  Después conecta OpenRouter y elige publicar directamente o dejar borradores
- [ ] **Si esa web ya tiene agentes con nosotros**, la página no crea un segundo perfil: le dice
  que añadimos el nuevo en menos de 24 h laborables y nos avisa con el perfil existente. Se añade
  el agente a ese perfil a mano
- [ ] Si su panel no deja comprobar la contraseña desde fuera (p. ej. con Turnstile) o la
  comprobación falla, también pasa a manual con aviso

**Oferta de web gratis (pack de agentes anuales)**

Solo con `BL_CONNECT_SITE_LAUNCH=on` en biglobster; sin esa variable, el pack sigue como antes
(cuestionario por correo y alta a mano).

- [ ] El cliente rellena en la página el cuestionario de Site Launch (datos del negocio y
  legales, logo opcional), conecta OpenRouter y elige el modo de publicación. Hermes toma una
  instancia en blanco del pool, crea la web y activa los agentes. La contraseña del panel sale
  en pantalla y por correo a su email de avisos
- [ ] Chat Assistant se instala solo: el runner crea la bandeja de Chatwoot (`create_chat_inbox`)
  y Hermes pone el widget en la web por la API del panel. Product Guide Writer y Product Sheet
  Writer siguen siendo a mano (el aviso «Alta pagada» los nombra)
- [ ] **Pool vacío o fallo al crearla**: al cliente se le dice que la terminamos en menos de
  24 h laborables y nos llega el aviso. Se arregla la causa (reponer
  `~/.hermes/bl_site_instances.json`, o lo que diga el aviso) y se termina con
  `scripts/bl_site_launch_retry.py <order_id>` en el contenedor de Hermes, sin pedirle nada
- [ ] **El pool se repone solo** (el runner, hasta 3 libres y 10 en total). Solo llega un
  aviso si el runner lleva 30 min sin dar señales, la reposición falla dos veces, el pool
  lleva más de una hora vacío o se llega al tope. Qué hacer en cada caso: runbook del runner
  ([`ops/README.md`](https://github.com/br41s/hermes-sandbox/blob/main/ops/README.md), sección «Sites runner (pool restock)», en `hermes-sandbox`)
- [ ] **Dominio propio**: lo conecta el cliente con `/conectar/dominio`. Nos llega un aviso
  solo si se atasca (DNS bien y sin certificado a las 2 h, un error de API dos veces, o el
  día 14 sin nada hecho)

---

## Clientes con WordPress (sin instancia)

Un cliente con su propia web en WordPress **no recibe instancia de `bl-site-package`**: los
agentes trabajan sobre su WordPress desde Hermes. Mismo precio que en una web de BigLobster.
Nada de lo de arriba (setup técnico, entrega, Turnstile) aplica.

**Qué funciona en WordPress**

| Agente | Cómo se activa | Notas |
| --- | --- | --- |
| Content Gap Hunter | El cliente, con el enlace | Publica directamente o deja borradores, según elija. El primer artículo empieza 5 minutos después de conectar |
| SEO y GEO On-Site | El cliente, con el enlace | Redirige solo las páginas rotas con una equivalente exacta (necesita el plugin Redirection y un usuario Administrador); el resto lo propone desactivado |
| Website Maintenance | El cliente, con el enlace | Solo revisa: no cambia nada de su web y **no incluye alojamiento**. Informe diario de lo crítico y resumen mensual, por correo desde `mantenimiento@biglobster.top` |
| Content Updater | El cliente, con el enlace | Solo reescribe artículos de los agentes, nunca los del cliente |
| Infographic Engineer | El cliente, con el enlace | |
| Product Guide Writer | El cliente, con el enlace | Solo tiendas WooCommerce |
| Chat Assistant | El cliente, con el enlace | Aprende del contenido de su propia web. La página crea su bandeja de chat y le da el fragmento a pegar (con WPCode); Hermes comprueba que está en su portada y le recuerda los días 3 y 10 si no. Alta a mano, solo si falla: `ops/chat-assistant-wordpress.md` (repo `hermes-sandbox`) |
| Off-Site GEO Scout | El cliente, con el enlace | No toca su web ni publica por él. Un correo semanal desde `mantenimiento@biglobster.top`, en su idioma: una pregunta de sus compradores, dónde responderla (el hilo o la página exacta) y el texto a pegar |
| Product Sheet Writer | No disponible | Su camino es la oferta de web gratis (web nueva de BigLobster con su contenido migrado) |

**Cómo llega el alta**

- [ ] Tras el pago, el correo de bienvenida lleva el enlace `https://hermes.biglobster.top/conectar?o=…`,
  válido 14 días. El cliente escribe la dirección de su web, autoriza a BigLobster en su
  WordPress (contraseña de aplicación), conecta su cuenta de OpenRouter, y elige si publican
  directamente o dejan borradores y cuántas veces por semana. No hay nada que teclear por
  nuestra parte
- [ ] El aviso «Alta pagada» que nos llega dice si se envió el enlace y qué agentes hay que
  **activar a mano**. Esos los damos de alta nosotros en menos de 24 h laborables; el correo
  del cliente ya se lo anuncia
- [ ] Antes de dar de alta nada a mano, comprobar si ha llegado el aviso «✅ Connect» de Hermes:
  si llegó, el cliente ya lo hizo y un alta manual crearía un perfil duplicado
- [ ] **Sin enlace** (el aviso no lo menciona, caducó o el cliente no puede usarlo): alta manual en Hermes con `--platform wordpress --wp-user … --wp-app-password …`
  (`AGENT_RENTAL_SETUP.md` en `hermes-sandbox`), o un enlace nuevo con `scripts/bl_connect_link.py`
- [ ] Website Maintenance y el Off-Site GEO Scout escriben al email del pedido. Si el cliente
  quiere otro, se cambia en su perfil de Hermes (`MAINT_REPORT_EMAIL`, uno para los dos)

**Primera semana**

- [ ] Comprobar que el primer artículo salió (unos 15 minutos después de conectar) o quedó en
  borradores, según lo que eligió
- [ ] Si tiene Website Maintenance: confirmar que le llegó el primer informe diario (también
  puede caer en spam la primera vez: que marque `mantenimiento@biglobster.top` como seguro)
- [ ] Si tiene Chat Assistant: verificar que el widget aparece en su web y que contesta con
  datos de su propio contenido
- [ ] Si tiene Off-Site GEO Scout: confirmar que le llegó el primer correo (sale una vez por
  semana, de madrugada, un día fijo). Una semana sin nada que merezca la pena el correo lo dice
  así, a propósito. Si pide que nunca le propongamos un sitio, se añade a mano en
  `geo_scout/exclusiones.md` de su perfil de Hermes

---

## Actualizar el paquete en clientes ya activos

Cuando hay un cambio en `bl-site-package` que hay que llevar a clientes que ya
están en producción, **no se despliega directamente**. Se sigue el proceso
staging-first descrito en [`RELEASE.md`](RELEASE.md): merge a `main` → auto-deploy
en la instancia de referencia (staging) → `scripts/smoke-test.sh` en verde → recién entonces, rollout
a cada servidor de cliente (Plesk) con su propio smoke test.

**Clientes en Plesk/Passenger**: el rollout tiene su propio runbook con los
puntos críticos (document root = `<app>/public`, `DB_PATH` **fuera** del document
root, versión de Node y reconstrucción del binario nativo `better-sqlite3`, y las
variables de entorno). Ver la sección *Runbook de despliegue en cliente
Plesk/Passenger* en [`RELEASE.md`](RELEASE.md). El estándar de `DB_PATH` en
cualquier hosting donde el servidor web sirve el document root directamente es
una ruta **fuera** de ese document root; con el `Dockerfile` el `/app/data` por defecto es
seguro porque Express nunca sirve la raíz de la app.

---

## Datos del cliente (rellenar por cada instancia)

| Campo                | Valor                         |
| -------------------- | ----------------------------- |
| Empresa              |                               |
| Sector               |                               |
| Plataforma           | Web BigLobster / WordPress    |
| URL de la instancia  |                               |
| Dominio propio       |                               |
| Web actual (opcional, para Agente de Contenido Inicial) |                               |
| Email notificaciones |                               |
| Fecha de alta        |                               |
| Estado               | En setup / Entregado / Activo |
