/* Public site client behaviors — content is now server-rendered by Eleventy
   at build time (see site/ + eleventy.config.mjs); this only wires up the
   interactive bits that can't be done at build time. */

/* THEME (dark mode) */
var ICON_MOON =
  '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.6" stroke="currentColor" width="18" height="18"><path stroke-linecap="round" stroke-linejoin="round" d="M21.752 15.002A9.72 9.72 0 0 1 18 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 0 0 3 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 0 0 9.002-5.998Z"/></svg>';
var ICON_SUN =
  '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.6" stroke="currentColor" width="18" height="18"><path stroke-linecap="round" stroke-linejoin="round" d="M12 3v2.25m6.364.386-1.591 1.591M21 12h-2.25m-.386 6.364-1.591-1.591M12 18.75V21m-4.773-4.227-1.591 1.591M5.25 12H3m4.227-4.773L5.636 5.636M15.75 12a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0Z"/></svg>';

var SITE_I18N = {
  es: {
    theme_light: "Cambiar a modo claro",
    theme_dark: "Cambiar a modo oscuro",
    toc_label: "Tabla de contenidos",
    toc_title: "Contenido del artículo",
    contact_error: "No se pudo enviar el mensaje.",
    contact_sent: "Gracias. Hemos recibido tu mensaje.",
    zoom_open: "Ampliar",
    zoom_close: "Cerrar",
    zoom_label: "Infografia ampliada",
    part_hint: "Toca cualquier parte del gráfico para ver el detalle.",
  },
  de: {
    theme_light: "Zum hellen Modus wechseln",
    theme_dark: "Zum dunklen Modus wechseln",
    toc_label: "Inhaltsverzeichnis",
    toc_title: "Inhalt des Artikels",
    contact_error: "Die Nachricht konnte nicht gesendet werden.",
    contact_sent: "Vielen Dank. Wir haben Ihre Nachricht erhalten.",
    zoom_open: "Vergrößern",
    zoom_close: "Schließen",
    zoom_label: "Vergrößerte Infografik",
    part_hint: "Tippen Sie auf einen Teil der Grafik, um Details zu sehen.",
  },
  en: {
    theme_light: "Switch to light mode",
    theme_dark: "Switch to dark mode",
    toc_label: "Table of contents",
    toc_title: "Article contents",
    contact_error: "The message could not be sent.",
    contact_sent: "Thank you. We've received your message.",
    zoom_open: "Enlarge",
    zoom_close: "Close",
    zoom_label: "Enlarged infographic",
    part_hint: "Tap any part of the graphic to see the detail.",
  },
  fr: {
    theme_light: "Passer en mode clair",
    theme_dark: "Passer en mode sombre",
    toc_label: "Table des matières",
    toc_title: "Sommaire de l'article",
    contact_error: "Le message n'a pas pu être envoyé.",
    contact_sent: "Merci. Nous avons bien reçu votre message.",
    zoom_open: "Agrandir",
    zoom_close: "Fermer",
    zoom_label: "Infographie agrandie",
    part_hint: "Touchez une partie du graphique pour voir le détail.",
  },
};
function siteT(key) {
  var lang = (document.documentElement.lang || "es").toLowerCase();
  var dict = SITE_I18N[lang] || SITE_I18N.es;
  return dict[key] || SITE_I18N.es[key] || "";
}

function setTheme(t) {
  document.documentElement.dataset.theme = t;
  var b = document.getElementById("theme-toggle");
  if (!b) return;
  b.innerHTML = t === "dark" ? ICON_SUN : ICON_MOON;
  b.setAttribute(
    "aria-label",
    t === "dark" ? siteT("theme_light") : siteT("theme_dark"),
  );
}

function initTheme() {
  var s = localStorage.getItem("bl-theme");
  var configured = document.documentElement.dataset.themeDefault;
  var d = window.matchMedia("(prefers-color-scheme: dark)").matches;
  setTheme(s || configured || (d ? "dark" : "light"));
  var b = document.getElementById("theme-toggle");
  if (b && !b._ready) {
    b._ready = true;
    b.addEventListener("click", function () {
      var c = document.documentElement.dataset.theme;
      var n = c === "dark" ? "light" : "dark";
      localStorage.setItem("bl-theme", n);
      setTheme(n);
    });
  }
}

var _revealObserver = null;
function initReveals() {
  if (_revealObserver) _revealObserver.disconnect();
  _revealObserver = new IntersectionObserver(
    function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          e.target.classList.add("visible");
          _revealObserver.unobserve(e.target);
        }
      });
    },
    { threshold: 0.12 },
  );
  document.querySelectorAll(".reveal").forEach(function (el) {
    _revealObserver.observe(el);
  });
}

/* TABLE OF CONTENTS (blog posts) — auto-built from the article's own H2/H3s,
   skipped on short posts where a TOC would just be noise. */
function initTOC() {
  var body = document.querySelector(".site-post-body");
  if (!body) return;
  var headings = body.querySelectorAll("h2, h3");
  if (headings.length < 3) return;

  var counter = 0;
  headings.forEach(function (h) {
    if (!h.id) h.id = "section-" + ++counter;
  });

  var toc = document.createElement("nav");
  toc.className = "site-post-toc";
  toc.setAttribute("aria-label", siteT("toc_label"));

  var title = document.createElement("p");
  title.className = "site-post-toc-title";
  title.textContent = siteT("toc_title");
  toc.appendChild(title);

  var ol = document.createElement("ol");
  headings.forEach(function (h) {
    var li = document.createElement("li");
    if (h.tagName === "H3") li.classList.add("site-post-toc-sub");
    var a = document.createElement("a");
    a.href = "#" + h.id;
    a.textContent = h.textContent.trim();
    a.addEventListener("click", function (e) {
      e.preventDefault();
      h.scrollIntoView({ behavior: "smooth", block: "start" });
      history.replaceState(null, "", "#" + h.id);
    });
    li.appendChild(a);
    ol.appendChild(li);
  });
  toc.appendChild(ol);

  body.parentNode.insertBefore(toc, body);
}

function initContactForm() {
  var form = document.getElementById("contact-form");
  if (!form) return;

  var nameInput = document.getElementById("contact-name");
  var emailInput = document.getElementById("contact-email");
  var messageInput = document.getElementById("contact-message");
  var submitButton = document.getElementById("contact-submit");
  var msg = document.getElementById("contact-form-msg");

  var turnstileWidget = document.getElementById("contact-turnstile");

  // Honeypot (see src/spam.js): off-screen rather than display:none, which
  // some bots know to skip. Out of the tab order and hidden from screen readers.
  var honeypot = document.createElement("input");
  honeypot.type = "text";
  honeypot.name = "website";
  honeypot.tabIndex = -1;
  honeypot.autocomplete = "off";
  honeypot.setAttribute("aria-hidden", "true");
  honeypot.style.cssText = "position:absolute;left:-9999px;width:1px;height:1px;opacity:0";
  form.appendChild(honeypot);

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    submitButton.disabled = true;
    msg.textContent = "";

    // window.turnstile is only present when contacto.njk rendered the widget
    // (site.turnstile_site_key configured in the panel); on an instance
    // without it this stays undefined and the field is simply omitted.
    var turnstileToken =
      turnstileWidget && window.turnstile
        ? window.turnstile.getResponse(turnstileWidget)
        : undefined;

    fetch("/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: nameInput.value.trim(),
        email: emailInput.value.trim(),
        message: messageInput.value.trim(),
        turnstile_token: turnstileToken,
        website: honeypot.value,
      }),
    })
      .then(function (r) {
        return r.json().then(function (data) {
          return { ok: r.ok, data: data };
        });
      })
      .then(function (result) {
        if (!result.ok || !result.data.success) {
          msg.textContent =
            result.data.error || siteT("contact_error");
          msg.style.color = "var(--accent)";
          // A rejected or expired token can't be resubmitted as-is — reset
          // the widget so the visitor gets a fresh challenge on retry.
          if (turnstileWidget && window.turnstile) {
            window.turnstile.reset(turnstileWidget);
          }
          return;
        }

        form.reset();
        msg.textContent = siteT("contact_sent");
        msg.style.color = "var(--accent)";
      })
      .catch(function () {
        msg.textContent = siteT("contact_error");
        msg.style.color = "var(--accent)";
        if (turnstileWidget && window.turnstile) {
          window.turnstile.reset(turnstileWidget);
        }
      })
      .finally(function () {
        submitButton.disabled = false;
      });
  });
}

// Product gallery: the thumbnails swap the main image in place. No lightbox
// and no preloading — every image is already in the page, so switching is a
// src change the browser has usually cached.
function initProductGallery() {
  var main = document.getElementById("product-main-image");
  var thumbs = document.querySelectorAll("[data-gallery-src]");
  if (!main || !thumbs.length) return;

  thumbs.forEach(function (thumb) {
    thumb.addEventListener("click", function () {
      main.src = thumb.getAttribute("data-gallery-src");
      thumbs.forEach(function (other) {
        other.classList.toggle("is-active", other === thumb);
      });
    });
  });
}

// Boton "Ampliar" en cada infografia, mas su visor a pantalla completa.
//
// Va aqui y no en el contenido del articulo a proposito: el saneador de
// src/content/format-content.js permite <svg> y <figure>, pero no <button>,
// asi que un boton escrito por el agente desapareceria en silencio al
// renderizar. Inyectarlo desde el sitio tambien significa que TODAS las
// infografias ya publicadas lo ganan sin tocar ni una fila de la base de datos.
function initInfographicZoom() {
  var figures = document.querySelectorAll(".article-infographic");
  if (!figures.length) return;
  var T = { open: siteT("zoom_open"), close: siteT("zoom_close"), label: siteT("zoom_label") };

  Array.prototype.forEach.call(figures, function (fig) {
    // Una infografia poster son DOS nodos: la lamina <img> y la capa de datos
    // <svg> encima. querySelector devolvia solo el primero -- el <img> -- asi
    // que "Ampliar" abria el dibujo sin una sola cifra y nada parecia roto.
    var layers = fig.querySelectorAll(":scope > svg, :scope > img");
    if (!layers.length) return;
    fig.classList.add("has-zoom");

    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "infographic-zoom";
    btn.textContent = T.open;
    fig.appendChild(btn);

    btn.addEventListener("click", function () {
      var box = document.createElement("div");
      box.className = "infographic-lightbox";
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-modal", "true");
      box.setAttribute("aria-label", T.label);

      var bar = document.createElement("div");
      bar.className = "infographic-lightbox__bar";
      var close = document.createElement("button");
      close.type = "button";
      close.className = "infographic-lightbox__close";
      close.textContent = "\u2715 " + T.close;
      bar.appendChild(close);

      var surface = document.createElement("div");
      surface.className = "infographic-lightbox__surface";
      var clone;
      if (layers.length > 1) {
        clone = document.createElement("div");
        clone.className = "infographic-lightbox__stack";
        Array.prototype.forEach.call(layers, function (l) {
          var c = l.cloneNode(true);
          c.removeAttribute("style");
          clone.appendChild(c);
        });
      } else {
        clone = layers[0].cloneNode(true);
        clone.removeAttribute("style");
      }
      surface.appendChild(clone);

      box.appendChild(bar);
      box.appendChild(surface);
      document.body.appendChild(box);
      document.body.classList.add("infographic-lightbox-open");
      close.focus();

      function dismiss() {
        document.removeEventListener("keydown", onKey);
        box.remove();
        document.body.classList.remove("infographic-lightbox-open");
        btn.focus();
      }
      function onKey(e) {
        if (e.key === "Escape") { e.preventDefault(); dismiss(); }
      }
      document.addEventListener("keydown", onKey);
      close.addEventListener("click", dismiss);
      box.addEventListener("click", function (e) {
        if (e.target === box || e.target === surface) dismiss();
      });
    });
  });
}

// The Cálida nav pill gains its shadow once the page has scrolled a little
// (web/style-calida.css, html.scrolled). One passive listener, no layout read
// beyond scrollY; harmless in the original look, which ignores the class.
function initScrolledClass() {
  var root = document.documentElement;
  function update() {
    root.classList.toggle("scrolled", window.scrollY > 24);
  }
  window.addEventListener("scroll", update, { passive: true });
  update();
}

document.addEventListener("DOMContentLoaded", function () {
  initTheme();
  initScrolledClass();
  initReveals();
  initContactForm();
  initTOC();
  initProductGallery();
  initInfographicZoom();
});

// Partes interactivas de una infografía: cada <g class="infographic-part" data-title data-detail> del SVG se puede
// pulsar (ratón, dedo o teclado) y su detalle sale en un recuadro bajo el gráfico, a tamaño de texto normal.
// Es un añadido: sin JS el gráfico se ve entero, así que data-detail nunca lleva algo que el artículo no diga.
// Mismo código que web/main.js de biglobster. Los clics van delegados en document porque el visor de "Ampliar" clona el SVG, y un clon pierde sus listeners.
(function () {
  var PARTE = ".infographic-part[data-detail]";
  var AYUDA = siteT("part_hint");
  var MARGEN = 8;

  function medir(parte) {
    var zona = parte.querySelector(".infographic-part__hit");
    if (zona) zona.remove();
    var caja = parte.getBBox();
    zona = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    zona.setAttribute("class", "infographic-part__hit");
    zona.setAttribute("x", caja.x - MARGEN);
    zona.setAttribute("y", caja.y - MARGEN);
    zona.setAttribute("width", caja.width + 2 * MARGEN);
    zona.setAttribute("height", caja.height + 2 * MARGEN);
    zona.setAttribute("rx", 8);
    parte.insertBefore(zona, parte.firstChild);
  }

  function crearPanel() {
    var panel = document.createElement("div");
    panel.className = "infographic-detail";
    panel.setAttribute("aria-live", "polite");
    panel.textContent = AYUDA;
    return panel;
  }

  function pulsar(parte) {
    var svg = parte.closest("svg");
    var visor = parte.closest(".infographic-lightbox");
    var marco = visor || parte.closest(".article-infographic");
    if (!marco) return;
    var panel = marco.querySelector(".infographic-detail");
    if (!panel) panel = marco.appendChild(crearPanel());
    var quitar = parte.getAttribute("aria-pressed") === "true";
    svg.querySelectorAll(PARTE).forEach(function (p) { p.setAttribute("aria-pressed", "false"); });
    svg.classList.toggle("has-selection", !quitar);
    if (quitar) {
      panel.textContent = AYUDA;
      return;
    }
    parte.setAttribute("aria-pressed", "true");
    var titulo = document.createElement("strong");
    titulo.textContent = parte.getAttribute("data-title") || "";
    var detalle = document.createElement("span");
    detalle.textContent = parte.getAttribute("data-detail");
    panel.replaceChildren(titulo, detalle);
    if (!visor) panel.scrollIntoView({ block: "nearest" });
  }

  document.querySelectorAll(".article-infographic").forEach(function (fig) {
    var svg = fig.querySelector(":scope > svg");
    var partes = svg ? svg.querySelectorAll(PARTE) : [];
    if (!partes.length) return;
    // role="img" esconde a los lectores de pantalla todo lo que hay dentro, botones incluidos.
    svg.setAttribute("role", "group");
    partes.forEach(function (parte) {
      parte.setAttribute("role", "button");
      parte.setAttribute("tabindex", "0");
      parte.setAttribute("aria-pressed", "false");
      parte.setAttribute("aria-label", parte.getAttribute("data-title") || "");
      medir(parte);
    });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { partes.forEach(medir); });
    svg.insertAdjacentElement("afterend", crearPanel());
  });

  document.addEventListener("click", function (e) {
    var parte = e.target.closest && e.target.closest(PARTE);
    if (parte) pulsar(parte);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var parte = e.target.closest && e.target.closest(PARTE);
    if (!parte) return;
    e.preventDefault();
    pulsar(parte);
  });
})();
