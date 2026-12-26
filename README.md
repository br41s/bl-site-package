# bl-site-package

Paquete web deployable para clientes SMB. Incluye sitio público, panel de gestión, blog, bandeja de mensajes y agente de marketing con IA.

## Deploy en 5 minutos

> **El alojamiento se decide con cada cliente** (Brais, 2026-11-05): no hay host por defecto.

1. Abre `tudominio.com/setup`.
2. Completa el wizard con empresa, sector, OpenRouter API Key y contraseña del panel.
3. Accede a `tudominio.com/panel`.
4. Publica y personaliza el sitio desde el panel.

## Modelo por defecto

El agente usa por defecto `anthropic/claude-haiku-5.5` (Claude Haiku 5.5), un modelo de pago de OpenRouter con un coste por uso muy bajo, que se carga a la cuenta de OpenRouter del cliente. En «Modelo IA» del panel se puede elegir otro, gratuito o de pago; si el modelo está saturado (429) o la clave no tiene crédito (402), el agente prueba modelos gratuitos de reserva, que pueden conversar pero no proponen cambios en la web.

## Páginas incluidas

- Inicio
- Quiénes somos
- Servicios
- Contacto
- Blog
- Catálogo y ficha de producto (solo con catálogo conectado)
- Carrito y reserva de recogida (solo con catálogo conectado), con confirmación por email al cliente y pago por transferencia opcional (IBAN en Pedidos; las cuentas B2B no lo ven)
- Área de profesionales (`/profesionales`): acceso de empresas con precios propios sin IVA (opcional, solo con catálogo conectado)
- Legales: privacidad, condiciones y uso de IA

## Contenido de las páginas (Markdown)

Los cuerpos de página se escriben en **Markdown** y el sitio los renderiza con el
mismo pipeline saneado que el blog (`marked` + `sanitize-html`). Puedes usar
encabezados (`##`/`###`), listas, **negrita**, enlaces y tablas: se convierten en
HTML con estilos propios. El texto plano sigue funcionando igual que antes (los
saltos de línea se respetan), así que los sitios existentes no se ven afectados.

Modelo de campos por página:

| Campo | Rol | Formato |
| ----- | --- | ------- |
| `page_index_desc` | Blurb corto del héroe de la portada (y meta-descripción SEO) | Texto corto |
| `page_index_body` | Cuerpo rico de la portada, se muestra **debajo** del héroe y los botones | Markdown |
| `page_index_highlights` | Hasta tres frases cortas bajo los botones de la portada, una por línea (solo con el estilo Cálida) | Texto corto |
| `page_quienes_desc` / `page_servicios_desc` | Cuerpo completo de la página | Markdown |
| `page_contacto_desc` | Intro sobre el formulario de contacto | Markdown |
| `page_*_subtitle` | Subtítulo (en páginas interiores alimenta la meta-descripción SEO) | Texto corto |

> `page_index_body` es el campo del cuerpo de la portada: mantén `page_index_desc`
> corto (una o dos frases de gancho) y escribe el contenido extenso y estructurado
> de la home en `page_index_body`.

En los títulos de página puedes resaltar una palabra escribiéndola entre asteriscos
(`Sonríe con *tranquilidad*`): el estilo Cálida la pinta con el color destacado y en
todo lo demás (pestaña del navegador, redes sociales, bot de WhatsApp) se muestra sin
los asteriscos.

Con el estilo Cálida, la estructura del Markdown también da forma a la página:

- En **Servicios** y **Quiénes somos**, cada encabezado `###` y lo que le sigue (hasta
  el siguiente `###` o `##`) se muestra como una tarjeta, en una rejilla de tres
  columnas (dos en tablet, una en móvil). Lo escrito antes del primer `###` queda como
  texto corrido encima; un `##` cierra la serie de tarjetas. La portada enseña las tres
  primeras tarjetas de Servicios con un enlace «Ver todos los servicios». En Quiénes
  somos, la primera imagen de cada bloque es la foto de la tarjeta (sin foto, la
  inicial del nombre; en Servicios, el número de la tarjeta).
- Un bloque de **preguntas frecuentes** — un encabezado `## Preguntas frecuentes` (o
  «FAQ», «Preguntas y respuestas») seguido de cada pregunta como `###` con su respuesta
  debajo, al menos dos — se muestra como preguntas desplegables y la página lleva los
  datos estructurados FAQPage, igual que los artículos del blog. Vale en cualquiera de
  las cuatro páginas.

Con el estilo Clásico el cuerpo se muestra tal cual, como hasta ahora.

## Estilos

El aspecto de la web se elige en el asistente de `/setup` o en el panel (Mi sitio →
Diseño → **Estilo**) y se guarda en `site_style`. Los cinco comparten el mismo
contenido; cambia la estructura (cabecera, portada, pie) y la tipografía:

- **Cálida** (`calida`): Fraunces + Nunito, fondo crema, superficies teñidas con el
  color destacado, esquinas de 24 px, portada con imagen en forma orgánica. Es el estilo
  que propone el asistente de `/setup` en una instalación nueva.
- **Editorial** (`editorial`): como una revista; cabecera centrada, titulares grandes y
  secciones numeradas.
- **Studio** (`studio`): bloques de color, mayúsculas, cinta de frases y tarjetas con
  sombra marcada.
- **Despacho** (`despacho`): barra de contacto arriba, ficha de contacto en la portada,
  franja de datos de confianza y pie oscuro.
- **Clásico** (vacío o `clasico`): el aspecto original. Las instalaciones existentes no
  tienen valor guardado y conservan su aspecto hasta que el administrador cambie.

La especificación completa está en `DESIGN.md` (§2 y §11).

## Idiomas

Opcional: español, alemán, inglés y francés (`site_languages`, `default_language`). Sin ninguna de
las dos claves la web es la de siempre, solo en español y con las mismas URL.

- El idioma principal va en la raíz; los demás en `/de/`, `/en/` y `/fr/`, con las URL de las
  páginas traducidas (`/de/ueber-uns`, `/en/about-us`…). Solo `/setup` elige el idioma
  principal: cambiarlo después movería todas las URL. El setup y el panel lo avisan
  con un «Importante».
- En el panel (Mi sitio → Diseño → **Idiomas**) se activan los idiomas; cada página y
  cada artículo se edita por idioma. Una página o un artículo sin traducir no se
  publica en ese idioma, y un idioma no aparece hasta que su portada tiene título.
- Los agentes escriben en el idioma principal y el sitio traduce: `POST /api/blog/posts/:id/translate`
  (`refresh: true` vuelve a traducir) y `POST /api/site/texts/translate` (`keys`) hacen una
  llamada a OpenRouter por idioma adicional, en paralelo, con la clave y el modelo del agente,
  y devuelven qué idiomas fallaron. Los usan el agente del panel y los agentes de Hermes
  (`bl_site_publish`). Con un solo idioma no llaman a nada.
- `GET /api/blog/posts` devuelve la `url` pública de cada artículo (`/en/blog/<slug>` para
  una traducción al inglés), o `null` si no tiene página (borrador o idioma aún no visible).
  Quien compruebe el sitio desde fuera debe usarla, no montar `/blog/<slug>`.
- Cada página lleva `<html lang>`, su canonical, `hreflang` recíprocos con `x-default` y
  un selector de idioma; el sitemap incluye todas las versiones.
- El catálogo, el carrito, el área de profesionales, las condiciones de venta y el panel
  siguen solo en español. Los textos legales están en los cuatro idiomas; cada uno que
  no está en el idioma principal remite a la versión del idioma
  principal como la que prevalece. Los textos legales son una plantilla básica para quien
  aún no tiene web: no son asesoramiento jurídico, y si el cliente tiene los suyos,
  prevalecen los suyos.

## Funcionalidades del panel

- Gestión de blog: crear, editar, publicar y eliminar artículos.
- Agente de marketing con IA mediante OpenRouter.
- Configuración de páginas, textos y logo.
- Diseño: estilo de la web (Cálida, Editorial, Studio, Despacho o Clásico), idiomas, color destacado, bordes, tema y portada de inicio.
- Bandeja de mensajes enviados desde el formulario de contacto.
- Catálogo: visibilidad por producto, reservas, fichas propias y estado de la sincronización.
- Portada de la tienda: bloques de merchandising sobre el catálogo, automáticos o curados a mano.
- Profesionales (B2B): cuentas de empresa y descuento por categoría, con un descuento general de respaldo.
- Reseteo completo desde Ajustes para volver al onboarding.

## Catálogo (opcional)

Para clientes que venden desde el feed de un distribuidor. El catálogo se sincroniza solo
—precios, stock, altas y bajas— y de ese feed salen también las características, el EAN, la
referencia del fabricante y las fichas técnicas en PDF de cada producto.

**Lo que escribimos nosotros vive aparte.** Cuando una ficha se reescribe, pasa a la tabla
`product_content`, que la sincronización no toca: la descripción es nuestra y sobrevive
incluso a un cambio de distribuidor, mientras el precio y el stock siguen viniendo del
feed. La URL de un producto se fija la primera vez y no cambia aunque cambie el título.

**La portada de la tienda se calcula sola.** Encima de la rejilla de `/productos/` hay cinco
bloques —lo más vendido, destacados, novedades, categorías y marcas— que se derivan del
catálogo en cada build. Como la sincronización nocturna termina disparando un rebuild, se
reordenan solos cada día sin ninguna tarea añadida, y un bloque sin contenido no se
renderiza. Desde el panel el cliente los activa, retitula, reordena y, en tres de ellos,
puede pasar a elegir a mano. Ver `src/content/shop-blocks.js` (registro de bloques y claves
de config) y `site/_data/shopBlocks.js` (las consultas).

## Área de profesionales (B2B, opcional)

Desactivada de fábrica (`b2b_enabled`); se activa en la sección Profesionales del panel. El cliente da
de alta a cada empresa (no hay registro público) y define un descuento por categoría del
catálogo, más un descuento general para las categorías sin uno propio. La empresa recibe por email
un enlace de un solo uso (`/profesionales/contrasena/`, 7 días) para elegir su contraseña;
el cliente nunca la conoce. Si la olvida, pide otro desde `/profesionales` (solo con
`site_url`/`SITE_URL` configurada: el enlace nunca se construye con el Host de la petición). Después entra en `/profesionales` y ve en todo el catálogo su precio **sin IVA**: el precio público menos el
descuento, menos el IVA.

- **Las páginas estáticas no cambian.** Llevan el precio público; `web/cart.js` lo reescribe
  para una empresa con sesión a partir de `GET /api/b2b/me`. El precio que se cobra lo
  recalcula el servidor en `POST /api/reservations`, nunca lo toma del navegador.
- **Reservas sin IVA.** Una reserva de empresa guarda precios y total sin IVA
  (`vat_included = 0`) y el IVA aparte en `vat_cents`; las demás siguen con IVA incluido.
- **El IVA es el tipo único del 21 %** que aplica la sincronización. Si algún día el feed se
  sincroniza con tipos distintos por producto, el cálculo B2B tiene que pasar a ser por
  producto también (ver `B2B_VAT_RATE` en `src/api/b2b.js`).
- **La sesión de empresa nunca sirve para entrar al panel**: va en una cookie httpOnly firmada
  con una clave derivada, no con `jwt_secret`.

## Variables de entorno

| Variable              | Descripción                                                 | Default            |
| --------------------- | ----------------------------------------------------------- | ------------------ |
| `PORT`                | Puerto del servidor                                         | `3000`             |
| `PANEL_PASSWORD`      | Contraseña del panel, opcional si se guarda desde el wizard | vacío              |
| `JWT_SECRET`          | Secret JWT, opcional si se genera desde el wizard           | vacío              |
| `OPENROUTER_API_KEY`  | API key de OpenRouter                                       | vacío              |
| `CONTENT_AGENT_MODEL` | **No se lee.** El modelo se elige en el panel › Modelo IA; el valor por defecto está en `src/ai/agent-config.js` | `anthropic/claude-haiku-5.5` |
| `CLIENT_COMPANY_NAME` | Nombre de la empresa                                        | vacío              |
| `CLIENT_SECTOR`       | Sector de la empresa                                        | vacío              |
| `DB_PATH`             | Ruta a la base de datos SQLite                              | `./data/app.db`    |
| `LIDERPAPEL_SFTP_HOST` / `_USER` / `_PASS` / `_PORT` | Conexión sFTP del distribuidor (o desde el panel) | vacío |
| `LIDERPAPEL_SUPPLIER_CODE` | Código de la cuenta dentro del feed (p. ej. `CSP`)     | vacío              |
| `LIDERPAPEL_SYNC_MODE` | `sftp` o `local` (leer el feed de un directorio)           | `sftp`             |
| `LIDERPAPEL_LOCAL_DIR` | Directorio del feed en modo `local`                        | vacío              |
| `BL_SITE_DISABLE_REBUILD` | `1` desactiva la reconstrucción automática. **Solo para tests** | vacío       |
| `STAGING`             | `true` = instancia de pruebas: cabecera `X-Robots-Tag: noindex, nofollow`, `robots.txt` con `Disallow: /` y sitemap vacío | vacío |
| `SITE_ACCESS_USER` / `SITE_ACCESS_PASSWORD` | Usuario y contraseña (HTTP Basic Auth) para todo el sitio público, para enseñar una web antes del DNS o esconder una instancia de pruebas. `/api/*` y el panel quedan fuera (salvo `POST /api/setup/complete`). Van juntas: con solo una, la app no arranca. Detalle en `DEPLOY.md` | vacío (desactivado) |
| `TRUST_PROXY_HOPS`    | Nº de saltos de proxy inverso hasta esta app (activa `trust proxy` de Express para que el rate limiter use la IP real). Cloudflare no cuenta como salto: si el peer es un edge de Cloudflare, `src/middleware/client-ip.js` usa `CF-Connecting-IP`. En Coolify es `1`. Sin confirmar el nº de saltos, no la actives | vacío (desactivado) |
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile (formulario de contacto y login del panel), o desde el panel. Detrás corre `src/spam.js` (campo trampa + texto aleatorio): el spam recibe `success` pero no se guarda ni se envía | vacío |
| `MONEI_API_KEY` | Pago con tarjeta con MONEI (página de pago alojada por MONEI). Solo por entorno, nunca desde el panel: es también la clave con la que MONEI firma sus avisos. Hace falta además `site_url` (o `SITE_URL`) con `https`. Sin ella, no hay pago con tarjeta y la web funciona como antes. Cambiarla requiere reiniciar (el reinicio reconstruye las páginas legales). |
| `KNOWLEDGE_API_TOKEN` | Complemento WhatsApp: token Bearer con el que el bot central (`hermes-sandbox/scripts/whatsapp-lead-bot`) lee `GET /api/knowledge` (empresa, páginas, FAQ y artículos publicados, una muestra de 60 productos con la copia propia primero, todas las categorías con sus URLs, y los hechos operativos derivados de la configuración). Gana al que Hermes guarda solo en un alta automática (`knowledge_api_token`, por `POST /api/site/texts`). Sin ninguno de los dos la ruta responde 404 | vacío |
| `CHATWOOT_BASE_URL` / `CHATWOOT_ACCOUNT_ID` / `CHATWOOT_API_TOKEN` | Complemento WhatsApp: instancia central de Chatwoot, cuenta de este cliente y token de API de su usuario de integración (no el token del bot). Activan `/api/conversations` y la pestaña WhatsApp de Mensajes; vacíos = la pestaña avisa de que no está configurado. Alta en `ONBOARDING-WHATSAPP.md` | vacío |
| `CHAT_WIDGET_BASE_URL` / `CHAT_WIDGET_WEBSITE_TOKEN` | Chat de la web del asistente (widget de Chatwoot): origen https y *website token* del inbox. Ganan a los valores del panel (`chat_widget_base_url` / `chat_widget_website_token`, que Hermes guarda solo en un alta automática); un valor mal formado se ignora | vacío |

Si estas variables están vacías, el asistente de inicio en `/setup` guarda la configuración en SQLite.

## Estructura

```
bl-site-package/
├── site/                   # Fuente de las páginas (Nunjucks) → build a _site/
│   ├── index.njk  quienes-somos.njk  servicios.njk  contacto.njk
│   ├── blog.njk  blog-post.njk
│   ├── productos.njk  producto.njk  carrito.njk  profesionales.njk
│   ├── privacidad.njk  condiciones.njk  uso-de-ia.njk
│   ├── sitemap.njk  robots.njk
│   └── _data/              # Datos de build leídos de SQLite (NO poner tests aquí)
├── src/
│   ├── server.js           # Entry point Express
│   ├── api/                # auth, blog, chat, contact, setup, site, b2b,
│   │                       # products, product-content, reservations, sync, knowledge
│   ├── build/              # Reconstrucción Eleventy en segundo plano
│   ├── content/            # Formato y saneado de contenido
│   ├── db/database.js      # SQLite: esquema + migraciones aditivas
│   ├── mail/mailer.js      # Única vía de envío SMTP
│   ├── media/              # Optimización de imágenes y limpieza de uploads
│   ├── middleware/         # JWT, rate limiting y errores de rutas async (asyncHandler)
│   └── sync/liderpapel/    # Adaptador del feed del distribuidor
├── web/                    # Servido tal cual: panel, wizard, CSS y JS del sitio
│   ├── panel.html  panel.js  style-panel.css
│   ├── setup.html  setup.js
│   ├── site.js  cart.js  style.css
└── scripts/
    ├── smoke-test.sh       # Comprobación post-deploy (ver RELEASE.md)
    ├── check-version-bump.mjs
    ├── fleet-check.mjs
    └── generate-client-pdf.mjs  # INSTRUCCIONES-CLIENTE.md → PDF con marca BigLobster
```
