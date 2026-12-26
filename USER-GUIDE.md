# User guide: your website and its admin panel

Welcome to your new website. This guide explains how to manage your site, publish content and use the AI marketing agent.

> The admin panel is in Spanish. This guide gives each button and section by its Spanish name, as you will see it on screen, with its meaning in English the first time it appears.

## Signing in to the admin panel

Your admin panel is at:
**https://yourdomain.com/panel**

You choose the panel password yourself in the first step of the set-up, and we don't e-mail it to you: keep it somewhere safe. When your website is ready, the panel's address appears on the set-up page and is also e-mailed to you, at the address you gave in the form. If you forget the password, that e-mail has a link to create a new one: we e-mail you a link that works for one hour, you choose the new password and it works from then on in the panel and for your agents.

If you installed the website yourself with the set-up wizard, the password is the one you chose there.

---

## First steps: initial set-up

If you ordered your website with the order form, it is already set up with your answers and you will not see this step: go straight to the panel.

If your website arrives without set-up, the first time you open it you will see the set-up wizard at:
**https://yourdomain.com/setup**

The wizard asks for:

1. **Your company name and sector**: shown across the whole website
2. **OpenRouter API key**: needed to turn on the marketing agent (free to create at openrouter.ai)
3. **Panel password**: the one you will sign in with every time

---

## Sections of the panel

### Mi sitio web (My website)

Set the text of every page of your website:

- **Logo**: upload your company's image (PNG, JPG or SVG, 2 MB at most)
- **Páginas** (Pages): edit the title, subtitle and description of each page: Inicio (Home), Quiénes somos (About us), Servicios (Services), Contacto (Contact) and Blog. On Home you can add up to three **Destacados** (Highlights, one sentence per line), shown under the home page buttons in the Cálida style, and in any title you can highlight one word by writing it between asterisks (`*like this*`). In the Cálida style, on Services and About us, every section starting with `### ` (three hash signs and a title) is shown as a card, and on About us the first image of a section is that person's photo. If on any page you write a section `## Frequently asked questions` (in Spanish `## Preguntas frecuentes`, in German `## Häufige Fragen`) with each question as `### ` and its answer below it (at least two), they are shown as questions that open and close
- **Diseño** (Design): the website's **Estilo** (Style): *Cálida* (warm and friendly, the one we suggest for new websites), *Editorial* (like a magazine), *Studio* (bold and graphic), *Despacho* (professional, with your contact details always in view) or *Clásico* (the original). They all use the same texts, so you can try one and go back to the previous one without losing anything. Under **Idiomas** (Languages) you choose whether your website is also published in German, English and French (**important:** the main language is only chosen during the first installation and cannot be changed afterwards). Then a language selector appears in **Páginas** and in the editor of each **Blog** post: there you can review or write each translation (what your AI agents write already arrives translated). A page or post you have not translated does not appear in that language, and a language is not published until its Home page has a title. The catalogue, the cart and this panel stay in Spanish. Also here: accent colour, corners, theme and home page cover. Under **Animación de portada** (Home page animation) you can turn on *Reparto de pedidos* (Order delivery): an animation of your warehouse serving orders to offices behind the home page text, which your visitors can turn into a mini-game with the **Jugar a repartir** (Play delivery) button
- **Modelo IA** (AI model): choose the artificial intelligence model for the agent (default: free)
- **Notificaciones** (Notifications): set your e-mail to be told when someone contacts you. Your **Datos legales** (Legal details) are here too: company name, tax ID, registered address, e-mail, Companies Register entry, your delivery methods and whether you take part in consumer arbitration. They are used to write the Legal notice, the Privacy policy and the Terms of sale of your website; if they change, update them here. These texts are a basic template meant for those who do not have a website yet: we are not legal advisers, and the website's owner is responsible for making sure they are correct and complete for their business; if you already have your own legal texts, yours prevail. With several languages, the version in the main language prevails and the others are offered as an informative translation
- **Integraciones** (Integrations): your website's connections to other services: the anti-spam captcha of the contact form (Turnstile), your website's public address together with the Google Search Console verification, the **AI assistant** (a chat on your website, a service ordered separately) and the floating WhatsApp button

### Blog

Manage your website's posts:

- **Nuevo artículo** (New post): write the title and content, and choose whether to publish it or save it as a draft
- **Editar** (Edit): change any existing post
- **Publicar / Despublicar** (Publish / Unpublish): control which posts your visitors see
- **Historial** (History): see how a post was before each change, and go back if needed
- **Ocultar a Google** (Hide from Google): the post stays on your website and in your blog, but Google stops showing it, its translations included. Use it for posts that are not about what you sell: it helps Google understand what you do. Google can take a few weeks to apply it. **Mostrar en Google** (Show in Google) undoes it
- **Eliminar** (Delete): remove posts you no longer need

#### Going back in the texts of your pages

The same goes for the texts of your pages (Home, About us, Services,
Contact, Blog and the Services blocks): in **Mi sitio web** → **Páginas** →
**Historial de cambios** (Change history) you see every change, with its date and who made it (you, the
marketing agent or an automatic translation). **Ver** (View) shows you what would change
and **Restaurar** (Restore) puts that text back as it was. A restore can be undone too.

#### Going back in a post

Every time a post is edited, whether by you or by one of your agents,
your website first saves how it was. Press **Historial** on the post and you will see the
list of earlier versions, each with its date and who changed it.

- **Ver** shows you the full text of that version, without touching anything.
- **Restaurar** puts the post back exactly as it was on that date.

Restoring is risk-free too: the version that was published is also saved,
so you can go back to it if you change your mind.

If you delete a post, its history is deleted with it.

## Setting up e-mail notifications

To get a notice every time someone sends you a message from your website:

1. Open the panel → **Mi sitio web** → **Notificaciones** tab
2. Fill in the fields:
   - **Email de notificación** (Notification e-mail): where you want to receive the notices
   - **Servidor SMTP** (SMTP server): your e-mail provider's server (e.g. `smtp.gmail.com`)
   - **Puerto** (Port): `587` for most providers
   - **Usuario** (User): your full e-mail address
   - **Contraseña** (Password): your e-mail password (in Gmail, use an "app password")
3. Click **Guardar configuración de email** (Save e-mail settings)

> **Note for Gmail:** Google requires a specific app password.
> Go to myaccount.google.com → Security → 2-Step Verification → App passwords.
> Create a new one and use it in the Password field.

### Anti-spam protection for the contact form and the panel sign-in (Turnstile)

Your website already includes a Cloudflare Turnstile captcha on the contact form and on the panel sign-in. We set it up and maintain it, at no cost. When you connect your own domain, we add it to the captcha too. You do not have to do anything.

The keys are in the panel → **Mi sitio web** → **Integraciones** tab → **Protección anti-spam (Turnstile)** block. Do not change them: if you enter others, we can no longer add your domain to the captcha for you. If you want to use your own Cloudflare account, tell us first.

### Agente de marketing (Marketing agent)

The artificial intelligence agent can help you:

- **Create blog posts**: tell it the topic and it writes the post for you (it stays as a draft for you to review)
- **Improve your website's texts**: ask it to change a paragraph, a title, the highlights of the home page or the Services blocks (cards, button and partner link). Before touching anything it shows you a **preview** of what is removed (in red) and what is added (in green); it is only applied if you press **Aplicar** (Apply), and afterwards you can still press **Deshacer** (Undo)
- **Write copy**: texts for social media, e-mails or any other communication

If your website is in several languages, the agent translates every post and every text it writes into all the languages you have turned on, with the same status (draft or published). If a translation fails, it tells you which language: the text in your main language is already saved and you can add that translation yourself from the language selector. The agents you have ordered do the same with what they publish.

Examples of what you can ask it:

> "Write a post about the benefits of our industrial cleaning service"
> "Change the home page title to Industrial maintenance experts since 1995"
> "Write a description for the services page"

### Productos (Products)

> This section is only used if your website has a catalogue connected to your supplier.

Your catalogue syncs with your supplier on its own: prices, stock and new or discontinued items arrive without you having to do anything. It has five tabs:

- **Catálogo** (Catalogue): all your products. You can hide any of them from the website with the *Visible en la tienda* (Visible in the shop) switch, and that setting is not lost at the next sync. The ★ star on each product features it on the shop's front page (see below). As the catalogue is very large, the first 100 products are shown: use the search box at the top to find a specific one.
- **Portada** (Front page): see below.
- **Fichas** (Product sheets): see below.
- **Precios** (Prices): your website sells at your **supplier's recommended catalogue price** (PVO), with each item's VAT included (21 %, 10 % or 4 % depending on the product). Here you decide whether to move away from that price: there is a **general adjustment** for the whole catalogue (0 % = catalogue price; −5 % sells 5 % below it; 10 % sells 10 % above it) and you can set an **adjustment of its own for any category**, which replaces the general one in that category only (leave the box empty for it to use the general one again). An item with a PVO of €10 and a −5 % adjustment sells at €11.50. When you save, your website's prices are updated in a couple of minutes. If the trade area is on, its discounts apply to the new price.
- **Sincronización** (Sync): when the catalogue was last updated and the connection details for your supplier.

#### The Portada tab

At the top of your catalogue, above the list of products, there is a series of **blocks** that help visitors find their way instead of facing a wall of items. There are five:

| Block | What it shows |
|---|---|
| **Lo más vendido** (Best sellers) | The products with the most orders |
| **Destacados** (Featured) | The ones you want to push |
| **Novedades** (New arrivals) | The latest additions to your catalogue |
| **Categorías** (Categories) | The categories with the most items, with a photo |
| **Marcas** (Brands) | The brands with the most items |

**You do not have to maintain them.** They update themselves every day, when your catalogue syncs with your supplier: new arrivals pick up the new items, and categories and brands are reordered by what you have in stock. If a block has nothing to show, it simply does not appear on the website: you will never see an empty gap.

From this tab you can:

- **Show or hide** each block
- **Change its title**: the one your visitors see
- **Change the order** they appear in, with the ↑ and ↓ arrows
- **Choose how many items** each one shows
- **Switch a block to manual mode**, if you prefer to decide yourself instead of leaving it automatic

When you finish, press **Guardar portada** (Save front page). The changes appear on your website within seconds.

**Automatic or manual mode.** Three blocks allow both:

- **Destacados**: in automatic mode it picks products in stock, with a photo and a well-written sheet. In manual mode it shows the ones you mark with ★ in the Catálogo tab: find them, press the star and then **Guardar destacados** (Save featured).
- **Categorías** and **Marcas**: in automatic mode they show the ones with the most items. In manual mode you choose which ones with the boxes, and they appear in the order you tick them.

*Lo más vendido* and *Novedades* are always automatic: it would make no sense to decide by hand which is your best-selling product.

> **"Lo más vendido" does not appear.** That is normal at first. That block counts only the orders you have **confirmed** in the Pedidos section; carts a visitor simply leaves do not count, so that nobody can get onto your front page by filling a basket. As soon as you confirm your first orders, the block appears on its own.

> **"Novedades" shows products that are not new.** That is also normal in the first days: when the catalogue is loaded for the first time, all items arrive at once, so none is newer than another. From the second sync on, the block makes sense.

#### The Fichas tab

Many products arrive from the supplier with no description, or a very poor one. When we rewrite a sheet, **it becomes yours**: the daily sync no longer overwrites it. Price and stock keep updating as usual.

At the top you will see how many sheets are already yours and how many need you to look at them.

**Necesitan revisión** (Need review) means your supplier has changed the data a published sheet was based on, for example by correcting a capacity or a measurement. Your text **stays on the website**; we only let you know so you can decide:

- **Sigue siendo correcta** (Still correct): the text is still valid. The sheet leaves the list and you will not be told again about that change.
- **Volver al texto de Liderpapel** (Go back to the supplier's text): the website shows the supplier's description again. Your version is not deleted; it is kept in case you want it back.

If the list is empty, you do not have to do anything.

### Pedidos (Orders)

> This section is only used if your website has a catalogue connected to your supplier.

Here you see the reservations customers leave on your website. Those made by a company with its trade account are marked with its name. At the top is **Pago por transferencia** (Payment by bank transfer): if you fill in your account holder and IBAN (the BIC is optional) and press **Guardar datos bancarios** (Save bank details), the customer sees those details when reserving, with the amount and the reference ("Reserva" and its number), and also receives them by e-mail if your e-mail is set up. Those reservations come in as *Pendiente de pago* (Awaiting payment): when you receive the transfer, change it to *Confirmada* (Confirmed) (until then it does not count for "Lo más vendido"). Companies with a trade account do not see your IBAN: they are told they pay by their usual payment method. If you leave the IBAN empty, no transfer is requested. Every customer receives their reservation confirmation by e-mail.

**Card payment.** If you have ordered card payments, the customer chooses between paying by card or by transfer (if you have filled in the IBAN). By card they pay on MONEI's secure page and come back to your website; you never see or store their card details. When the payment completes, the order comes in directly as *Confirmada* and you get the notice e-mail marked "already paid"; if the customer abandons the payment, you get no notice and that reservation stays as *Pendiente de pago* or *Cancelada* (Cancelled). You see and make charges and refunds in your MONEI dashboard.

**Shipping zones.** If your website has shipping zones set up, the customer chooses their zone before buying (for example Peninsular Spain, Portugal or the Balearic Islands) and the shipping cost is added to the total and to the transfer amount; the zone also appears in the notice e-mail of each reservation. With the zone "Otros destinos" (Other destinations) they cannot buy, because you do not ship outside your zones. On every order the customer types their delivery address, with suggestions of official Spanish addresses as they type. That address reaches you in the notice e-mail and in Pedidos. If you have shipping zones, the zone is chosen automatically from the postcode. The purchase button says **Comprar ahora** (Buy now). To change your zones or shipping prices, write to us and we will update them.

### Profesionales (Trade customers)

> This section only appears if your website has a catalogue connected to your supplier.


It lets your business customers (schools, offices, shops…) see **their own prices, excluding VAT**, on your website, with the discount you decide for each product category.

**How it works for the company.** You create an account for it with its e-mail and the website sends it a link to choose its password. The company signs in from **Área de profesionales** (Trade area), in your website's footer (the address is `yourdomain.com/profesionales`), and from then on sees its trade price **excluding VAT** across the whole catalogue and, if it has a discount, the normal price excluding VAT struck through beside it. Its reservations are made at that price: in Pedidos, and in the notice e-mail if you have it set up, you will see which company made it and the total excluding and including VAT. Ordinary visitors keep seeing the usual prices.

**1. Turn the area on.** Tick *Activar el área de profesionales* (Turn on the trade area) and press **Guardar** (Save). Within seconds the link appears on your website. If you turn it off, the sign-in page disappears and nobody sees trade prices.

**2. Set the discounts.**

- **Descuento general** (General discount): the one applied to every category you do not give its own. Leave it at 0 if you only want to discount some.
- **Descuento por categoría** (Discount per category): find the category, type the percentage and press **Guardar descuentos** (Save discounts). Leave the box empty for it to use the general discount, or enter **0** if you want that category to have no discount even though the general one does.

The discount applies to the retail price, and the company sees the result excluding VAT. For example, an item at €12.10 including VAT with a 20 % discount is shown to it at €8.00 excluding VAT. In the cart it also sees the VAT and the total including VAT. If your supplier changes a price, the trade price changes with it: it always keeps the same discount percentage. Discount changes apply at once, without waiting for any update.

**3. Create the companies' accounts.** Fill in the company name and the e-mail it will sign in with, and press **Crear cuenta** (Create account). The website sends that e-mail a link to choose its password (it expires in 7 days); once chosen, it is signed in with its account. You never learn its password. If your website's e-mail is not set up or fails, the panel shows you the link so you can send it yourself.

In the list of accounts you can:

- **Deactivate** an account with the *Activa* (Active) box: it stops seeing trade prices at that very moment.
- **Enviar enlace de acceso** (Send access link): if the company did not receive the e-mail, the link expired or it forgot its password. It gets a new link to choose a password; the previous one stops working.

If a company forgets its password it can also request the link itself, with **¿Has olvidado tu contraseña?** (Forgot your password?) on the sign-in page. For that your website needs its address set up (Mi sitio web → URL del sitio) and its e-mail.
- **Eliminar** (Delete) the account. Its earlier reservations are kept.

> **A company wants to sign up.** Companies cannot register on their own: the sign-in page invites them to contact you, and you decide whom to create an account for.

### AI assistant: a chat on your website

If you have ordered the assistant, a floating chat answers your visitors at once with the information published on your website (pages, products, prices and posts). It always introduces itself as an AI assistant and hands the conversation to your team when the visitor asks to speak to a person, leaves their details or asks something that is not on the website. If nobody answers within 15 minutes, the assistant takes the conversation back.

We set it up for you:

1. When you order the assistant, the set-up page asks only for what is missing: your own OpenRouter key, if we do not have it yet. The assistant answers with it (usage, normally cents, is charged to your OpenRouter account). Give it only on that secure page, never by e-mail or chat.
2. We create your chat inbox and you receive an e-mail from the chat platform (Chatwoot) to choose your password. Conversation notices go to the e-mail of your order.
3. The chat appears on your website within minutes, without you doing anything. In the panel → **Mi sitio web** → **Integraciones** tab → **Asistente de IA: chat en tu web** block you will see the two fields already filled in. The block's **?** icon explains how it works in detail.

While the chat is on, its button is the only floating one on your website: if you have set your WhatsApp number, it is a link in the footer. Without the chat, WhatsApp gets its floating button back.

To remove the chat from your website, empty either of the two fields of that block and press **Guardar chat** (Save chat).

You answer conversations on the chat platform or from the **WhatsApp** tab of **Mensajes**. With the box ticked, your Privacy policy, Cookie policy and AI use page describe the chat as it works.

#### Your assistant's rules

In the panel → **Mi sitio web** → **Integraciones** tab → **Asistente de IA: chat en tu web** block → **Reglas de tu asistente** (Your assistant's rules) you can explain how your business works so the assistant knows it even if it is not on your website: what you sell and to whom, whether it can take orders (someone on your team confirms them afterwards), how orders are placed, how customers pay, when it should hand the conversation to a person, what it must never promise and other notes (up to 1,500 characters). Write it as you would explain it to a new member of staff: the assistant follows these rules when serving your customers, and changes apply within minutes of pressing **Guardar reglas** (Save rules).

#### Answering a customer from your phone (e-mail notice and the Chatwoot app)

Every time the assistant hands a conversation to your team, you get an e-mail notice and, if you install the Chatwoot app, a notification on your phone. This is how it works:

1. The notice goes to the e-mail you gave when ordering (it can be several addresses). To change it, tell your provider.
2. Each handover arrives as an e-mail: your company, the channel (website chat or WhatsApp), the reason (the customer asks to speak to a person, has left their details, asks something that is not on the website…), their last message, any details they left and a **Responder en Chatwoot** (Reply in Chatwoot) link.
3. Press the link. The conversation opens on the chat platform; the first time it asks you to sign in with your e-mail and the password you chose. Type in the box at the bottom and press send: the customer sees it at once in your website's chat (or on WhatsApp).
4. To hear sooner and skip the browser, install the **Chatwoot** app (App Store or Google Play). On its start screen enter the platform's address (the one in the Chatwoot e-mail) and sign in with your e-mail: you will get notifications on your phone and answer from there.
5. When you finish, mark the conversation as **Resolved**. If the customer writes again, the assistant serves them again and lets you know if needed.

> If nobody answers within 15 minutes, the assistant takes the conversation back so the customer is not left without an answer; as soon as a person writes, the conversation is theirs again.

### Mensajes (Messages)

All the messages your visitors send through your website's contact form appear here. If you set up notifications, you also receive them by e-mail.

Messages are deleted automatically after 24 months, and orders after 6 years, as your privacy policy says. If someone asks you to delete their data sooner, use the message's **Borrar** (Delete) button.

If you have ordered the WhatsApp assistant, this same section has a **WhatsApp** tab with the conversations the AI assistant has handled. From there you can take over a conversation, hand it back to the assistant or mark it as resolved, and answer yourself while it is under your control. WhatsApp only lets you answer freely during the 24 hours after the customer's last message; after that the tab tells you so and you will have to wait for them to write again.

### Ajustes (Settings)

- **Ver mi sitio web** (View my website): opens your website in a new tab
- **Resetear sitio** (Reset site): deletes all settings and content to start from scratch. **This cannot be undone.**

---

## Connecting your own domain

If you have a domain (for example, yourcompany.com) and want to use it for your website:

1. Open the **Connect your domain** link on the set-up page and in the panel e-mail, and type your domain.
2. The page shows you the DNS records you need to create, with the values ready to copy. Create them where you bought the domain:
   - **A** record: name `@`, value `62.83.91.62`
   - **CNAME** record: name `www`, value your domain (for example, `yourcompany.com`)
   - If you use a subdomain (for example, `shop.yourcompany.com`), the page asks for a single **CNAME** with the value it shows you.
3. **If your domain uses Cloudflare**, leave those records grey (**DNS only**, without the orange proxy). With the proxy on, the HTTPS certificate cannot be issued.
4. Only if your domain already pointed to our server when you typed it, the page also asks for a **TXT** record named `_biglobster` (that is, `_biglobster.yourcompany.com`) with the value it shows you. It proves the domain is yours.
5. We check your records every few minutes. When they are right, we turn on your domain with HTTPS and let you know by e-mail: "your website is now on your domain". If they are still not right after 3 days, we remind you.

DNS changes sometimes take a few hours to show. Meanwhile, and afterwards too, your website keeps working at the address we gave you at the start.

---

## Frequently asked questions

**I forgot my password, what do I do?**
Use the link to create a new password in the e-mail your panel came in. If your website was not created through that set-up, contact your service provider so they can reset it.

**Can I change the panel password?**
Yes, with that same link, whenever you like. The panel has no field to change it because your agents sign in with the same password: the link changes it on your website and for your agents at once.

**Does the AI agent cost anything?**
The default model (Claude Haiku 5.5, `anthropic/claude-haiku-5.5`) is paid, with a very low cost per use (normally cents per post) charged to your OpenRouter account, so you need credit there. If your website is in several languages, each extra language is one more request per post, normally a fraction of a cent. In the Modelo IA section you can choose another model, including a free one. If you have credit on OpenRouter and the model is busy, the agent keeps answering with a free backup model, but that one does not prepare changes to your website.

**What if the agent says "El agente está saturado" (the agent is busy)?**
If the main model is busy or your OpenRouter account has no credit, the system automatically tries free alternative models, which have per-minute usage limits. Wait a few seconds and try again, and check your OpenRouter account balance.

**What if the agent says it "ha tardado demasiado en responder" (took too long to answer)?**
Sometimes the free model hangs and never answers. Instead of leaving you waiting, the agent stops and tells you. Send it the message again in a few minutes; if it happens several times in a row, try selecting another model in the Modelo IA section.

**Can more than one person manage the panel?**
At the moment the panel has a single login. Multi-user support will come in future versions.

---

## Support

For any technical question or problem with your website, contact your service provider.
