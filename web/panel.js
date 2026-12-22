document.addEventListener("DOMContentLoaded", function () {
  // ── AUTH ──────────────────────────────────────────────────────────
  var token = null;

  // Escape before interpolating any user-supplied value into innerHTML.
  // Contact messages are public input, so an unescaped name/email/message
  // would be stored XSS executing in the authenticated panel.
  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  var loginScreen = document.getElementById("login-screen");
  var panelApp = document.getElementById("panel-app");
  var loginForm = document.getElementById("login-form");
  var loginError = document.getElementById("login-error");
  var turnstileWidget = document.getElementById("login-turnstile");

  // Turnstile is opt-in (src/turnstile.js): only load Cloudflare's script and
  // render the widget when the instance has a site key configured. Fetched
  // from an unauthenticated endpoint because this runs before login.
  fetch("/api/auth/config")
    .then(function (r) {
      return r.json();
    })
    .then(function (data) {
      if (!data.turnstile_site_key) return;
      turnstileWidget.setAttribute("data-sitekey", data.turnstile_site_key);
      turnstileWidget.hidden = false;
      var script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    })
    .catch(function () {});

  loginForm.addEventListener("submit", async function (e) {
    e.preventDefault();
    var pwd = document.getElementById("panel-password").value;
    // window.turnstile is only present once the script above has loaded and
    // rendered the widget; on an instance without a site key configured this
    // stays undefined and the field is simply omitted.
    var turnstileToken =
      !turnstileWidget.hidden && window.turnstile
        ? window.turnstile.getResponse(turnstileWidget)
        : undefined;
    try {
      var res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: pwd, turnstile_token: turnstileToken }),
      });
      var data = await res.json();
      if (data.token) {
        token = data.token;
        loginScreen.hidden = true;
        panelApp.hidden = false;
        if (data.companyName) {
          document.getElementById("company-name").textContent =
            data.companyName;
          document.getElementById("sidebar-company").textContent =
            data.companyName;
        }
        initPanel();
      } else {
        loginError.textContent = data.error || "Contraseña incorrecta";
        loginError.hidden = false;
        // A rejected or expired token can't be resubmitted as-is — reset the
        // widget so the next attempt gets a fresh challenge.
        if (!turnstileWidget.hidden && window.turnstile) {
          window.turnstile.reset(turnstileWidget);
        }
      }
    } catch {
      loginError.textContent = "Error de conexión";
      loginError.hidden = false;
    }
  });

  // x-panel-token used by requireAuth middleware (JWT sent as custom header)
  function authHeaders() {
    return {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
      "x-panel-token": token,
    };
  }

  // ── LOGOUT ───────────────────────────────────────────────────────
  function doLogout() {
    token = null;
    panelApp.hidden = true;
    loginScreen.hidden = false;
    document.getElementById("panel-password").value = "";
    loginError.hidden = true;
    miSiteInitialized = false;
    window.location.href = "/";
  }
  document.getElementById("panel-logout").addEventListener("click", doLogout);
  document.getElementById("sidebar-logout").addEventListener("click", doLogout);
  document
    .getElementById("reset-config-btn")
    .addEventListener("click", async function () {
      var firstConfirm = confirm(
        "¿Seguro que quieres borrar toda la configuración y el contenido?",
      );
      if (!firstConfirm) return;

      var secondConfirm = confirm(
        "Esta acción es irreversible. Se borrarán la configuración, los artículos, el chat y los mensajes. ¿Continuar?",
      );
      if (!secondConfirm) return;

      var status = document.getElementById("reset-config-msg");
      status.hidden = false;
      status.textContent = "Reseteando configuración...";

      try {
        var res = await fetch("/api/setup/reset", {
          method: "DELETE",
          headers: authHeaders(),
        });
        var data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || "No se pudo resetear la configuración");
        }

        token = null;
        window.location.href = "/setup";
      } catch (err) {
        status.textContent =
          err.message || "Error al resetear la configuración";
      }
    });

  // ── MOBILE MENU ──────────────────────────────────────────────────
  var menuToggle = document.getElementById("panel-menu-toggle");
  var panelSidebar = document.getElementById("panel-sidebar");

  function closeMobileMenu() {
    panelSidebar.classList.remove("open");
    menuToggle.setAttribute("aria-expanded", "false");
  }

  menuToggle.addEventListener("click", function () {
    var isOpen = panelSidebar.classList.toggle("open");
    menuToggle.setAttribute("aria-expanded", String(isOpen));
  });

  document.addEventListener("click", function (e) {
    if (!panelSidebar.classList.contains("open")) return;
    if (panelSidebar.contains(e.target) || menuToggle.contains(e.target))
      return;
    closeMobileMenu();
  });

  // ── NAVIGATION ───────────────────────────────────────────────────
  var navItems = document.querySelectorAll(".sidebar-nav-item");
  var sections = document.querySelectorAll(".panel-section");

  function showSection(name) {
    navItems.forEach(function (b) {
      b.classList.toggle("active", b.dataset.section === name);
    });
    sections.forEach(function (s) {
      var active = s.dataset.panel === name;
      s.classList.toggle("active", active);
      s.hidden = !active;
    });
    if (name === "blog") loadArticles();
    if (name === "messages") {
      loadMessages();
      initMessagesTabs();
      refreshUnreadBadge();
    } else {
      stopConvPolling();
    }
    if (name === "misite") initMiSite();
    if (name === "productos") initProductos();
    if (name === "pedidos") initPedidos();
    if (name === "profesionales") initProfesionales();
    if (name === "servicio") loadServicePlan();
  }

  // ── MI SERVICIO ──────────────────────────────────────────────────
  // What the customer contracted, as Hermes wrote it in the service_plan key
  // (src/service-plan.js). Unset or unreadable: the card keeps what every
  // site has and names no plan. Every string goes in through textContent.
  var BILLING_LABELS = { annual: "Pack anual", monthly: "Plan mensual" };

  function featureLine(text) {
    var p = document.createElement("p");
    p.className = "feature";
    p.textContent = "✓ " + text;
    return p;
  }

  function renderServicePlan(raw) {
    var plan = null;
    try {
      plan = raw ? JSON.parse(raw) : null;
    } catch {
      plan = null;
    }
    if (!plan || typeof plan !== "object") return;
    var list = document.getElementById("servicio-features");
    var period = document.getElementById("servicio-period");
    var lines = [];
    if (plan.website) lines.push("Tu web y este panel");
    (Array.isArray(plan.agents) ? plan.agents : []).forEach(function (agent) {
      if (agent && typeof agent.name === "string" && agent.name.trim()) {
        lines.push(agent.name.trim());
      }
    });
    if (lines.length) {
      list.replaceChildren.apply(list, lines.map(featureLine));
    }
    var label = BILLING_LABELS[plan.billing];
    period.textContent = label || "";
    period.hidden = !label;
  }

  function loadServicePlan() {
    fetch("/api/site/config", { headers: authHeaders() })
      .then(function (res) {
        return res.ok ? res.json() : null;
      })
      .then(function (cfg) {
        if (cfg) renderServicePlan(cfg.service_plan);
      })
      .catch(function () {});
  }

  navItems.forEach(function (btn) {
    btn.addEventListener("click", function () {
      showSection(btn.dataset.section);
      closeMobileMenu();
    });
  });

  document.querySelectorAll(".action-button").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var action = btn.dataset.action;
      if (action === "create-article") {
        showSection("blog");
        setTimeout(function () {
          document.getElementById("new-article-btn").click();
        }, 100);
      } else if (action === "edit-texts") showSection("chat");
      else if (action === "view-blog") showSection("blog");
    });
  });

  // ── INIT PANEL ───────────────────────────────────────────────────
  function initPanel() {
    var h = new Date().getHours();
    var greet =
      h < 12 ? "Buenos días" : h < 20 ? "Buenas tardes" : "Buenas noches";
    document.getElementById("greeting").textContent = greet;

    fetch("/api/setup/status")
      .then(function (r) {
        return r.json();
      })
      .then(function (d) {
        var name = d.company_name || "";
        if (name) {
          document.getElementById("company-name").textContent = name;
          document.getElementById("sidebar-company").textContent = name;
        }
      })
      .catch(function () {});

    refreshProfesionalesNav();

    fetch("/api/blog/posts")
      .then(function (r) {
        return r.json();
      })
      .then(function (d) {
        var published = (d.posts || []).filter(function (p) {
          return p.status === "published";
        }).length;
        document.getElementById("stat-posts").textContent = published;
      })
      .catch(function () {});

    loadNotices();
  }

  // ── NOTICES ──────────────────────────────────────────────────────
  // Notices BigLobster's automation leaves in the customer's panel ("your
  // chat assistant is live"...), on the overview until dismissed. An older or
  // broken server must never break the overview: any failure leaves the
  // container hidden. Everything here is untrusted text from the server, so
  // it is built with createElement and textContent only, never innerHTML.
  function buildNotice(notice) {
    var level = "info";
    if (notice && (notice.level === "success" || notice.level === "warning")) {
      level = notice.level;
    }
    var key = notice && typeof notice.key === "string" ? notice.key : "";

    var el = document.createElement("div");
    el.className = "panel-notice panel-notice--" + level;
    el.setAttribute("role", "status");

    var body = document.createElement("div");
    body.className = "panel-notice__body";

    var h4 = document.createElement("h4");
    h4.className = "panel-notice__title";
    h4.textContent = notice && typeof notice.title === "string" ? notice.title : "";
    body.appendChild(h4);

    var p = document.createElement("p");
    p.className = "panel-notice__text";
    p.textContent = notice && typeof notice.text === "string" ? notice.text : "";
    body.appendChild(p);

    if (
      notice &&
      typeof notice.link === "string" &&
      notice.link.indexOf("https://") === 0
    ) {
      var a = document.createElement("a");
      a.className = "panel-notice__link";
      a.href = notice.link;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = "Abrir";
      body.appendChild(a);
    }

    var dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.className = "panel-notice__dismiss";
    dismiss.setAttribute("aria-label", "Descartar aviso");
    dismiss.textContent = "×";
    dismiss.addEventListener("click", function () {
      fetch("/api/site/notices/" + encodeURIComponent(key) + "/dismiss", {
        method: "POST",
        headers: authHeaders(),
      })
        .then(function (r) {
          if (!r.ok) return;
          var container = el.parentNode;
          if (!container) return;
          container.removeChild(el);
          if (container.children.length === 0) container.hidden = true;
        })
        .catch(function () {});
    });

    el.appendChild(body);
    el.appendChild(dismiss);
    return el;
  }

  function loadNotices() {
    var container = document.getElementById("panel-notices");
    if (!container) return;
    fetch("/api/site/notices", { headers: authHeaders() })
      .then(function (r) {
        if (!r.ok) return null;
        return r.json();
      })
      .then(function (data) {
        if (!data) return;
        var notices = Array.isArray(data.notices) ? data.notices : [];
        container.textContent = "";
        for (var i = 0; i < notices.length; i++) {
          container.appendChild(buildNotice(notices[i]));
        }
        container.hidden = notices.length === 0;
      })
      .catch(function () {});
  }

  // ── CHAT ─────────────────────────────────────────────────────────
  var chatMessages = document.getElementById("chat-messages");
  var chatInput = document.getElementById("chat-input");
  var chatSend = document.getElementById("chat-send");

  function appendMessage(role, text) {
    var div = document.createElement("div");
    var roleClass = "agent-message";
    if (role === "user") roleClass = "user-message";
    if (role === "system") roleClass = "system-message";
    div.className = "chat-message " + roleClass;
    var p = document.createElement("p");
    p.textContent = text;
    div.appendChild(p);
    chatMessages.appendChild(div);
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  async function sendChat() {
    var msg = chatInput.value.trim();
    if (!msg) return;
    chatInput.value = "";
    chatSend.disabled = true;
    appendMessage("user", msg);
    try {
      var res = await fetch("/api/chat/send", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ message: msg }),
      });
      var data = await res.json();
      appendMessage("agent", data.reply || "Sin respuesta");

      if (data.proposal) renderProposal(data.proposal);
    } catch {
      appendMessage("agent", "Error de conexión. Intenta de nuevo.");
    }
    chatSend.disabled = false;
    chatInput.focus();
  }

  chatSend.addEventListener("click", sendChat);
  chatInput.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendChat();
    }
  });

  document.querySelectorAll(".suggestion-chip").forEach(function (chip) {
    chip.addEventListener("click", function () {
      chatInput.value = chip.dataset.prompt;
      chatInput.focus();
    });
  });

  // ── VISTA PREVIA DE LOS CAMBIOS DEL AGENTE ───────────────────────
  // El agente no escribe en el sitio: propone. Aqui el cliente ve el antes y
  // el despues de cada cambio y decide. Existe porque el 2026-12-17 el agente
  // sustituyo todo el texto de Servicios de un cliente por una sola frase.

  // Diff por lineas (LCS). Los textos de pagina son Markdown de unas decenas
  // de lineas; para algo mucho mayor se muestra el antes y el despues enteros.
  function lineDiff(before, after) {
    var a = before ? before.split("\n") : [];
    var b = after ? after.split("\n") : [];
    if (a.length * b.length > 250000) {
      return a
        .map(function (l) { return { op: "del", text: l }; })
        .concat(b.map(function (l) { return { op: "add", text: l }; }));
    }
    var n = a.length, m = b.length, i, j;
    var dp = [];
    for (i = 0; i <= n; i++) dp.push(new Array(m + 1).fill(0));
    for (i = n - 1; i >= 0; i--)
      for (j = m - 1; j >= 0; j--)
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    var out = [];
    i = 0; j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) { out.push({ op: "same", text: a[i] }); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ op: "del", text: a[i] }); i++; }
      else { out.push({ op: "add", text: b[j] }); j++; }
    }
    while (i < n) out.push({ op: "del", text: a[i++] });
    while (j < m) out.push({ op: "add", text: b[j++] });
    return out;
  }

  function prettyValue(key, value) {
    if (key !== "servicios_blocks" || !value) return value || "";
    try { return JSON.stringify(JSON.parse(value), null, 2); } catch (e) { return value; }
  }

  // Lineas iguales: se muestra una de contexto a cada lado y el resto se pliega.
  function renderDiff(key, before, after) {
    var box = document.createElement("div");
    box.className = "diff-box";
    var rows = lineDiff(prettyValue(key, before), prettyValue(key, after));
    var k = 0;
    while (k < rows.length) {
      if (rows[k].op !== "same") {
        var line = document.createElement("div");
        line.className = "diff-line diff-" + rows[k].op;
        line.textContent = (rows[k].op === "add" ? "+ " : "− ") + (rows[k].text || " ");
        box.appendChild(line);
        k++;
        continue;
      }
      var start = k;
      while (k < rows.length && rows[k].op === "same") k++;
      var run = rows.slice(start, k);
      var head = start === 0 ? 0 : 1;
      var tail = k === rows.length ? 0 : 1;
      if (run.length <= head + tail + 1) {
        run.forEach(function (r) { box.appendChild(sameLine(r.text)); });
      } else {
        run.slice(0, head).forEach(function (r) { box.appendChild(sameLine(r.text)); });
        var fold = document.createElement("div");
        fold.className = "diff-fold";
        fold.textContent = "… " + (run.length - head - tail) + " líneas sin cambios …";
        box.appendChild(fold);
        run.slice(run.length - tail).forEach(function (r) { box.appendChild(sameLine(r.text)); });
      }
    }
    if (!rows.length) {
      var empty = document.createElement("div");
      empty.className = "diff-fold";
      empty.textContent = "(vacío)";
      box.appendChild(empty);
    }
    return box;
  }

  function sameLine(text) {
    var line = document.createElement("div");
    line.className = "diff-line diff-same";
    line.textContent = "  " + (text || " ");
    return line;
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function renderProposal(proposal) {
    var card = el("div", "chat-message proposal-card");
    var inner = el("div", "proposal-inner");
    card.appendChild(inner);
    inner.appendChild(el("p", "proposal-title", "Vista previa: aún no se ha cambiado nada"));

    (proposal.changes || []).forEach(function (change) {
      var item = el("div", "proposal-change");
      item.appendChild(el("h4", null, change.label || change.key));
      if (change.warning === "replaces_most") {
        item.appendChild(
          el(
            "p",
            "proposal-warning",
            "⚠️ Este cambio sustituye la sección entera y borra más de la mitad del texto actual. Revísalo con cuidado.",
          ),
        );
      }
      (change.notes || []).forEach(function (note) {
        // Lo que el cambio quita y no aparece en lo que pediste va en ambar:
        // es justo lo que hay que mirar antes de pulsar Aplicar.
        item.appendChild(
          el(
            "p",
            note.unrequested ? "proposal-warning" : "proposal-note",
            (note.unrequested ? "⚠️ " : "") + note.text + (note.unrequested ? " No lo mencionaste en tu mensaje." : ""),
          ),
        );
      });
      item.appendChild(renderDiff(change.key, change.before, change.after));
      inner.appendChild(item);
    });
    (proposal.articles || []).forEach(function (article) {
      var item = el("div", "proposal-change");
      item.appendChild(
        el("h4", null, article.status === "published" ? "Nuevo artículo (se publicará)" : "Nuevo artículo (borrador)"),
      );
      item.appendChild(el("p", "proposal-article-title", article.title));
      if (article.excerpt) item.appendChild(el("p", "proposal-article-excerpt", article.excerpt));
      inner.appendChild(item);
    });

    var actions = el("div", "proposal-actions");
    var apply = el("button", "btn-primary-sm", "Aplicar");
    var discard = el("button", "btn-ghost-sm", "Descartar");
    var status = el("span", "proposal-status");
    actions.appendChild(apply);
    actions.appendChild(discard);
    actions.appendChild(status);
    inner.appendChild(actions);
    chatMessages.appendChild(card);
    chatMessages.scrollTop = chatMessages.scrollHeight;

    function settle(text) {
      apply.remove();
      discard.remove();
      status.textContent = text;
    }

    apply.addEventListener("click", async function () {
      apply.disabled = true;
      discard.disabled = true;
      status.textContent = "Aplicando…";
      try {
        var res = await fetch("/api/chat/proposals/" + proposal.id + "/apply", {
          method: "POST",
          headers: authHeaders(),
        });
        var data = await res.json();
        if (!res.ok || !data.success) {
          settle("");
          appendMessage("agent", data.error || "No se pudieron aplicar los cambios.");
          return;
        }
        settle("Aplicado");
        afterApplied(data);
      } catch (e) {
        apply.disabled = false;
        discard.disabled = false;
        status.textContent = "Error de conexión. Intenta de nuevo.";
      }
    });

    discard.addEventListener("click", async function () {
      discard.disabled = true;
      apply.disabled = true;
      try {
        await fetch("/api/chat/proposals/" + proposal.id + "/discard", {
          method: "POST",
          headers: authHeaders(),
        });
      } catch (e) {}
      settle("Descartado: no se ha cambiado nada.");
    });
  }

  function afterApplied(data) {
    var lines = [];
    if (data.keys && data.keys.length)
      lines.push("✓ Cambios aplicados. Se verán en tu web en cuanto termine de regenerarse (unos segundos).");
    if (data.articles && data.articles.length)
      lines.push("✓ Artículo creado. Puedes revisarlo en la sección Blog.");
    if (data.message) lines.push(data.message);
    var div = el("div", "chat-message system-message");
    div.appendChild(el("p", null, lines.join("\n")));
    if (data.batch) {
      var undo = el("button", "btn-ghost-sm proposal-undo", "Deshacer");
      undo.addEventListener("click", async function () {
        undo.disabled = true;
        var res = await fetch("/api/site/texts/revert", {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({ batch: data.batch }),
        });
        var out = await res.json().catch(function () { return {}; });
        if (res.ok && out.success) {
          undo.remove();
          appendMessage("system", "↩︎ Cambios deshechos. Tu web vuelve a estar como antes.");
          refreshAfterContentChange();
        } else {
          undo.disabled = false;
          appendMessage("agent", out.error || "No se pudo deshacer.");
        }
      });
      div.appendChild(undo);
    }
    chatMessages.appendChild(div);
    chatMessages.scrollTop = chatMessages.scrollHeight;
    refreshAfterContentChange();
    if (data.articles && data.articles.length && document.querySelector('[data-section="blog"]')?.classList.contains("active")) {
      loadArticles();
    }
  }

  function refreshAfterContentChange() {
    if (document.querySelector('[data-section="misite"]')?.classList.contains("active")) {
      initMiSite();
    }
  }

  // ── HISTORIAL DE CAMBIOS DE LAS PAGINAS ──────────────────────────
  // Cada escritura de un texto de pagina guarda antes el valor que reemplaza
  // (config_revisions). Restaurar es otra escritura, asi que tambien se deshace.
  function contentAuthor(author, batch) {
    if (!author) return "Autor no registrado";
    if (author === "panel") return "Edición manual desde el panel";
    if (author === "revert") return "Restauración";
    if (author === "translation") return "Traducción automática";
    if (author === "agente") return "Agente de marketing";
    return "Agente: " + author;
  }

  function loadContentHistory() {
    var list = document.getElementById("content-history-list");
    if (!list) return;
    list.textContent = "Cargando…";
    fetch("/api/site/texts/history", { headers: authHeaders() })
      .then(function (r) {
        // Un error no puede parecer un historial vacio: es la red de seguridad.
        if (!r.ok) throw new Error("http " + r.status);
        return r.json();
      })
      .then(function (data) {
        var revisions = data.revisions || [];
        list.textContent = "";
        if (!revisions.length) {
          list.appendChild(
            el("p", "article-history-hint", "Todavía no hay cambios guardados. Aparecerán aquí a partir del próximo cambio de un texto."),
          );
          return;
        }
        revisions.forEach(function (rev) {
          var row = el("div", "article-row");
          var info = el("div", "article-row-info");
          info.appendChild(el("span", "article-row-title", rev.label || rev.key));
          info.appendChild(
            el(
              "span",
              "article-history-meta",
              historyWhen(rev.created_at) + " · " + contentAuthor(rev.author) + " · antes decía: " + (rev.preview || "(vacío)"),
            ),
          );
          row.appendChild(info);
          var actions = el("div", "article-row-actions");
          var view = el("button", "btn-ghost-sm", "Ver");
          var restore = el("button", "btn-ghost-sm", "Restaurar");
          actions.appendChild(view);
          actions.appendChild(restore);
          row.appendChild(actions);
          list.appendChild(row);

          view.addEventListener("click", async function () {
            var next = row.nextElementSibling;
            if (next && next.classList.contains("content-history-diff")) {
              next.remove();
              return;
            }
            var res = await fetch("/api/site/texts/revisions/" + rev.id, { headers: authHeaders() });
            var full = await res.json();
            var wrap = el("div", "content-history-diff");
            wrap.appendChild(el("p", "article-history-hint", "Lo que cambiaría al restaurar (− el texto actual, + esta versión):"));
            wrap.appendChild(renderDiff(full.key, full.current || "", full.value || ""));
            row.after(wrap);
          });

          restore.addEventListener("click", async function () {
            if (!confirm("Se va a dejar «" + (rev.label || rev.key) + "» como estaba en esa fecha. El texto actual se guarda también, así que podrás volver a él.")) return;
            restore.disabled = true;
            var res = await fetch("/api/site/texts/revert", {
              method: "POST",
              headers: authHeaders(),
              body: JSON.stringify({ revision_id: rev.id }),
            });
            var out = await res.json().catch(function () { return {}; });
            restore.disabled = false;
            if (res.ok && out.success) {
              initMiSite();
            } else {
              alert(out.error || "No se pudo restaurar");
            }
          });
        });
      })
      .catch(function () {
        list.textContent = "No se pudo cargar el historial. Vuelve a entrar en el panel e inténtalo de nuevo.";
      });
  }

  var contentHistoryRefresh = document.getElementById("content-history-refresh");
  if (contentHistoryRefresh) contentHistoryRefresh.addEventListener("click", loadContentHistory);

  // ── BLOG ─────────────────────────────────────────────────────────
  var articleFormWrap = document.getElementById("article-form-wrap");
  var articleForm = document.getElementById("article-form");
  var blogPosts = [];

  function syncBlogLangFields() {
    var wrap = document.getElementById("article-lang-fields");
    if (!wrap) return;
    var multi = isMultiLang(siteConfig);
    wrap.hidden = !multi;
    if (!multi) return;
    // Ensure the lang select has the enabled languages.
    var langSelect = document.getElementById("article-lang-select");
    if (langSelect) {
      var current = langSelect.value;
      var enabled = getEnabledLangsOrdered(siteConfig);
      langSelect.innerHTML = "";
      enabled.forEach(function (code) {
        var opt = document.createElement("option");
        opt.value = code;
        opt.textContent = langLabel(code, siteConfig);
        langSelect.appendChild(opt);
      });
      if (current && enabled.indexOf(current) !== -1) {
        langSelect.value = current;
      } else {
        langSelect.value = normalizeDefaultLang(siteConfig);
      }
    }
  }

  function refreshBlogTranslationOptions(currentPostId) {
    var select = document.getElementById("article-translation-of-select");
    if (!select) return;
    var keep = select.value;
    select.innerHTML = "";
    var noneOpt = document.createElement("option");
    noneOpt.value = "";
    noneOpt.textContent = "— Ninguno (original) —";
    select.appendChild(noneOpt);

    var originals = (blogPosts || []).filter(function (p) {
      return !p.translation_of && String(p.id) !== String(currentPostId || "");
    });
    originals.forEach(function (p) {
      var opt = document.createElement("option");
      opt.value = String(p.id);
      var code = p.lang || normalizeDefaultLang(siteConfig);
      opt.textContent = (p.title || "(sin título)") + " (" + code + ")";
      select.appendChild(opt);
    });
    // Restore selection if still present.
    if (keep && select.querySelector('option[value="' + CSS.escape(keep) + '"]')) {
      select.value = keep;
    }
  }

  function fillArticleLangFields(post) {
    if (!isMultiLang(siteConfig)) return;
    syncBlogLangFields();
    refreshBlogTranslationOptions(post ? post.id : null);
    var langSelect = document.getElementById("article-lang-select");
    var transSelect = document.getElementById("article-translation-of-select");
    var def = normalizeDefaultLang(siteConfig);
    if (langSelect) {
      var lang = (post && post.lang) ? post.lang : def;
      if (getEnabledLangsOrdered(siteConfig).indexOf(lang) === -1) lang = def;
      langSelect.value = lang;
    }
    if (transSelect) {
      var trans = (post && post.translation_of) ? String(post.translation_of) : "";
      // Only set if the option exists; otherwise leave as none.
      if (trans && transSelect.querySelector('option[value="' + CSS.escape(trans) + '"]')) {
        transSelect.value = trans;
      } else {
        transSelect.value = "";
      }
    }
  }

  document
    .getElementById("new-article-btn")
    .addEventListener("click", function () {
      document.getElementById("article-edit-id").value = "";
      document.getElementById("article-title-input").value = "";
      document.getElementById("article-content-input").value = "";
      document.getElementById("article-cta-url-input").value = "";
      document.getElementById("article-cta-label-input").value = "";
      document.getElementById("article-status-select").value = "draft";
      document.getElementById("article-form-title").textContent =
        "Nuevo artículo";
      fillArticleLangFields(null);
      var msgEl = document.getElementById("article-form-msg");
      if (msgEl) msgEl.hidden = true;
      articleFormWrap.hidden = false;
    });
  document
    .getElementById("article-form-close")
    .addEventListener("click", function () {
      articleFormWrap.hidden = true;
    });
  document
    .getElementById("article-form-cancel")
    .addEventListener("click", function () {
      articleFormWrap.hidden = true;
    });

  articleForm.addEventListener("submit", async function (e) {
    e.preventDefault();
    var id = document.getElementById("article-edit-id").value;
    var body = {
      title: document.getElementById("article-title-input").value.trim(),
      content: document.getElementById("article-content-input").value.trim(),
      cta_url: document.getElementById("article-cta-url-input").value.trim(),
      cta_label: document
        .getElementById("article-cta-label-input")
        .value.trim(),
      status: document.getElementById("article-status-select").value,
      // Stamped so the history can tell the client's own edits apart from an
      // agent's. Without it every hand edit reads the same as a row an agent
      // never labelled, and the column stops being worth reading.
      author: "panel",
    };
    if (isMultiLang(siteConfig)) {
      var langSelect = document.getElementById("article-lang-select");
      var transSelect = document.getElementById("article-translation-of-select");
      var selectedLang = langSelect ? langSelect.value : normalizeDefaultLang(siteConfig);
      var defLang = normalizeDefaultLang(siteConfig);
      body.lang = (selectedLang === defLang) ? "" : selectedLang;
      var transVal = transSelect ? transSelect.value : "";
      body.translation_of = transVal ? Number(transVal) : null;
    }
    var url = id ? "/api/blog/posts/" + id : "/api/blog/posts";
    var method = id ? "PUT" : "POST";
    var msgEl = document.getElementById("article-form-msg");
    try {
      var res = await fetch(url, {
        method: method,
        headers: authHeaders(),
        body: JSON.stringify(body),
      });
      var data = await res.json();
      if (data.success || data.id) {
        articleFormWrap.hidden = true;
        loadArticles();
        document.getElementById("stat-posts").textContent = "…";
        fetch("/api/blog/posts")
          .then(function (r) {
            return r.json();
          })
          .then(function (d) {
            var published = (d.posts || []).filter(function (p) {
              return p.status === "published";
            }).length;
            document.getElementById("stat-posts").textContent = published;
          })
          .catch(function () {});
      } else {
        msgEl.textContent = data.error || "Error al guardar";
        msgEl.hidden = false;
      }
    } catch {
      msgEl.textContent = "Error de conexión";
      msgEl.hidden = false;
    }
  });

  function loadArticles() {
    var postsPromise = fetch("/api/blog/posts", {
      headers: { Authorization: "Bearer " + token, "x-panel-token": token },
    }).then(function (r) {
      return r.json();
    });

    var configPromise = (siteConfig && siteConfig._loaded)
      ? Promise.resolve(siteConfig)
      : fetch("/api/site/config", { headers: authHeaders() })
          .then(function (r) { return r.json(); })
          .then(function (cfg) {
            if (!siteConfig._loaded) {
              siteConfig = cfg;
              siteConfig._loaded = true;
            }
            return siteConfig;
          })
          .catch(function () { return siteConfig; });

    Promise.all([postsPromise, configPromise])
      .then(function (results) {
        var data = results[0];
        var list = document.getElementById("articles-list");
        var posts = data.posts || [];
        blogPosts = posts;
        if (!posts.length) {
          list.innerHTML =
            '<p style="color:var(--text-muted);padding:2rem 0">Aún no tienes artículos.</p>';
          return;
        }
        var multi = isMultiLang(siteConfig);
        list.innerHTML = posts
          .map(function (p) {
            var badge =
              p.status === "published"
                ? '<span style="background:#dcfce7;color:#166534;padding:2px 8px;border-radius:20px;font-size:0.75rem;font-weight:600">Publicado</span>'
                : '<span style="background:#f3f4f6;color:#6b7280;padding:2px 8px;border-radius:20px;font-size:0.75rem;font-weight:600">Borrador</span>';
            var langBadge = "";
            if (multi) {
              var code = p.lang || normalizeDefaultLang(siteConfig);
              langBadge = '<span class="lang-badge">' + escapeHtml(code) + "</span>";
            }
            var hidden = Boolean(p.google_noindex);
            var googleBadge = hidden
              ? '<span style="background:#fef3c7;color:#92400e;padding:2px 8px;border-radius:20px;font-size:0.75rem;font-weight:600">Oculto a Google</span>'
              : "";
            return (
              '<div class="article-row"><div class="article-row-info"><span class="article-row-title">' +
              escapeHtml(p.title) +
              "</span>" +
              langBadge +
              badge +
              googleBadge +
              '</div><div class="article-row-actions"><button class="btn-ghost-sm" data-edit="' +
              p.id +
              '">Editar</button><button class="btn-ghost-sm" data-history="' +
              p.id +
              '">Historial</button><button class="btn-ghost-sm" data-google="' +
              p.id +
              '">' +
              (hidden ? "Mostrar en Google" : "Ocultar a Google") +
              '</button><button class="btn-ghost-sm btn-danger" data-delete="' +
              p.id +
              '">Eliminar</button></div></div>'
            );
          })
          .join("");
        list.querySelectorAll("[data-edit]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            var post = posts.find(function (p) {
              return p.id == btn.dataset.edit;
            });
            if (!post) return;
            document.getElementById("article-edit-id").value = post.id;
            document.getElementById("article-title-input").value = post.title;
            document.getElementById("article-content-input").value =
              post.content;
            document.getElementById("article-cta-url-input").value =
              post.cta_url || "";
            document.getElementById("article-cta-label-input").value =
              post.cta_label || "";
            document.getElementById("article-status-select").value =
              post.status;
            document.getElementById("article-form-title").textContent =
              "Editar artículo";
            fillArticleLangFields(post);
            var msgEl = document.getElementById("article-form-msg");
            if (msgEl) msgEl.hidden = true;
            articleFormWrap.hidden = false;
          });
        });
        list.querySelectorAll("[data-history]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            var post = posts.find(function (p) {
              return p.id == btn.dataset.history;
            });
            loadHistory(btn.dataset.history, post ? post.title : "");
          });
        });
        list.querySelectorAll("[data-google]").forEach(function (btn) {
          btn.addEventListener("click", async function () {
            var post = posts.find(function (p) {
              return p.id == btn.dataset.google;
            });
            if (!post) return;
            var hide = !post.google_noindex;
            if (
              hide &&
              !confirm(
                "El artículo seguirá en tu web y en tu blog, pero Google dejará de mostrarlo, también en sus traducciones. Puede tardar unas semanas. ¿Ocultarlo a Google?",
              )
            )
              return;
            btn.disabled = true;
            try {
              var res = await fetch("/api/blog/posts/" + post.id, {
                method: "PUT",
                headers: authHeaders(),
                body: JSON.stringify({ google_noindex: hide, author: "panel" }),
              });
              if (!res.ok) throw new Error("http " + res.status);
              loadArticles();
            } catch {
              btn.disabled = false;
              alert("No se pudo guardar el cambio. Inténtalo de nuevo.");
            }
          });
        });
        list.querySelectorAll("[data-delete]").forEach(function (btn) {
          btn.addEventListener("click", async function () {
            if (!confirm("¿Eliminar este artículo?")) return;
            await fetch("/api/blog/posts/" + btn.dataset.delete, {
              method: "DELETE",
              headers: authHeaders(),
            });
            loadArticles();
          });
        });
      })
      .catch(function () {});
  }

  // ── HISTORIAL DE VERSIONES ───────────────────────────────────────
  // Existe porque los agentes de contenido editan articulos ya publicados
  // sin pedir permiso cada vez. Eso solo es defendible si el cliente puede
  // deshacerlo desde aqui, sin llamar a nadie y sin tocar la API.
  var historyWrap = document.getElementById("article-history-wrap");
  var historyList = document.getElementById("article-history-list");
  var historyTitle = document.getElementById("article-history-title");
  var historyClose = document.getElementById("article-history-close");

  if (historyClose) {
    historyClose.addEventListener("click", function () {
      historyWrap.hidden = true;
    });
  }

  // Quien hizo la edicion que reemplazo a esta version. Lo manda el que
  // escribe, asi que es una etiqueta para orientarse, no una identidad
  // verificada -- todos los agentes entran con la misma contrasena de panel.
  function historyAuthor(author) {
    // Nothing is asserted that is not known: a row with no author is a legacy
    // row or a caller that did not label itself, and saying "manual" there
    // would put the blame for an agent's edit on the client.
    if (!author) return "Autor no registrado";
    if (author === "panel") return "Edicion manual desde el panel";
    if (author === "revert") return "Restauracion anterior";
    if (author === "article_edit") return "Propuesta aprobada";
    return "Agente: " + author;
  }

  function historyWhen(iso) {
    if (!iso) return "";
    var d = new Date(iso.replace(" ", "T") + "Z");
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString();
  }

  function loadHistory(postId, postTitle) {
    historyTitle.textContent = postTitle
      ? "Historial: " + postTitle
      : "Historial de versiones";
    historyList.innerHTML = '<p style="color:var(--text-muted)">Cargando…</p>';
    historyWrap.hidden = false;
    historyWrap.scrollIntoView({ behavior: "smooth", block: "nearest" });

    fetch("/api/blog/posts/" + postId + "/revisions", { headers: authHeaders() })
      .then(function (r) {
        // A failed request must NOT fall through to the empty-state message.
        // "data.revisions || []" on a 401 body renders "no hay versiones
        // anteriores", which tells the client their history is empty when it
        // is really unreachable -- the one wrong answer to give about a
        // safety net.
        if (!r.ok) throw new Error("http " + r.status);
        return r.json();
      })
      .then(function (data) {
        var revisions = data.revisions || [];
        if (!revisions.length) {
          historyList.innerHTML =
            '<p style="color:var(--text-muted)">Este articulo no se ha editado desde que se creo, asi que todavia no hay versiones anteriores.</p>';
          return;
        }
        historyList.innerHTML = revisions
          .map(function (rev) {
            return (
              '<div class="article-row"><div class="article-row-info">' +
              '<span class="article-row-title">' +
              escapeHtml(rev.title || "(sin titulo)") +
              "</span>" +
              '<span class="article-history-meta">' +
              escapeHtml(historyWhen(rev.created_at)) +
              " · " +
              escapeHtml(historyAuthor(rev.author)) +
              "</span>" +
              '</div><div class="article-row-actions">' +
              '<button class="btn-ghost-sm" data-preview="' +
              rev.id +
              '">Ver</button>' +
              '<button class="btn-ghost-sm" data-restore="' +
              rev.id +
              '" data-post="' +
              postId +
              '">Restaurar</button>' +
              "</div></div>"
            );
          })
          .join("");

        historyList.querySelectorAll("[data-preview]").forEach(function (btn) {
          btn.addEventListener("click", async function () {
            var res = await fetch("/api/blog/revisions/" + btn.dataset.preview, {
              headers: authHeaders(),
            });
            var rev = await res.json();
            var box = document.createElement("div");
            box.className = "article-history-preview";
            box.textContent = rev.content || "";
            var existing = btn.closest(".article-row").nextElementSibling;
            if (existing && existing.className === "article-history-preview") {
              existing.remove();
              return;
            }
            btn.closest(".article-row").after(box);
          });
        });

        historyList.querySelectorAll("[data-restore]").forEach(function (btn) {
          btn.addEventListener("click", async function () {
            if (
              !confirm(
                "Se va a dejar el articulo como estaba en esa fecha. La version actual se guarda tambien, asi que podras volver a ella.",
              )
            )
              return;
            btn.disabled = true;
            var res = await fetch(
              "/api/blog/posts/" + btn.dataset.post + "/revert",
              {
                method: "POST",
                headers: authHeaders(),
                body: JSON.stringify({ revision_id: Number(btn.dataset.restore) }),
              },
            );
            var data = await res.json();
            btn.disabled = false;
            if (data.success) {
              loadArticles();
              loadHistory(btn.dataset.post, data.title || "");
            } else {
              alert(data.error || "No se pudo restaurar");
            }
          });
        });
      })
      .catch(function () {
        historyList.innerHTML =
          '<p style="color:var(--text-muted)">No se pudo cargar el historial. Vuelve a entrar en el panel e intentalo de nuevo.</p>';
      });
  }

  function loadMessages() {
    fetch("/api/contact", {
      headers: { Authorization: "Bearer " + token, "x-panel-token": token },
    })
      .then(function (r) {
        return r.json();
      })
      .then(function (data) {
        var list = document.getElementById("messages-list");
        var messages = data.messages || [];
        if (!messages.length) {
          list.innerHTML =
            '<p style="color:var(--text-muted);padding:2rem 0">Todavía no hay mensajes.</p>';
          return;
        }
        list.innerHTML = messages
          .map(function (m) {
            return (
              '<article class="message-card"><div class="message-card-header"><span class="message-card-name">' +
              escapeHtml(m.name) +
              '</span><span class="message-card-email">' +
              escapeHtml(m.email) +
              '</span><span class="message-card-date">' +
              new Date(m.created_at).toLocaleString("es-ES") +
              '</span><button class="btn-ghost-sm btn-danger" data-delete-message="' +
              m.id +
              '">Borrar</button></div><div class="message-card-body">' +
              escapeHtml(m.message) +
              "</div></article>"
            );
          })
          .join("");
        // Lets the business honour an erasure request (RGPD art. 17) from
        // here; messages are otherwise deleted after the period the privacy
        // policy states (src/privacy/retention.js).
        list.querySelectorAll("[data-delete-message]").forEach(function (btn) {
          btn.addEventListener("click", async function () {
            if (!confirm("¿Borrar este mensaje? No se puede deshacer.")) return;
            var res = await fetch("/api/contact/" + btn.dataset.deleteMessage, {
              method: "DELETE",
              headers: authHeaders(),
            });
            if (!res.ok) alert("No se pudo borrar el mensaje");
            loadMessages();
          });
        });
      })
      .catch(function () {
        var list = document.getElementById("messages-list");
        if (list) {
          list.innerHTML =
            '<p style="color:var(--text-muted);padding:2rem 0">No se pudieron cargar los mensajes.</p>';
        }
      });
  }

  // ── MESSAGES: FORMULARIO / WHATSAPP TABS ────────────────────────────
  var messagesTabsInitialized = false;
  function initMessagesTabs() {
    if (messagesTabsInitialized) return;
    messagesTabsInitialized = true;
    document.querySelectorAll(".messages-tabs .misite-tab").forEach(function (tab) {
      tab.addEventListener("click", function () {
        document.querySelectorAll(".messages-tabs .misite-tab").forEach(function (t) {
          t.classList.remove("active");
        });
        tab.classList.add("active");
        var formTab = document.getElementById("messages-tab-formulario");
        var waTab = document.getElementById("messages-tab-whatsapp");
        var showWhatsapp = tab.dataset.messagesTab === "whatsapp";
        formTab.style.display = showWhatsapp ? "none" : "block";
        waTab.style.display = showWhatsapp ? "block" : "none";
        if (showWhatsapp) {
          initWhatsapp();
          startConvPolling();
        } else {
          stopConvPolling();
        }
      });
    });
  }

  // ── WHATSAPP INBOX (Chatwoot-backed) ─────────────────────────────
  var whatsappInitialized = false;
  var currentFilter = "needs_attention";
  var currentConversationId = null;
  var convPollTimer = null;
  var CONV_POLL_MS = 12000;

  var FILTER_LABELS = {
    needs_attention: "Necesita atención",
    bot: "Bot",
    human: "Humano",
    resolved: "Resuelta",
  };

  function convFetch(path, opts) {
    opts = opts || {};
    opts.headers = authHeaders();
    return fetch("/api/conversations" + path, opts).then(function (r) {
      return r.json().then(function (data) {
        return { ok: r.ok, status: r.status, data: data };
      });
    });
  }

  function initWhatsapp() {
    if (whatsappInitialized) return;
    whatsappInitialized = true;

    document.querySelectorAll(".conv-filter").forEach(function (btn) {
      btn.addEventListener("click", function () {
        document.querySelectorAll(".conv-filter").forEach(function (b) {
          b.classList.remove("active");
        });
        btn.classList.add("active");
        currentFilter = btn.dataset.filter;
        closeConvDetail();
        loadConversations();
      });
    });

    document.getElementById("conv-back-btn").addEventListener("click", closeConvDetail);

    loadConversations();
    refreshUnreadBadge();
  }

  function startConvPolling() {
    stopConvPolling();
    convPollTimer = setInterval(function () {
      if (currentConversationId) {
        openConversation(currentConversationId, { silent: true });
      } else {
        loadConversations({ silent: true });
      }
      refreshUnreadBadge();
    }, CONV_POLL_MS);
  }

  function stopConvPolling() {
    if (convPollTimer) {
      clearInterval(convPollTimer);
      convPollTimer = null;
    }
  }

  function refreshUnreadBadge() {
    convFetch("?filter=needs_attention").then(function (res) {
      var badge = document.getElementById("messages-unread-badge");
      if (!badge) return;
      if (!res.ok) {
        badge.hidden = true;
        return;
      }
      var count = (res.data.conversations || []).length;
      if (count > 0) {
        badge.textContent = String(count);
        badge.hidden = false;
      } else {
        badge.hidden = true;
      }
    });
  }

  function closeConvDetail() {
    currentConversationId = null;
    document.getElementById("conv-detail").hidden = true;
    document.getElementById("conv-list").hidden = false;
  }

  function loadConversations(opts) {
    opts = opts || {};
    var list = document.getElementById("conv-list");
    var unavailable = document.getElementById("conv-unavailable");
    convFetch("?filter=" + encodeURIComponent(currentFilter)).then(function (res) {
      if (res.status === 404) {
        unavailable.hidden = false;
        list.innerHTML = "";
        return;
      }
      unavailable.hidden = true;
      if (!res.ok) {
        if (!opts.silent) {
          list.innerHTML =
            '<p style="color:var(--text-muted);padding:2rem 0">No se pudieron cargar las conversaciones.</p>';
        }
        return;
      }
      renderConvList(res.data.conversations || []);
    });
  }

  function renderConvList(conversations) {
    var list = document.getElementById("conv-list");
    list.innerHTML = "";
    if (!conversations.length) {
      var empty = document.createElement("p");
      empty.style.color = "var(--text-muted)";
      empty.style.padding = "2rem 0";
      empty.textContent = "No hay conversaciones en " + FILTER_LABELS[currentFilter] + ".";
      list.appendChild(empty);
      return;
    }
    conversations.forEach(function (c) {
      var item = document.createElement("article");
      item.className = "conv-item";

      var header = document.createElement("div");
      header.className = "conv-item-header";

      var name = document.createElement("span");
      name.className = "conv-item-name";
      name.textContent = c.visitorName || "Visitante";
      header.appendChild(name);

      var phone = document.createElement("span");
      phone.className = "conv-item-phone";
      phone.textContent = c.visitorPhone;
      header.appendChild(phone);

      if (c.unreadCount > 0) {
        var badge = document.createElement("span");
        badge.className = "conv-item-badge";
        badge.textContent = c.unreadCount;
        header.appendChild(badge);
      }

      item.appendChild(header);

      if (c.leadNeed) {
        var need = document.createElement("p");
        need.className = "conv-item-need";
        need.textContent = c.leadNeed;
        item.appendChild(need);
      }

      if (c.escalationReason) {
        var reason = document.createElement("p");
        reason.className = "conv-item-reason";
        reason.textContent = "Motivo: " + c.escalationReason;
        item.appendChild(reason);
      }

      item.addEventListener("click", function () {
        openConversation(c.id);
      });
      list.appendChild(item);
    });
  }

  function openConversation(id, opts) {
    opts = opts || {};
    currentConversationId = id;
    if (!opts.silent) {
      document.getElementById("conv-list").hidden = true;
      document.getElementById("conv-detail").hidden = false;
    }
    convFetch("/" + id).then(function (res) {
      if (!res.ok) {
        if (!opts.silent) closeConvDetail();
        return;
      }
      renderConvDetail(res.data);
    });
  }

  function renderConvDetail(c) {
    var body = document.getElementById("conv-detail-body");
    body.innerHTML = "";

    var header = document.createElement("div");
    header.className = "conv-detail-header";
    var title = document.createElement("h3");
    title.textContent = (c.visitorName || "Visitante") + " · " + c.visitorPhone;
    header.appendChild(title);
    var status = document.createElement("span");
    status.className = "conv-status conv-status-" + c.status;
    status.textContent = c.status === "pending" ? "Bot" : c.status === "open" ? "Humano" : "Resuelta";
    header.appendChild(status);
    body.appendChild(header);

    if (c.leadName || c.leadEmail || c.leadNeed || c.escalationReason) {
      var lead = document.createElement("div");
      lead.className = "conv-lead-card";
      [
        ["Nombre", c.leadName],
        ["Email", c.leadEmail],
        ["Necesidad", c.leadNeed],
        ["Motivo de escalado", c.escalationReason],
      ].forEach(function (pair) {
        if (!pair[1]) return;
        var row = document.createElement("p");
        var label = document.createElement("strong");
        label.textContent = pair[0] + ": ";
        row.appendChild(label);
        row.appendChild(document.createTextNode(pair[1]));
        lead.appendChild(row);
      });
      body.appendChild(lead);
    }

    var actions = document.createElement("div");
    actions.className = "conv-actions";
    if (c.status === "pending") {
      actions.appendChild(makeActionButton("Tomar control", function () {
        convAction(c.id, "takeover");
      }));
    }
    if (c.status === "open") {
      actions.appendChild(makeActionButton("Devolver al bot", function () {
        convAction(c.id, "release");
      }));
      actions.appendChild(makeActionButton("Resolver", function () {
        convAction(c.id, "resolve");
      }));
    }
    if (c.status !== "resolved") {
      body.appendChild(actions);
    }

    var transcript = document.createElement("div");
    transcript.className = "conv-transcript";
    (c.messages || []).forEach(function (m) {
      var bubble = document.createElement("div");
      bubble.className = "conv-bubble conv-bubble-" + m.direction;
      var text = document.createElement("p");
      text.textContent = m.content;
      bubble.appendChild(text);
      var meta = document.createElement("span");
      meta.className = "conv-bubble-meta";
      var when = m.createdAt ? new Date(m.createdAt).toLocaleString("es-ES") : "";
      meta.textContent = m.direction === "out" && m.status ? when + " · " + m.status : when;
      bubble.appendChild(meta);
      transcript.appendChild(bubble);
    });
    body.appendChild(transcript);

    var composerWrap = document.createElement("div");
    composerWrap.className = "conv-composer";
    if (c.status === "open" && c.window && c.window.withinWindow) {
      var textarea = document.createElement("textarea");
      textarea.placeholder = "Escribe una respuesta…";
      textarea.rows = 2;
      var sendBtn = makeActionButton("Enviar", function () {
        var content = textarea.value.trim();
        if (!content) return;
        sendBtn.disabled = true;
        convFetch("/" + c.id + "/messages", {
          method: "POST",
          body: JSON.stringify({ content: content }),
        }).then(function (res) {
          sendBtn.disabled = false;
          if (res.ok) {
            textarea.value = "";
            openConversation(c.id);
          } else {
            alert(res.data.message || "No se pudo enviar el mensaje");
          }
        });
      });
      composerWrap.appendChild(textarea);
      composerWrap.appendChild(sendBtn);
    } else if (c.status === "open") {
      var lapsed = document.createElement("p");
      lapsed.className = "conv-window-lapsed";
      lapsed.textContent =
        "Han pasado más de 24 horas desde el último mensaje del cliente. WhatsApp no permite responder libremente; espera a que el cliente escriba de nuevo.";
      composerWrap.appendChild(lapsed);
    } else {
      var info = document.createElement("p");
      info.className = "conv-window-lapsed";
      info.textContent =
        c.status === "pending"
          ? "El bot está gestionando esta conversación. Toma el control para poder responder."
          : "Conversación resuelta.";
      composerWrap.appendChild(info);
    }
    body.appendChild(composerWrap);
  }

  function makeActionButton(label, onClick) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "site-btn";
    btn.textContent = label;
    btn.addEventListener("click", onClick);
    return btn;
  }

  function convAction(id, action) {
    convFetch("/" + id + "/" + action, { method: "POST" }).then(function (res) {
      if (res.ok) {
        openConversation(id);
        loadConversations({ silent: true });
      } else {
        alert(res.data.message || "No se pudo completar la acción");
      }
    });
  }

  // ── MI SITIO WEB ─────────────────────────────────────────────────
  var siteConfig = {};
  var activePage = "index";
  var miSiteInitialized = false;
  // i18n: content-language editing (panel UI stays in Spanish)
  var activeContentLang = ""; // "" = default language
  var langFetchToken = 0;
  var langConfigCache = {}; // { [lang]: configObject } separate from siteConfig
  var LANG_NAMES = { es: "Español", de: "Deutsch", en: "English", fr: "Français" };
  var LANG_ORDER = ["es", "de", "en", "fr"];

  function normalizeDefaultLang(cfg) {
    return (cfg && cfg.default_language) ? String(cfg.default_language) : "es";
  }

  function getSiteLangs(cfg) {
    var raw = (cfg && cfg.site_languages) ? String(cfg.site_languages) : "";
    var parts = raw.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
    var out = [];
    parts.forEach(function (code) {
      if (LANG_ORDER.indexOf(code) !== -1 && out.indexOf(code) === -1) out.push(code);
    });
    return out;
  }

  function isMultiLang(cfg) {
    return getSiteLangs(cfg).length > 1;
  }

  function getEnabledLangsOrdered(cfg) {
    var langs = getSiteLangs(cfg);
    var def = normalizeDefaultLang(cfg);
    if (langs.length === 0) return [def];
    var rest = LANG_ORDER.filter(function (c) { return langs.indexOf(c) !== -1 && c !== def; });
    if (langs.indexOf(def) === -1) return rest.length ? rest : [def];
    return [def].concat(rest);
  }

  function langLabel(code, cfg) {
    var name = LANG_NAMES[code] || code;
    if (code === normalizeDefaultLang(cfg)) return name + " (principal)";
    return name;
  }

  function initMiSite() {
    // With the session: the chat widget's keys come back only to the panel.
    fetch("/api/site/config", { headers: authHeaders() })
      .then(function (r) {
        return r.json();
      })
      .then(function (cfg) {
        siteConfig = cfg;
        siteConfig._loaded = true;
        // If the active content language is no longer enabled, reset to default.
        var enabled = getEnabledLangsOrdered(siteConfig);
        if (activeContentLang && enabled.indexOf(activeContentLang) === -1) {
          activeContentLang = "";
          pendingContentLang = null;
          langFetchToken++;
        }
        renderPageForm(activePage);
        loadContentHistory();
        renderPageLangSelector();
        renderSiteLanguagesBlock();
        if (typeof syncBlogLangFields === "function") syncBlogLangFields();

        var notifyEmailInput = document.getElementById("notify-email-input");
        var smtpHostInput = document.getElementById("smtp-host-input");
        var smtpPortInput = document.getElementById("smtp-port-input");
        var smtpUserInput = document.getElementById("smtp-user-input");
        var whatsappNumberInput = document.getElementById(
          "whatsapp-number-input",
        );

        if (notifyEmailInput) {
          notifyEmailInput.value = cfg.notify_email || "";
        }
        if (smtpHostInput) {
          smtpHostInput.value = cfg.smtp_host || "";
        }
        if (smtpPortInput) {
          smtpPortInput.value = cfg.smtp_port || "";
        }
        if (smtpUserInput) {
          smtpUserInput.value = cfg.smtp_user || "";
        }
        loadSmtpStatus();
        if (whatsappNumberInput) {
          whatsappNumberInput.value = cfg.whatsapp_number || "";
        }
        var chatUrlInput = document.getElementById("chat-widget-url-input");
        var chatTokenInput = document.getElementById("chat-widget-token-input");
        var assistantEnabledInput = document.getElementById("assistant-enabled-input");
        if (chatUrlInput) chatUrlInput.value = cfg.chat_widget_base_url || "";
        if (chatTokenInput) chatTokenInput.value = cfg.chat_widget_website_token || "";
        if (assistantEnabledInput) assistantEnabledInput.checked = cfg.whatsapp_bot_enabled === "1";
        var rulesSellsInput = document.getElementById("rules-sells-input");
        var rulesTakesOrdersInput = document.getElementById("rules-takes-orders-input");
        var rulesOrdersHowInput = document.getElementById("rules-orders-how-input");
        var rulesPaymentInput = document.getElementById("rules-payment-input");
        var rulesHandoffInput = document.getElementById("rules-handoff-input");
        var rulesNeverPromiseInput = document.getElementById("rules-never-promise-input");
        var rulesNotesInput = document.getElementById("rules-notes-input");
        if (rulesSellsInput) rulesSellsInput.value = cfg.rules_sells || "";
        if (rulesTakesOrdersInput) rulesTakesOrdersInput.checked = cfg.rules_takes_orders === "1";
        if (rulesOrdersHowInput) rulesOrdersHowInput.value = cfg.rules_orders_how || "";
        if (rulesPaymentInput) rulesPaymentInput.value = cfg.rules_payment || "";
        if (rulesHandoffInput) rulesHandoffInput.value = cfg.rules_handoff || "";
        if (rulesNeverPromiseInput) rulesNeverPromiseInput.value = cfg.rules_never_promise || "";
        if (rulesNotesInput) rulesNotesInput.value = cfg.rules_notes || "";
        var turnstileSitekeyInput = document.getElementById(
          "turnstile-sitekey-input",
        );
        if (turnstileSitekeyInput) {
          turnstileSitekeyInput.value = cfg.turnstile_site_key || "";
        }
        // The secret key is never sent back by GET /api/site/config (it's
        // not in PUBLIC_CONFIG_KEYS) — same write-only pattern as smtp-pass.
        var siteUrlInput = document.getElementById("site-url-input");
        if (siteUrlInput) {
          siteUrlInput.value = cfg.site_url || "";
        }
        var gsvInput = document.getElementById("google-site-verification-input");
        if (gsvInput) gsvInput.value = cfg.google_site_verification || "";

        [
          "legal_name",
          "legal_id",
          "legal_address",
          "legal_email",
          "legal_registry",
          "sales_shipping_text",
          "legal_adr",
          "biz_type",
          "biz_street",
          "biz_city",
          "biz_postal_code",
          "biz_region",
          "biz_country",
          "biz_phone",
          "biz_geo_lat",
          "biz_geo_lng",
          "biz_hours",
          "biz_price_range",
          "biz_facebook",
          "biz_instagram",
          "radius_style",
          "theme_default",
          "hero_density",
          "hero_game",
          "site_style",
        ].forEach(function (key) {
          var input = document.getElementById(key.replace(/_/g, "-") + "-input");
          if (input) input.value = cfg[key] || "";
        });
        // <input type="color"> has no "empty" state, so an unset accent_color
        // is seeded with the CSS default (see web/style.css :root --accent)
        // instead of the browser's black fallback.
        var accentColorInput = document.getElementById("accent-color-input");
        if (accentColorInput) {
          accentColorInput.value =
            cfg.accent_color || (cfg.site_style === "calida" ? "#1a7e6f" : "#b8391c");
        }

        if (cfg.logo_ext) {
          var img = document.getElementById("logo-preview");
          img.src = "/uploads/logo." + cfg.logo_ext + "?t=" + Date.now();
          img.style.display = "block";
          document.getElementById("logo-placeholder").style.display = "none";
        }
        if (cfg.ai_model && cfg.ai_model !== "anthropic/claude-haiku-5.5") {
          var customLabel = document.getElementById("model-custom-label");
          var customInput = document.getElementById("model-custom");
          customInput.value = cfg.ai_model;
          document.getElementById("model-custom-name").textContent =
            cfg.ai_model.split("/").pop();
          document.getElementById("model-custom-desc").textContent =
            cfg.ai_model;
          setCustomModelBadge(cfg.ai_model.includes(":free"));
          customLabel.style.display = "flex";
          customInput.checked = true;
          document
            .getElementById("model-free-label")
            .classList.remove("selected");
          customLabel.classList.add("selected");
        }
      })
      .catch(function () {});

    if (miSiteInitialized) return;
    miSiteInitialized = true;

    // Internal tabs
    document.querySelectorAll(".misite-tab").forEach(function (tab) {
      tab.addEventListener("click", function () {
        document.querySelectorAll(".misite-tab").forEach(function (t) {
          t.classList.remove("active");
        });
        tab.classList.add("active");
        document.querySelectorAll(".misite-panel").forEach(function (p) {
          p.style.display = "none";
        });
        document.getElementById("misite-" + tab.dataset.tab).style.display =
          "block";
      });
    });

    // Page tabs
    document.querySelectorAll(".misite-page-tab").forEach(function (tab) {
      tab.addEventListener("click", function () {
        document.querySelectorAll(".misite-page-tab").forEach(function (t) {
          t.classList.remove("active");
        });
        tab.classList.add("active");
        activePage = tab.dataset.page;
        renderPageForm(activePage);
      });
    });

    // Page image upload (delegated: the form's innerHTML is replaced on every
    // page-tab switch, so the listener lives on the static container instead
    // of the generated file inputs)
    document
      .getElementById("misite-page-form")
      .addEventListener("change", function (e) {
        var fileInput = e.target.closest(".page-image-input");
        if (!fileInput) return;
        var file = fileInput.files[0];
        if (!file) return;
        var field = fileInput.closest(".page-image-field");
        var hidden = field.querySelector('input[type="hidden"][data-key]');
        var preview = field.querySelector(".page-image-preview");
        var placeholder = field.querySelector(".page-image-placeholder");
        var msg = field.querySelector(".page-image-msg");
        var reader = new FileReader();
        reader.onload = async function () {
          try {
            var res = await fetch("/api/site/upload-image", {
              method: "POST",
              headers: authHeaders(),
              body: JSON.stringify({ image_base64: reader.result }),
            });
            var data = await res.json();
            if (data.success) {
              hidden.value = data.url;
              preview.src = data.url + "?t=" + Date.now();
              preview.style.display = "block";
              placeholder.style.display = "none";
              msg.textContent = "✓ Imagen subida — pulsa Guardar cambios";
              msg.style.color = "var(--accent)";
            } else {
              msg.textContent = data.error || "Error al subir";
              msg.style.color = "var(--error)";
            }
          } catch {
            msg.textContent = "Error de conexión";
            msg.style.color = "var(--error)";
          }
          msg.style.display = "inline";
        };
        reader.readAsDataURL(file);
      });

    // Save page texts
    document
      .getElementById("save-page-texts")
      .addEventListener("click", async function () {
        var msg = document.getElementById("save-page-msg");
        var payload = {};
        document
          .querySelectorAll(".misite-page-form [data-key]")
          .forEach(function (el) {
            payload[el.dataset.key] = el.value;
          });
        var editingLang = isEditingNonDefaultLang() ? activeContentLang : "";
        if (editingLang) {
          // The form also holds fields that are not per-language (the shop
          // blocks); a translation sends only what the API says it accepts.
          var translatable = (langConfigCache[editingLang] || {}).translatable_keys || [];
          Object.keys(payload).forEach(function (key) {
            if (translatable.indexOf(key) === -1) delete payload[key];
          });
          payload.lang = editingLang;
        }
        try {
          var res = await fetch("/api/site/texts", {
            method: "POST",
            headers: authHeaders(),
            body: JSON.stringify(payload),
          });
          var data = await res.json();
          msg.textContent = data.success ? "✓ Guardado" : data.error || "Error";
          msg.style.color = data.success ? "var(--accent)" : "var(--error)";
          msg.style.display = "inline";
          if (data.success) {
            if (editingLang) {
              // Keep per-language data in a separate object; never merge into siteConfig.
              var cached = langConfigCache[editingLang] || {};
              var saved = Object.assign({}, payload);
              delete saved.lang;
              langConfigCache[editingLang] = Object.assign({}, cached, saved);
            } else {
              siteConfig = Object.assign(siteConfig, payload);
            }
          }
          setTimeout(function () {
            msg.style.display = "none";
          }, 2500);
        } catch {
          msg.textContent = "Error de conexión";
          msg.style.display = "inline";
        }
      });

    // Logo upload
    document
      .getElementById("logo-file-input")
      .addEventListener("change", async function () {
        var file = this.files[0];
        if (!file) return;
        var msgEl = document.getElementById("logo-upload-msg");
        var formData = new FormData();
        formData.append("logo", file);
        try {
          var res = await fetch("/api/site/logo", {
            method: "POST",
            headers: {
              Authorization: "Bearer " + token,
              "x-panel-token": token,
            },
            body: formData,
          });
          var data = await res.json();
          if (data.success) {
            var img = document.getElementById("logo-preview");
            img.src = data.path + "?t=" + Date.now();
            img.style.display = "block";
            document.getElementById("logo-placeholder").style.display = "none";
            msgEl.textContent = "✓ Logo actualizado";
            msgEl.style.color = "var(--accent)";
          } else {
            msgEl.textContent = data.error || "Error al subir";
            msgEl.style.color = "var(--error)";
          }
          msgEl.style.display = "block";
          setTimeout(function () {
            msgEl.style.display = "none";
          }, 2500);
        } catch {
          msgEl.textContent = "Error de conexión";
          msgEl.style.display = "block";
        }
      });

    // Model save
    document
      .getElementById("save-model-btn")
      .addEventListener("click", async function () {
        var selected = document.querySelector('input[name="ai-model"]:checked');
        if (!selected) return;
        var msg = document.getElementById("save-model-msg");
        try {
          var res = await fetch("/api/site/texts", {
            method: "POST",
            headers: authHeaders(),
            body: JSON.stringify({ ai_model: selected.value }),
          });
          var data = await res.json();
          msg.textContent = data.success ? "✓ Guardado" : data.error || "Error";
          msg.style.color = data.success ? "var(--accent)" : "var(--error)";
          msg.style.display = "inline";
          setTimeout(function () {
            msg.style.display = "none";
          }, 2500);
        } catch {
          msg.textContent = "Error";
          msg.style.display = "inline";
        }
      });

    // Which SMTP actually sends: the empty fields alone read as "no e-mail"
    // on a pool site, whose mail goes out through BigLobster's relay.
    async function loadSmtpStatus() {
      var el = document.getElementById("smtp-status");
      if (!el) return;
      try {
        var res = await fetch("/api/site/status", { headers: authHeaders() });
        if (!res.ok) return;
        var st = await res.json();
        el.hidden = false;
        if (st.smtp_relayed) {
          el.textContent =
            "Los avisos te llegan a través del servidor de correo de BigLobster. " +
            "Para enviar también copia a tus clientes (formulario y pedidos), " +
            "configura tu propio SMTP.";
        } else if (!st.smtp_configured) {
          el.textContent =
            "Sin SMTP configurado: no recibirás por email los mensajes del formulario.";
        } else {
          el.hidden = true;
        }
      } catch {
        // Status is informative only; the form works without it.
      }
    }

    // Email notifications settings
    document
      .getElementById("save-email-settings")
      .addEventListener("click", async function () {
        var msg = document.getElementById("save-email-msg");
        var payload = {
          notify_email: document
            .getElementById("notify-email-input")
            .value.trim(),
          smtp_host: document.getElementById("smtp-host-input").value.trim(),
          smtp_port: document.getElementById("smtp-port-input").value.trim(),
          smtp_user: document.getElementById("smtp-user-input").value.trim(),
          smtp_pass: document.getElementById("smtp-pass-input").value,
        };

        try {
          var res = await fetch("/api/site/texts", {
            method: "POST",
            headers: authHeaders(),
            body: JSON.stringify(payload),
          });
          var data = await res.json();
          msg.textContent = data.success ? "✓ Guardado" : data.error || "Error";
          msg.style.color = data.success ? "var(--accent)" : "var(--error)";
          msg.style.display = "inline";
          if (data.success) {
            siteConfig = Object.assign(siteConfig, payload);
            loadSmtpStatus();
          }
          setTimeout(function () {
            msg.style.display = "none";
          }, 2500);
        } catch {
          msg.textContent = "Error de conexión";
          msg.style.color = "var(--error)";
          msg.style.display = "inline";
        }
      });

    // Turnstile settings
    document
      .getElementById("save-turnstile-settings")
      .addEventListener("click", async function () {
        var msg = document.getElementById("save-turnstile-msg");
        var secretInput = document.getElementById(
          "turnstile-secretkey-input",
        );
        var payload = {
          turnstile_site_key: document
            .getElementById("turnstile-sitekey-input")
            .value.trim(),
        };
        // Only send the secret when the client typed a new one — GET
        // /api/site/config never returns it, so an empty field here means
        // "unchanged", not "clear it" (unlike smtp_pass, which is always
        // sent as-is and so gets wiped on a save with a blank field).
        if (secretInput.value) {
          payload.turnstile_secret_key = secretInput.value;
        }

        try {
          var res = await fetch("/api/site/texts", {
            method: "POST",
            headers: authHeaders(),
            body: JSON.stringify(payload),
          });
          var data = await res.json();
          msg.textContent = data.success ? "✓ Guardado" : data.error || "Error";
          msg.style.color = data.success ? "var(--accent)" : "var(--error)";
          msg.style.display = "inline";
          if (data.success) {
            siteConfig = Object.assign(siteConfig, payload);
            secretInput.value = "";
          }
          setTimeout(function () {
            msg.style.display = "none";
          }, 2500);
        } catch {
          msg.textContent = "Error de conexión";
          msg.style.color = "var(--error)";
          msg.style.display = "inline";
        }
      });

    // AI assistant: web-chat widget + the legal-pages flag
    document
      .getElementById("save-chat-widget-btn")
      .addEventListener("click", async function () {
        var msg = document.getElementById("save-chat-widget-msg");
        var payload = {
          chat_widget_base_url: document
            .getElementById("chat-widget-url-input")
            .value.trim()
            .replace(/\/+$/, ""),
          chat_widget_website_token: document
            .getElementById("chat-widget-token-input")
            .value.trim(),
          whatsapp_bot_enabled: document.getElementById("assistant-enabled-input").checked ? "1" : "0",
        };

        try {
          var res = await fetch("/api/site/texts", {
            method: "POST",
            headers: authHeaders(),
            body: JSON.stringify(payload),
          });
          var data = await res.json();
          msg.textContent = data.success ? "✓ Guardado" : data.error || "Error";
          msg.style.color = data.success ? "var(--accent)" : "var(--error)";
          msg.style.display = "inline";
          if (data.success) {
            siteConfig = Object.assign(siteConfig, payload);
          }
          setTimeout(function () {
            msg.style.display = "none";
          }, 2500);
        } catch {
          msg.textContent = "Error de conexión";
          msg.style.color = "var(--error)";
          msg.style.display = "inline";
        }
      });
    document
      .getElementById("save-rules-btn")
      .addEventListener("click", async function () {
        var msg = document.getElementById("save-rules-msg");
        var payload = {
          rules_sells: document
            .getElementById("rules-sells-input")
            .value.trim(),
          rules_takes_orders: document.getElementById("rules-takes-orders-input").checked ? "1" : "0",
          rules_orders_how: document
            .getElementById("rules-orders-how-input")
            .value.trim(),
          rules_payment: document
            .getElementById("rules-payment-input")
            .value.trim(),
          rules_handoff: document
            .getElementById("rules-handoff-input")
            .value.trim(),
          rules_never_promise: document
            .getElementById("rules-never-promise-input")
            .value.trim(),
          rules_notes: document
            .getElementById("rules-notes-input")
            .value.trim(),
        };

        try {
          var res = await fetch("/api/site/texts", {
            method: "POST",
            headers: authHeaders(),
            body: JSON.stringify(payload),
          });
          var data = await res.json();
          msg.textContent = data.success ? "✓ Guardado" : data.error || "Error";
          msg.style.color = data.success ? "var(--accent)" : "var(--error)";
          msg.style.display = "inline";
          if (data.success) {
            siteConfig = Object.assign(siteConfig, payload);
          }
          setTimeout(function () {
            msg.style.display = "none";
          }, 2500);
        } catch {
          msg.textContent = "Error de conexión";
          msg.style.color = "var(--error)";
          msg.style.display = "inline";
        }
      });
    var chatHelpDialog = document.getElementById("chat-help-dialog");
    document.getElementById("chat-help-btn").addEventListener("click", function () {
      chatHelpDialog.showModal();
    });
    document.getElementById("chat-help-close").addEventListener("click", function () {
      chatHelpDialog.close();
    });

    // WhatsApp button settings
    document
      .getElementById("save-whatsapp-btn")
      .addEventListener("click", async function () {
        var msg = document.getElementById("save-whatsapp-msg");
        var payload = {
          whatsapp_number: document
            .getElementById("whatsapp-number-input")
            .value.trim(),
        };

        try {
          var res = await fetch("/api/site/texts", {
            method: "POST",
            headers: authHeaders(),
            body: JSON.stringify(payload),
          });
          var data = await res.json();
          msg.textContent = data.success ? "✓ Guardado" : data.error || "Error";
          msg.style.color = data.success ? "var(--accent)" : "var(--error)";
          msg.style.display = "inline";
          if (data.success) {
            siteConfig = Object.assign(siteConfig, payload);
          }
          setTimeout(function () {
            msg.style.display = "none";
          }, 2500);
        } catch {
          msg.textContent = "Error de conexión";
          msg.style.color = "var(--error)";
          msg.style.display = "inline";
        }
      });

    // Site URL setting (canonical / Open Graph / sitemap base)
    document
      .getElementById("save-siteurl-btn")
      .addEventListener("click", async function () {
        var msg = document.getElementById("save-siteurl-msg");
        var payload = {
          site_url: document
            .getElementById("site-url-input")
            .value.trim()
            .replace(/\/+$/, ""),
        };
        // Search Console hands out the whole <meta> tag; keep only its content.
        var gsv = document
          .getElementById("google-site-verification-input")
          .value.trim();
        var gsvMatch = gsv.match(/content\s*=\s*["']([^"']*)["']/i);
        payload.google_site_verification = gsvMatch ? gsvMatch[1].trim() : gsv;

        try {
          var res = await fetch("/api/site/texts", {
            method: "POST",
            headers: authHeaders(),
            body: JSON.stringify(payload),
          });
          var data = await res.json();
          msg.textContent = data.success ? "✓ Guardado" : data.error || "Error";
          msg.style.color = data.success ? "var(--accent)" : "var(--error)";
          msg.style.display = "inline";
          if (data.success) {
            siteConfig = Object.assign(siteConfig, payload);
          }
          setTimeout(function () {
            msg.style.display = "none";
          }, 2500);
        } catch {
          msg.textContent = "Error de conexión";
          msg.style.color = "var(--error)";
          msg.style.display = "inline";
        }
      });

    // Legal data settings (privacidad / aviso legal pages)
    document
      .getElementById("save-legal-btn")
      .addEventListener("click", async function () {
        var msg = document.getElementById("save-legal-msg");
        var payload = {
          legal_name: document.getElementById("legal-name-input").value.trim(),
          legal_id: document.getElementById("legal-id-input").value.trim(),
          legal_address: document
            .getElementById("legal-address-input")
            .value.trim(),
          legal_email: document
            .getElementById("legal-email-input")
            .value.trim(),
          legal_registry: document
            .getElementById("legal-registry-input")
            .value.trim(),
          sales_shipping_text: document
            .getElementById("sales-shipping-text-input")
            .value.trim(),
          legal_adr: document.getElementById("legal-adr-input").value.trim(),
        };

        try {
          var res = await fetch("/api/site/texts", {
            method: "POST",
            headers: authHeaders(),
            body: JSON.stringify(payload),
          });
          var data = await res.json();
          msg.textContent = data.success ? "✓ Guardado" : data.error || "Error";
          msg.style.color = data.success ? "var(--accent)" : "var(--error)";
          msg.style.display = "inline";
          if (data.success) {
            siteConfig = Object.assign(siteConfig, payload);
          }
          setTimeout(function () {
            msg.style.display = "none";
          }, 2500);
        } catch {
          msg.textContent = "Error de conexión";
          msg.style.color = "var(--error)";
          msg.style.display = "inline";
        }
      });

    // Site languages (which languages are enabled; default is fixed at setup)
    var saveLangBtn = document.getElementById("save-languages-btn");
    if (saveLangBtn) {
      saveLangBtn.addEventListener("click", saveSiteLanguages);
    }

    // Appearance settings (accent color, border radius, default theme, hero layout)
    document
      .getElementById("save-appearance-btn")
      .addEventListener("click", async function () {
        var msg = document.getElementById("save-appearance-msg");
        var payload = {
          accent_color: document.getElementById("accent-color-input").value,
          radius_style: document.getElementById("radius-style-input").value,
          theme_default: document.getElementById("theme-default-input").value,
          hero_density: document.getElementById("hero-density-input").value,
          hero_game: document.getElementById("hero-game-input").value,
          site_style: document.getElementById("site-style-input").value,
        };

        try {
          var res = await fetch("/api/site/texts", {
            method: "POST",
            headers: authHeaders(),
            body: JSON.stringify(payload),
          });
          var data = await res.json();
          msg.textContent = data.success ? "✓ Guardado" : data.error || "Error";
          msg.style.color = data.success ? "var(--accent)" : "var(--error)";
          msg.style.display = "inline";
          if (data.success) {
            siteConfig = Object.assign(siteConfig, payload);
          }
          setTimeout(function () {
            msg.style.display = "none";
          }, 2500);
        } catch {
          msg.textContent = "Error de conexión";
          msg.style.color = "var(--error)";
          msg.style.display = "inline";
        }
      });

    // Business profile settings (LocalBusiness JSON-LD + contact page)
    document
      .getElementById("save-biz-btn")
      .addEventListener("click", async function () {
        var msg = document.getElementById("save-biz-msg");
        var keys = [
          "biz_type",
          "biz_street",
          "biz_city",
          "biz_postal_code",
          "biz_region",
          "biz_country",
          "biz_phone",
          "biz_geo_lat",
          "biz_geo_lng",
          "biz_hours",
          "biz_price_range",
          "biz_facebook",
          "biz_instagram",
        ];
        var payload = {};
        keys.forEach(function (key) {
          var input = document.getElementById(key.replace(/_/g, "-") + "-input");
          payload[key] = input ? input.value.trim() : "";
        });

        try {
          var res = await fetch("/api/site/texts", {
            method: "POST",
            headers: authHeaders(),
            body: JSON.stringify(payload),
          });
          var data = await res.json();
          msg.textContent = data.success ? "✓ Guardado" : data.error || "Error";
          msg.style.color = data.success ? "var(--accent)" : "var(--error)";
          msg.style.display = "inline";
          if (data.success) {
            siteConfig = Object.assign(siteConfig, payload);
          }
          setTimeout(function () {
            msg.style.display = "none";
          }, 2500);
        } catch {
          msg.textContent = "Error de conexión";
          msg.style.color = "var(--error)";
          msg.style.display = "inline";
        }
      });

    // Model search — calls /api/site/models?q=
    var modelSearch = document.getElementById("model-search");
    var modelResults = document.getElementById("model-search-results");
    var searchTimeout;

    function isFreeModel(model) {
      return (
        model.id.includes(":free") ||
        model.pricing?.prompt === "0" ||
        model.pricing?.prompt === 0
      );
    }

    function getModelBadgeHTML(model) {
      return isFreeModel(model)
        ? '<span class="model-badge model-badge--free free">Gratis</span>'
        : '<span class="model-badge model-badge--paid paid">De pago</span>';
    }

    function setCustomModelBadge(isFree) {
      var badge = document.getElementById("model-custom-badge");
      badge.textContent = isFree ? "Gratis" : "De pago";
      badge.className =
        "model-badge " +
        (isFree ? "model-badge--free free" : "model-badge--paid paid");
    }

    modelSearch.addEventListener("input", function () {
      clearTimeout(searchTimeout);
      var q = modelSearch.value.trim();
      if (!q) {
        modelResults.style.display = "none";
        return;
      }
      searchTimeout = setTimeout(async function () {
        try {
          var res = await fetch("/api/site/models?q=" + encodeURIComponent(q), {
            headers: authHeaders(),
          });
          var data = await res.json();
          var models = data.models || [];
          if (!models.length) {
            modelResults.innerHTML =
              '<div class="model-result-item" style="color:var(--text-muted)">Sin resultados</div>';
            modelResults.style.display = "block";
            return;
          }
          modelResults.innerHTML = models
            .map(function (m) {
              var badge = getModelBadgeHTML(m);
              return (
                '<div class="model-result-item" data-id="' +
                m.id +
                '" data-name="' +
                (m.name || m.id).replace(/"/g, "") +
                '" data-free="' +
                (isFreeModel(m) ? "1" : "0") +
                '"><span>' +
                (m.name || m.id) +
                '</span><span style="display:flex;align-items:center;gap:0.5rem"><span class="mri-id">' +
                m.id +
                "</span>" +
                badge +
                "</span></div>"
              );
            })
            .join("");
          modelResults.style.display = "block";
          modelResults
            .querySelectorAll(".model-result-item[data-id]")
            .forEach(function (item) {
              item.addEventListener("click", function () {
                var id = item.dataset.id;
                var name = item.dataset.name;
                var isFree = item.dataset.free === "1";
                var customLabel = document.getElementById("model-custom-label");
                var customInput = document.getElementById("model-custom");
                customInput.value = id;
                document.getElementById("model-custom-name").textContent = name;
                document.getElementById("model-custom-desc").textContent = id;
                setCustomModelBadge(isFree);
                customLabel.style.display = "flex";
                customInput.checked = true;
                document
                  .getElementById("model-free-label")
                  .classList.remove("selected");
                customLabel.classList.add("selected");
                modelResults.style.display = "none";
                modelSearch.value = "";
              });
            });
        } catch {
          modelResults.style.display = "none";
        }
      }, 350);
    });

    document
      .getElementById("model-free-label")
      .addEventListener("click", function () {
        document.getElementById("model-free").checked = true;
        document.getElementById("model-free-label").classList.add("selected");
        document
          .getElementById("model-custom-label")
          .classList.remove("selected");
      });

    document.addEventListener("click", function (e) {
      if (!modelResults.contains(e.target) && e.target !== modelSearch) {
        modelResults.style.display = "none";
      }
    });
  }

  // ── RENDER PAGE FORM ─────────────────────────────────────────────
  function renderPageLangSelector() {
    var container = document.getElementById("page-lang-selector");
    if (!container) return;
    container.innerHTML = "";
    if (!isMultiLang(siteConfig)) {
      container.hidden = true;
      syncPageLangNotice();
      return;
    }
    container.hidden = false;
    var label = document.createElement("span");
    label.className = "page-lang-selector-label";
    label.textContent = "Idioma del contenido:";
    container.appendChild(label);

    var langs = getEnabledLangsOrdered(siteConfig);
    var currentLang = (typeof pendingContentLang === "string" && pendingContentLang)
      ? pendingContentLang
      : (activeContentLang || normalizeDefaultLang(siteConfig));
    langs.forEach(function (code) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "page-lang-btn" + (code === currentLang ? " active" : "");
      btn.textContent = langLabel(code, siteConfig);
      btn.dataset.lang = code;
      btn.addEventListener("click", function () {
        selectContentLang(code);
      });
      container.appendChild(btn);
    });
    syncPageLangNotice();
  }

  function syncPageLangNotice() {
    var notice = document.getElementById("page-lang-notice");
    if (!notice) return;
    var def = normalizeDefaultLang(siteConfig);
    var isDefault = !activeContentLang || activeContentLang === def;
    if (!isMultiLang(siteConfig) || isDefault) {
      notice.hidden = true;
      notice.textContent = "";
      return;
    }
    var name = LANG_NAMES[activeContentLang] || activeContentLang;
    notice.hidden = false;
    notice.textContent = "Estás editando la versión en " + name + ". Si el título de una página queda vacío, esa página no se publica en este idioma.";
  }

  function setPageFormMsg(text, color) {
    var msg = document.getElementById("save-page-msg");
    if (!msg) return;
    msg.textContent = text;
    msg.style.color = color || "var(--text-muted)";
    msg.style.display = text ? "inline" : "none";
  }

  var pendingContentLang = null;

  async function selectContentLang(code) {
    var def = normalizeDefaultLang(siteConfig);
    var next = (code === def) ? "" : code;
    // No-op if already selected (and no pending switch).
    if (next === activeContentLang && !pendingContentLang) return;
    if (pendingContentLang && next === pendingContentLang) return;

    // Switching back to default: no fetch, works exactly as today.
    if (next === "") {
      langFetchToken++; // invalidate any in-flight translation fetch
      pendingContentLang = null;
      activeContentLang = "";
      renderPageLangSelector();
      renderPageForm(activePage);
      setPageFormMsg("", "");
      return;
    }

    var requestToken = ++langFetchToken;
    var previousLang = activeContentLang;
    // Mark pending so the selector highlights the target, but keep
    // activeContentLang/form unchanged until the fetch resolves (prevents
    // saving the old form values under the new lang).
    pendingContentLang = next;
    renderPageLangSelector();
    setPageFormMsg("Cargando idioma…", "var(--text-muted)");

    try {
      var res = await fetch("/api/site/config?lang=" + encodeURIComponent(next), {
        headers: authHeaders()
      });
      var data = await res.json();
      // Ignore stale response if the user switched again.
      if (requestToken !== langFetchToken) return;
      if (!res.ok || data.error) {
        throw new Error(data.error || "No se pudo cargar el idioma");
      }
      // Keep per-language data in a separate object; never merge into siteConfig.
      langConfigCache[next] = data;
      pendingContentLang = null;
      activeContentLang = next;
      renderPageLangSelector();
      setPageFormMsg("", "");
      renderPageForm(activePage);
    } catch (err) {
      if (requestToken !== langFetchToken) return;
      // Keep the previous form/language on failure.
      pendingContentLang = null;
      activeContentLang = previousLang;
      renderPageLangSelector();
      renderPageForm(activePage);
      setPageFormMsg("No se pudo cargar el idioma", "var(--error)");
    }
  }

  function renderSiteLanguagesBlock() {
    var list = document.getElementById("site-languages-list");
    if (!list) return;
    var def = normalizeDefaultLang(siteConfig);
    var enabled = getSiteLangs(siteConfig);
    // If no languages configured, treat default as the only one.
    if (enabled.length === 0) enabled = [def];
    var checkboxes = list.querySelectorAll('input[name="site-lang-config"]');
    checkboxes.forEach(function (cb) {
      var code = cb.value;
      var isDefault = code === def;
      cb.checked = isDefault || enabled.indexOf(code) !== -1;
      cb.disabled = isDefault;
    });
  }

  function getSelectedSiteLanguages() {
    var def = normalizeDefaultLang(siteConfig);
    var checked = [];
    var list = document.getElementById("site-languages-list");
    if (!list) return [def];
    list.querySelectorAll('input[name="site-lang-config"]:checked').forEach(function (cb) {
      checked.push(cb.value);
    });
    // Ensure default is present and first.
    var rest = LANG_ORDER.filter(function (c) { return checked.indexOf(c) !== -1 && c !== def; });
    return [def].concat(rest);
  }

  async function saveSiteLanguages() {
    var msg = document.getElementById("save-languages-msg");
    var langs = getSelectedSiteLanguages();
    var payload = { site_languages: langs.join(",") };
    try {
      var res = await fetch("/api/site/texts", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload),
      });
      var data = await res.json();
      msg.textContent = data.success ? "✓ Guardado" : (data.error || "Error");
      msg.style.color = data.success ? "var(--accent)" : "var(--error)";
      msg.style.display = "inline";
      if (data.success) {
        siteConfig = Object.assign({}, siteConfig, payload);
        // If the active content language is no longer enabled, go back to default.
        var enabled = getSelectedSiteLanguages();
        if (activeContentLang && enabled.indexOf(activeContentLang) === -1) {
          activeContentLang = "";
          pendingContentLang = null;
          langFetchToken++;
        }
        renderSiteLanguagesBlock();
        renderPageLangSelector();
        renderPageForm(activePage);
        if (typeof syncBlogLangFields === "function") syncBlogLangFields();
        if (typeof refreshBlogTranslationOptions === "function") refreshBlogTranslationOptions();
      }
      setTimeout(function () { msg.style.display = "none"; }, 2500);
    } catch (err) {
      msg.textContent = "Error de conexión";
      msg.style.color = "var(--error)";
      msg.style.display = "inline";
    }
  }

  function getPageFormSource() {
    if (activeContentLang && langConfigCache[activeContentLang]) {
      return langConfigCache[activeContentLang];
    }
    return siteConfig;
  }

  function isEditingNonDefaultLang() {
    return !!(activeContentLang && isMultiLang(siteConfig) && activeContentLang !== normalizeDefaultLang(siteConfig));
  }

  var pageFields = {
    index: [
      { key: "page_index_title", label: "Título principal", type: "input" },
      { key: "page_index_subtitle", label: "Subtítulo", type: "input" },
      { key: "page_index_desc", label: "Descripción (héroe, texto corto)", type: "textarea" },
      {
        key: "page_index_highlights",
        label: "Destacados (una línea por punto, máximo tres; solo con el estilo Cálida)",
        type: "textarea",
      },
      {
        key: "page_index_image",
        altKey: "page_index_image_alt",
        label: "Imagen de portada",
        type: "image",
      },
      { key: "page_index_body", label: "Contenido de la página (Markdown)", type: "textarea" },
    ],
    quienes: [
      { key: "page_quienes_title", label: "Título", type: "input" },
      { key: "page_quienes_subtitle", label: "Subtítulo", type: "input" },
      { key: "page_quienes_desc", label: "Descripción", type: "textarea" },
    ],
    servicios: [
      { key: "page_servicios_title", label: "Título", type: "input" },
      { key: "page_servicios_subtitle", label: "Subtítulo", type: "input" },
      { key: "page_servicios_desc", label: "Descripción", type: "textarea" },
    ],
    contacto: [
      { key: "page_contacto_title", label: "Título", type: "input" },
      { key: "page_contacto_subtitle", label: "Subtítulo", type: "input" },
      { key: "page_contacto_desc", label: "Descripción", type: "textarea" },
    ],
    blog: [
      { key: "page_blog_title", label: "Título del blog", type: "input" },
      { key: "page_blog_subtitle", label: "Subtítulo", type: "input" },
    ],
  };

  function renderPageForm(page) {
    var fields = pageFields[page] || [];
    var container = document.getElementById("misite-page-form");
    var source = getPageFormSource();
    var nonDefault = isEditingNonDefaultLang();
    container.innerHTML = fields
      .map(function (f) {
        if (f.type === "image") {
          var altVal = (source[f.altKey] || "").replace(/"/g, "&quot;");
          var altField =
            "<div><label>Texto alternativo (accesibilidad)</label><input type=\"text\" data-key=\"" +
            f.altKey +
            '" value="' +
            altVal +
            '"></div>';
          if (nonDefault) {
            // Image upload is not translatable; keep only the alt text.
            return altField;
          }
          var imgUrl = (source[f.key] || "").replace(/"/g, "&quot;");
          return (
            '<div class="page-image-field"><label>' +
            f.label +
            '</label><div class="logo-upload-area"><div class="logo-placeholder page-image-placeholder"' +
            (imgUrl ? ' style="display: none"' : "") +
            '><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg><span>Sin imagen</span></div>' +
            '<img class="page-image-preview" src="' +
            imgUrl +
            '" alt="" style="' +
            (imgUrl ? "" : "display: none; ") +
            'max-height: 120px; max-width: 280px; object-fit: cover; border-radius: var(--radius-sm)">' +
            '</div><label class="site-upload-btn">Subir imagen<input type="file" accept="image/png,image/jpeg,image/webp" class="page-image-input" style="display: none"></label>' +
            '<input type="hidden" data-key="' +
            f.key +
            '" value="' +
            imgUrl +
            '">' +
            '<span class="page-image-msg" style="font-size: 0.8125rem; display: none; margin-top: 0.375rem"></span></div>' +
            altField
          );
        }
        var val = (source[f.key] || "").replace(/"/g, "&quot;");
        if (f.type === "textarea") {
          return (
            "<div><label>" +
            f.label +
            '</label><textarea data-key="' +
            f.key +
            '" rows="4">' +
            (source[f.key] || "") +
            "</textarea></div>"
          );
        }
        return (
          "<div><label>" +
          f.label +
          '</label><input type="text" data-key="' +
          f.key +
          '" value="' +
          val +
          '"></div>'
        );
      })
      .join("");
  }

  // ── PRODUCTOS ────────────────────────────────────────────────────
  var productosInitialized = false;

  function formatEurCents(cents) {
    return (cents / 100).toLocaleString("es-ES", { style: "currency", currency: "EUR" });
  }

  // The SKUs pinned to the "Destacados" block, in display order. Kept in memory
  // and written once by "Guardar destacados": every setConfig() on the server
  // schedules a full Eleventy rebuild, and on a real catalogue that is ~14,500
  // pages — one per star click would be absurd.
  var featuredSkus = [];
  var featuredDirty = false;
  var catalogPageSize = 100;

  function isFeatured(sku) {
    return featuredSkus.indexOf(sku) !== -1;
  }

  function toggleFeatured(sku) {
    var at = featuredSkus.indexOf(sku);
    if (at === -1) featuredSkus.push(sku);
    else featuredSkus.splice(at, 1);
    featuredDirty = true;
  }

  function buildStarButton(sku) {
    var star = document.createElement("button");
    star.type = "button";
    star.className = "product-row-star";
    function paint() {
      var on = isFeatured(sku);
      star.textContent = on ? "★" : "☆";
      star.classList.toggle("active", on);
      star.setAttribute("aria-pressed", on ? "true" : "false");
      star.title = on ? "Quitar de destacados" : "Destacar en la portada";
    }
    star.addEventListener("click", function () {
      toggleFeatured(sku);
      paint();
    });
    paint();
    return star;
  }

  // `query` is passed straight to GET /api/products?q=. Without it the endpoint
  // returns the whole catalogue, so the list is capped — on a real client that
  // is ~14,500 rows and roughly 28 MB of JSON.
  function loadProductsList(query) {
    var url = "/api/products?limit=" + catalogPageSize;
    if (query) url += "&q=" + encodeURIComponent(query);
    fetch(url, { headers: authHeaders() })
      .then(function (r) {
        return r.json();
      })
      .then(function (data) {
        var list = document.getElementById("productos-catalog-list");
        var products = data.products || [];
        list.textContent = "";
        if (!products.length) {
          var empty = document.createElement("p");
          empty.style.color = "var(--text-muted)";
          empty.style.padding = "2rem 0";
          empty.textContent = query
            ? "Ningún producto coincide con la búsqueda."
            : "Todavía no hay productos sincronizados.";
          list.appendChild(empty);
          return;
        }
        products.forEach(function (p) {
          var row = document.createElement("div");
          row.className = "product-row";

          var info = document.createElement("div");
          info.className = "product-row-info";
          var name = document.createElement("span");
          name.className = "product-row-name";
          name.textContent = p.name;
          var meta = document.createElement("span");
          meta.className = "product-row-meta";
          meta.textContent =
            p.sku + " · " + (p.category || "Sin categoría") + " · " +
            formatEurCents(p.price_cents) + " · stock " + p.stock_qty;
          info.appendChild(name);
          info.appendChild(meta);

          var label = document.createElement("label");
          label.style.display = "flex";
          label.style.alignItems = "center";
          label.style.gap = "0.5rem";
          var checkbox = document.createElement("input");
          checkbox.type = "checkbox";
          checkbox.checked = Boolean(p.active);
          checkbox.addEventListener("change", function () {
            fetch("/api/products/" + p.id, {
              method: "PUT",
              headers: authHeaders(),
              body: JSON.stringify({ active: checkbox.checked }),
            }).catch(function () {});
          });
          var labelText = document.createElement("span");
          labelText.textContent = "Visible en la tienda";
          label.appendChild(checkbox);
          label.appendChild(labelText);

          var actions = document.createElement("div");
          actions.className = "product-row-actions";
          actions.appendChild(buildStarButton(p.sku));
          actions.appendChild(label);

          row.appendChild(info);
          row.appendChild(actions);
          list.appendChild(row);
        });

        if (products.length >= catalogPageSize) {
          var capped = document.createElement("p");
          capped.className = "misite-hint";
          capped.textContent =
            "Mostrando los primeros " + catalogPageSize +
            " productos. Usa el buscador para encontrar uno concreto.";
          list.appendChild(capped);
        }
      })
      .catch(function () {});
  }

  var RESERVATION_STATUSES = [
    ["awaiting_payment", "Pendiente de pago"],
    ["pending", "Pendiente"],
    ["confirmed", "Confirmada"],
    ["ready_for_pickup", "Lista para entregar"],
    ["completed", "Completada"],
    ["cancelled", "Cancelada"],
  ];

  function loadReservationsList() {
    fetch("/api/reservations", { headers: authHeaders() })
      .then(function (r) {
        return r.json();
      })
      .then(function (data) {
        var list = document.getElementById("productos-reservations-list");
        var reservations = data.reservations || [];
        list.textContent = "";
        if (!reservations.length) {
          var empty = document.createElement("p");
          empty.style.color = "var(--text-muted)";
          empty.style.padding = "2rem 0";
          empty.textContent = "Todavía no hay reservas.";
          list.appendChild(empty);
          return;
        }
        reservations.forEach(function (res) {
          var card = document.createElement("article");
          card.className = "reservation-card";

          var info = document.createElement("div");
          info.className = "reservation-card-info";
          var name = document.createElement("span");
          name.className = "reservation-card-name";
          name.textContent =
            res.customer_name +
            (res.b2b_company ? " (empresa: " + res.b2b_company + ", precios profesionales)" : "") +
            " — " +
            // vat_included = 0: a B2B reservation priced without VAT, which
            // is carried separately in vat_cents.
            (res.vat_included === 0
              ? formatEurCents(res.total_cents) + " sin IVA · " +
                formatEurCents(res.total_cents + (res.vat_cents || 0)) + " con IVA"
              : formatEurCents(res.total_cents));
          var meta = document.createElement("span");
          meta.className = "reservation-card-meta";
          meta.textContent =
            res.customer_email + (res.customer_phone ? " · " + res.customer_phone : "") +
            " · " + new Date(res.created_at).toLocaleString("es-ES");
          info.appendChild(name);
          info.appendChild(meta);
          if (typeof res.shipping_address === "string" && res.shipping_address) {
            var shippingAddress = document.createElement("span");
            shippingAddress.className = "reservation-card-meta";
            shippingAddress.textContent = "Envío a: " + res.shipping_address;
            info.appendChild(shippingAddress);
          }

          var select = document.createElement("select");
          select.className = "reservation-status-select";
          RESERVATION_STATUSES.forEach(function (pair) {
            var opt = document.createElement("option");
            opt.value = pair[0];
            opt.textContent = pair[1];
            if (pair[0] === res.status) opt.selected = true;
            select.appendChild(opt);
          });
          select.addEventListener("change", function () {
            fetch("/api/reservations/" + res.id, {
              method: "PUT",
              headers: authHeaders(),
              body: JSON.stringify({ status: select.value }),
            }).catch(function () {});
          });

          card.appendChild(info);
          card.appendChild(select);

          if (res.notes) {
            var notes = document.createElement("div");
            notes.className = "reservation-card-items";
            notes.textContent = "Notas: " + res.notes;
            card.appendChild(notes);
          }

          list.appendChild(card);
        });
      })
      .catch(function () {});
  }

  function loadSyncStatus() {
    fetch("/api/sync/liderpapel/status", { headers: authHeaders() })
      .then(function (r) {
        return r.json();
      })
      .then(function (data) {
        var hostInput = document.getElementById("sync-host-input");
        var portInput = document.getElementById("sync-port-input");
        var userInput = document.getElementById("sync-user-input");
        var supplierInput = document.getElementById("sync-supplier-input");
        if (!hostInput.dataset.touched) hostInput.value = data.host || "";
        if (!portInput.dataset.touched) portInput.value = data.port || "";
        if (!userInput.dataset.touched) userInput.value = data.user || "";
        if (!supplierInput.dataset.touched) supplierInput.value = data.supplierCode || "";
        document.getElementById("sync-pass-hint").textContent = data.hasPassword
          ? "Contraseña configurada. Déjala en blanco para no cambiarla."
          : "Todavía no se ha configurado ninguna contraseña.";

        var statusLine = document.getElementById("sync-status-line");
        if (!data.lastSyncAt) {
          statusLine.textContent = "Todavía no se ha ejecutado ninguna sincronización.";
        } else {
          var when = new Date(data.lastSyncAt).toLocaleString("es-ES");
          if (data.lastSyncStatus === "error") {
            // lastSyncAt is only written when a sync succeeds — the error path
            // never updates it. Labelling it "último intento" therefore put the
            // last GOOD timestamp next to the word "error", which read as though
            // the failure happened then. It sent a real investigation down the
            // wrong path for hours; say what the field actually is.
            statusLine.textContent =
              "La última sincronización falló: " +
              data.lastSyncMessage +
              " · Última correcta: " +
              when;
          } else {
            statusLine.textContent =
              "Última sincronización (" + when + "): " + (data.lastSyncCount || 0) + " productos.";
          }
        }
      })
      .catch(function () {});
  }

  // Fichas tab: how much of the catalogue we own, and which owned sheets have
  // had the ground move under them since they were written.
  function loadFichas() {
    fetch("/api/product-content/queue?limit=50", { headers: authHeaders() })
      .then(function (r) {
        return r.json();
      })
      .then(function (data) {
        // Coerced rather than trusted: these land in innerHTML, and a number
        // is the only thing that belongs there. Everything else on this tab
        // goes through escapeHtml.
        var t = data.totals || {};
        var owned = Number(t.owned) || 0;
        var total = Number(t.products) || 0;
        var drifted = Number(t.drifted) || 0;
        document.getElementById("fichas-totals").innerHTML =
          '<div class="fichas-stat"><strong>' +
          owned +
          "</strong><span>fichas propias</span></div>" +
          '<div class="fichas-stat"><strong>' +
          total +
          "</strong><span>productos en la web</span></div>" +
          '<div class="fichas-stat' +
          (drifted ? " is-warning" : "") +
          '"><strong>' +
          drifted +
          "</strong><span>necesitan revisión</span></div>";

        var list = document.getElementById("fichas-review-list");
        if (!data.review || data.review.length === 0) {
          list.innerHTML =
            '<p class="misite-hint">Ninguna ficha necesita revisión ahora mismo.</p>';
          return;
        }

        list.innerHTML = data.review
          .map(function (r) {
            return (
              '<div class="fichas-review-item">' +
              '<div class="fichas-review-title"><strong>' +
              escapeHtml(r.display_name || r.name) +
              "</strong>" +
              '<span class="misite-hint">' +
              escapeHtml(r.sku) +
              " · " +
              // Locale-formatted so it reads "709,31 €" and keeps the amount
              // and the symbol on one line, rather than "709.31" / "€".
              (r.price_cents / 100).toLocaleString("es-ES", {
                style: "currency",
                currency: "EUR",
              }) +
              "</span></div>" +
              '<div class="fichas-review-actions">' +
              '<button class="btn-secondary-sm" data-ficha-ack="' +
              escapeHtml(r.sku) +
              '">Sigue siendo correcta</button>' +
              '<button class="btn-secondary-sm" data-ficha-unpublish="' +
              escapeHtml(r.sku) +
              '">Volver al texto de Liderpapel</button>' +
              "</div></div>"
            );
          })
          .join("");
      })
      .catch(function () {});
  }

  // Activity log: what the agent has done, newest first. Paged rather than
  // loaded whole — on a 14k catalogue this table grows for months.
  var fichasLogFilter = "";
  var fichasLogOffset = 0;
  var FICHAS_LOG_PAGE = 20;

  var FICHAS_STATUS_LABEL = {
    owned: "Publicada",
    skipped: "Sin datos suficientes",
    enriched: "Borrador",
  };

  function fichasLogRow(e) {
    var label = FICHAS_STATUS_LABEL[e.status] || e.status;
    var when = e.updated_at ? new Date(e.updated_at.replace(" ", "T") + "Z") : null;
    return (
      '<div class="fichas-log-item">' +
      '<span class="fichas-tag' +
      (e.status === "owned" ? " is-owned" : "") +
      '">' +
      escapeHtml(label) +
      "</span>" +
      // The distributor's title when we have not written one, so a row is
      // never blank and a skip is still identifiable.
      '<a href="/productos/' +
      escapeHtml(e.slug) +
      '" target="_blank" rel="noopener">' +
      escapeHtml(e.display_name || e.feed_name) +
      "</a>" +
      '<span class="fichas-log-meta">' +
      escapeHtml(e.sku) +
      (when && !isNaN(when) ? " · " + when.toLocaleString("es-ES") : "") +
      "</span>" +
      (e.skip_reason
        ? '<span class="fichas-log-reason">' + escapeHtml(e.skip_reason) + "</span>"
        : "") +
      "</div>"
    );
  }

  function loadFichasLog(append) {
    if (!append) fichasLogOffset = 0;
    var url =
      "/api/product-content/log?limit=" + FICHAS_LOG_PAGE + "&offset=" + fichasLogOffset +
      (fichasLogFilter ? "&status=" + encodeURIComponent(fichasLogFilter) : "");

    fetch(url, { headers: authHeaders() })
      .then(function (r) {
        return r.json();
      })
      .then(function (data) {
        var list = document.getElementById("fichas-log-list");
        var rows = (data.entries || []).map(fichasLogRow).join("");

        if (!append) {
          list.innerHTML =
            rows || '<p class="misite-hint">Todavía no hay ninguna ficha registrada.</p>';
        } else {
          list.insertAdjacentHTML("beforeend", rows);
        }

        fichasLogOffset += (data.entries || []).length;
        document.getElementById("fichas-log-more").hidden =
          fichasLogOffset >= (Number(data.total) || 0);
      })
      .catch(function () {});
  }

  function initFichasLog() {
    document.querySelectorAll("[data-fichas-filter]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        document.querySelectorAll("[data-fichas-filter]").forEach(function (b) {
          b.classList.remove("is-active");
        });
        btn.classList.add("is-active");
        fichasLogFilter = btn.getAttribute("data-fichas-filter") || "";
        loadFichasLog(false);
      });
    });
    document.getElementById("fichas-log-more").addEventListener("click", function () {
      loadFichasLog(true);
    });
  }

  // One delegated listener rather than one per row, so it survives every
  // re-render of the list without stacking duplicates.
  function initFichasActions() {
    document.getElementById("fichas-review-list").addEventListener("click", function (e) {
      var ack = e.target.getAttribute("data-ficha-ack");
      var unpublish = e.target.getAttribute("data-ficha-unpublish");
      if (!ack && !unpublish) return;

      var sku = ack || unpublish;
      var action = ack ? "acknowledge" : "unpublish";
      if (
        action === "unpublish" &&
        !confirm("La web volverá a mostrar el texto de Liderpapel. Tu versión se conserva.")
      ) {
        return;
      }

      e.target.disabled = true;
      fetch("/api/product-content/" + encodeURIComponent(sku) + "/" + action, {
        method: "POST",
        headers: authHeaders(),
      })
        .then(function () {
          loadFichas();
          loadFichasLog(false);
        })
        .catch(function () {
          e.target.disabled = false;
        });
    });
  }

  // ── PORTADA DE LA TIENDA ─────────────────────────────────────────
  // Mirrors SHOP_BLOCKS in src/content/shop-blocks.js — that file is the source
  // of truth for which keys exist and what they accept; this one only decides
  // how they are presented. Keep the names in step.
  var SHOP_BLOCK_FIELDS = [
    {
      name: "vendidos",
      label: "Lo más vendido",
      curated: false,
      hint: "Se calcula solo, a partir de tus pedidos confirmados. No aparece hasta que confirmes pedidos en la sección Pedidos: los carritos sin confirmar no cuentan.",
    },
    {
      name: "destacados",
      label: "Destacados",
      curated: true,
      facet: null,
      hint: "En automático elige productos con stock, con foto y con ficha propia. En manual muestra los que marques con ★ en la pestaña Catálogo.",
    },
    {
      name: "novedades",
      label: "Novedades",
      curated: false,
      hint: "Las últimas altas del catálogo, con stock y foto. Se refresca solo con la sincronización diaria.",
    },
    {
      name: "categorias",
      label: "Categorías",
      curated: true,
      facet: "categories",
      hint: "En automático muestra las categorías con más productos. La foto se coge del primer producto de cada una.",
    },
    {
      name: "marcas",
      label: "Marcas",
      curated: true,
      facet: "brands",
      hint: "En automático muestra las marcas con más productos. Cada marca tiene su propia página en la tienda.",
    },
  ];

  var shopFacets = { categories: [], brands: [] };

  function parseItemList(raw) {
    return String(raw || "")
      .split(/[\n,]+/)
      .map(function (v) {
        return v.trim();
      })
      .filter(Boolean);
  }

  function fieldRow(labelText, control) {
    var wrap = document.createElement("div");
    var label = document.createElement("label");
    label.textContent = labelText;
    wrap.appendChild(label);
    wrap.appendChild(control);
    return wrap;
  }

  function renderFacetPicker(block, selected) {
    var picker = document.createElement("div");
    picker.className = "shop-facet-picker";
    picker.setAttribute("data-facet-block", block.name);

    var options = shopFacets[block.facet] || [];
    if (!options.length) {
      var empty = document.createElement("p");
      empty.className = "misite-hint";
      empty.textContent = "Aún no hay nada que elegir: sincroniza el catálogo primero.";
      picker.appendChild(empty);
      return picker;
    }

    options.forEach(function (facet) {
      var label = document.createElement("label");
      label.className = "shop-facet-option";
      var box = document.createElement("input");
      box.type = "checkbox";
      box.value = facet.slug;
      box.checked = selected.indexOf(facet.slug) !== -1;
      var text = document.createElement("span");
      text.textContent = facet.label + " (" + facet.total + ")";
      label.appendChild(box);
      label.appendChild(text);
      picker.appendChild(label);
    });
    return picker;
  }

  // Mirrors orderBlocks() in src/content/shop-blocks.js: honour the saved order,
  // then append anything it does not mention. A block added in a later release
  // must still appear for a client whose order was saved before it existed.
  function orderedBlockFields(rawOrder) {
    var ordered = [];
    parseItemList(rawOrder).forEach(function (name) {
      SHOP_BLOCK_FIELDS.forEach(function (block) {
        if (block.name === name && ordered.indexOf(block) === -1) ordered.push(block);
      });
    });
    SHOP_BLOCK_FIELDS.forEach(function (block) {
      if (ordered.indexOf(block) === -1) ordered.push(block);
    });
    return ordered;
  }

  function moveBlockCard(card, delta) {
    var container = card.parentNode;
    var cards = [].slice.call(container.children);
    var to = cards.indexOf(card) + delta;
    if (to < 0 || to >= cards.length) return;
    if (delta < 0) container.insertBefore(card, cards[to]);
    else container.insertBefore(cards[to], card);
    paintBlockOrderButtons();
  }

  function paintBlockOrderButtons() {
    var cards = [].slice.call(document.getElementById("shop-blocks-form").children);
    cards.forEach(function (card, i) {
      card.querySelector('[data-move="-1"]').disabled = i === 0;
      card.querySelector('[data-move="1"]').disabled = i === cards.length - 1;
    });
  }

  function renderShopBlocks(cfg) {
    var container = document.getElementById("shop-blocks-form");
    container.textContent = "";

    orderedBlockFields(cfg.shop_blocks_order).forEach(function (block) {
      var card = document.createElement("div");
      card.className = "misite-block";
      // The DOM order of these cards *is* the saved order — see
      // collectShopBlocksPayload().
      card.setAttribute("data-block", block.name);

      var head = document.createElement("div");
      head.className = "shop-block-order";
      var heading = document.createElement("h3");
      heading.textContent = block.label;
      head.appendChild(heading);
      [
        ["-1", "↑", "Subir"],
        ["1", "↓", "Bajar"],
      ].forEach(function (spec) {
        var move = document.createElement("button");
        move.type = "button";
        move.className = "shop-block-move";
        move.setAttribute("data-move", spec[0]);
        move.textContent = spec[1];
        move.title = spec[2];
        move.setAttribute("aria-label", spec[2] + " " + block.label);
        move.addEventListener("click", function () {
          moveBlockCard(card, Number(spec[0]));
        });
        head.appendChild(move);
      });
      card.appendChild(head);

      var hint = document.createElement("p");
      hint.className = "misite-hint";
      hint.textContent = block.hint;
      card.appendChild(hint);

      var enabledLabel = document.createElement("label");
      enabledLabel.className = "shop-block-toggle";
      var enabled = document.createElement("input");
      enabled.type = "checkbox";
      enabled.checked = cfg["shop_" + block.name + "_enabled"] === "1";
      enabled.setAttribute("data-key", "shop_" + block.name + "_enabled");
      var enabledText = document.createElement("span");
      enabledText.textContent = "Mostrar este bloque";
      enabledLabel.appendChild(enabled);
      enabledLabel.appendChild(enabledText);
      card.appendChild(enabledLabel);

      // Reuses the page-editor form styling (see .misite-page-form in
      // panel.html) so these fields look like every other field in the panel.
      // The enabled toggle and the manual picker stay outside it: that CSS makes
      // labels block-level and inputs full-width, which is wrong for a checkbox.
      var fields = document.createElement("div");
      fields.className = "misite-page-form";

      var title = document.createElement("input");
      title.type = "text";
      title.value = cfg["shop_" + block.name + "_title"] || "";
      title.setAttribute("data-key", "shop_" + block.name + "_title");
      fields.appendChild(fieldRow("Título", title));

      var limit = document.createElement("input");
      limit.type = "number";
      limit.min = "1";
      limit.max = "24";
      limit.value = cfg["shop_" + block.name + "_limit"] || "8";
      limit.setAttribute("data-key", "shop_" + block.name + "_limit");
      fields.appendChild(fieldRow("Cuántos mostrar (máx. 24)", limit));
      card.appendChild(fields);

      if (block.curated) {
        var selected = parseItemList(cfg["shop_" + block.name + "_items"]);
        var mode = document.createElement("select");
        mode.setAttribute("data-key", "shop_" + block.name + "_mode");
        [
          ["auto", "Automático — lo elige la tienda"],
          ["manual", "Manual — lo elijo yo"],
        ].forEach(function (opt) {
          var option = document.createElement("option");
          option.value = opt[0];
          option.textContent = opt[1];
          mode.appendChild(option);
        });
        mode.value = cfg["shop_" + block.name + "_mode"] === "manual" ? "manual" : "auto";
        fields.appendChild(fieldRow("Modo", mode));

        var manual = document.createElement("div");
        if (block.facet) {
          manual.appendChild(renderFacetPicker(block, selected));
        } else {
          // Destacados is picked with the stars in the Catálogo tab rather than
          // here: a checkbox list of 14,500 products would be unusable, and the
          // catalogue list already has the search to find one.
          var note = document.createElement("p");
          note.className = "misite-hint";
          note.textContent =
            selected.length === 1
              ? "1 producto marcado con ★ en la pestaña Catálogo."
              : selected.length + " productos marcados con ★ en la pestaña Catálogo.";
          manual.appendChild(note);
        }
        manual.hidden = mode.value !== "manual";
        mode.addEventListener("change", function () {
          manual.hidden = mode.value !== "manual";
        });
        card.appendChild(manual);
      }

      container.appendChild(card);
    });
    paintBlockOrderButtons();
  }

  function collectShopBlocksPayload() {
    var payload = {};
    payload.shop_blocks_order = [].slice
      .call(document.getElementById("shop-blocks-form").children)
      .map(function (card) {
        return card.dataset.block;
      })
      .join("\n");
    document.querySelectorAll("#productos-portada [data-key]").forEach(function (el) {
      payload[el.dataset.key] = el.type === "checkbox" ? (el.checked ? "1" : "0") : el.value;
    });
    SHOP_BLOCK_FIELDS.forEach(function (block) {
      if (!block.curated || !block.facet) return;
      var picker = document.querySelector('[data-facet-block="' + block.name + '"]');
      if (!picker) return;
      var chosen = [];
      picker.querySelectorAll("input:checked").forEach(function (box) {
        chosen.push(box.value);
      });
      payload["shop_" + block.name + "_items"] = chosen.join("\n");
    });
    return payload;
  }

  function loadShopFront() {
    Promise.all([
      fetch("/api/site/config").then(function (r) {
        return r.json();
      }),
      fetch("/api/products/facets").then(function (r) {
        return r.json();
      }),
    ])
      .then(function (results) {
        var cfg = results[0];
        shopFacets = results[1] || shopFacets;
        // Don't overwrite stars the user has clicked but not saved yet —
        // initProductos() runs again every time they come back to the section.
        if (!featuredDirty) featuredSkus = parseItemList(cfg.shop_destacados_items);
        renderShopBlocks(cfg);
        loadProductsList(document.getElementById("productos-catalog-search").value.trim());
      })
      .catch(function () {});
  }

  function initShopFrontActions() {
    var search = document.getElementById("productos-catalog-search");
    var searchTimer = null;
    search.addEventListener("input", function () {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        loadProductsList(search.value.trim());
      }, 300);
    });

    document.getElementById("save-featured-btn").addEventListener("click", function () {
      var msg = document.getElementById("save-featured-msg");
      msg.style.display = "inline";
      msg.textContent = "Guardando…";
      msg.style.color = "var(--text-muted)";
      fetch("/api/site/texts", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ shop_destacados_items: featuredSkus.join("\n") }),
      })
        .then(function (r) {
          return r.json();
        })
        .then(function (data) {
          if (!data.success) throw new Error(data.error || "error");
          featuredDirty = false;
          msg.textContent = "✓ " + featuredSkus.length + " destacados guardados";
          msg.style.color = "var(--accent)";
        })
        .catch(function () {
          msg.textContent = "No se pudo guardar";
          msg.style.color = "var(--error)";
        });
    });

    document.getElementById("save-shop-blocks-btn").addEventListener("click", function () {
      var msg = document.getElementById("save-shop-blocks-msg");
      msg.style.display = "inline";
      msg.textContent = "Guardando…";
      msg.style.color = "var(--text-muted)";
      fetch("/api/site/texts", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(collectShopBlocksPayload()),
      })
        .then(function (r) {
          return r.json();
        })
        .then(function (data) {
          if (!data.success) throw new Error(data.error || "error");
          msg.textContent = "✓ Portada guardada";
          msg.style.color = "var(--accent)";
        })
        .catch(function () {
          msg.textContent = "No se pudo guardar";
          msg.style.color = "var(--error)";
        });
    });
  }

  // ── Per-category percentage lists ───────────────────────────────
  // Productos → Precios (margins) and Profesionales (discounts) both list every
  // catalogue category with a % input. Edits live in a dirty map keyed by
  // category, so only the categories someone changed are sent: both endpoints
  // are partial, and a category nobody touched is never rewritten.
  //   cfg.listId / cfg.searchId — the list container and its search box
  //   cfg.categories            — [{ category, total, <pctKey> }] from the API
  //   cfg.dirty                 — the edits map, mutated in place
  //   cfg.pctKey, cfg.min, cfg.max, cfg.ariaLabel — what the row edits
  function renderCategoryPctList(cfg) {
    var list = document.getElementById(cfg.listId);
    var query = document.getElementById(cfg.searchId).value.trim().toLowerCase();
    list.textContent = "";
    var shown = cfg.categories.filter(function (c) {
      return !query || c.category.toLowerCase().indexOf(query) !== -1;
    });
    if (!shown.length) {
      var empty = document.createElement("p");
      empty.className = "misite-hint";
      empty.style.padding = "1rem";
      empty.style.margin = "0";
      empty.textContent = cfg.categories.length
        ? "Ninguna categoría coincide con la búsqueda."
        : "Todavía no hay productos sincronizados.";
      list.appendChild(empty);
      return;
    }
    shown.forEach(function (c) {
      var row = document.createElement("label");
      row.className = "b2b-discount-row";

      var name = document.createElement("span");
      name.className = "b2b-discount-name";
      name.textContent = c.category;

      var count = document.createElement("span");
      count.className = "b2b-discount-count";
      count.textContent = c.total
        ? c.total + " producto" + (c.total === 1 ? "" : "s")
        : "ya no está en el catálogo";

      var input = document.createElement("input");
      input.type = "number";
      input.min = cfg.min || "0";
      input.max = cfg.max;
      input.step = "0.01";
      input.placeholder = "general";
      input.setAttribute("aria-label", cfg.ariaLabel + " " + c.category + " (%)");
      var value = c[cfg.pctKey];
      var original = value === null || value === undefined ? "" : String(value);
      var hasDirty = Object.prototype.hasOwnProperty.call(cfg.dirty, c.category);
      input.value = hasDirty ? cfg.dirty[c.category] : original;
      input.classList.toggle("is-dirty", hasDirty);
      input.addEventListener("input", function () {
        if (input.value === original) delete cfg.dirty[c.category];
        else cfg.dirty[c.category] = input.value;
        input.classList.toggle("is-dirty", input.value !== original);
      });

      var pct = document.createElement("span");
      pct.className = "b2b-discount-count";
      pct.textContent = "%";

      row.appendChild(name);
      row.appendChild(count);
      row.appendChild(input);
      row.appendChild(pct);
      list.appendChild(row);
    });
  }

  // The dirty map as a request body: an emptied input clears that category's
  // own value (null) so it falls back to the general one.
  function dirtyPayload(dirty) {
    var out = {};
    Object.keys(dirty).forEach(function (category) {
      var value = dirty[category].trim();
      out[category] = value === "" ? null : value;
    });
    return out;
  }

  // ── PRODUCTOS → PRECIOS ─────────────────────────────────────────
  // Categories come from GET /api/pricing/adjustments; edits are held in
  // pricingDirty and saved by "Guardar ajustes" (see renderCategoryPctList).
  var pricingCategories = [];
  var pricingDirty = {};

  function showPricingPending(pending) {
    var hint = document.getElementById("pricing-pending-hint");
    hint.hidden = !pending;
    hint.textContent = pending
      ? pending + " producto" + (pending === 1 ? "" : "s") +
        " tomará" + (pending === 1 ? "" : "n") +
        " el ajuste nuevo en la próxima sincronización (o pulsa «Sincronizar ahora»)."
      : "";
  }

  function renderPricingMargins() {
    renderCategoryPctList({
      listId: "pricing-margins-list",
      searchId: "pricing-category-search",
      categories: pricingCategories,
      dirty: pricingDirty,
      pctKey: "adjust_pct",
      min: "-50",
      max: "100",
      ariaLabel: "Ajuste para",
    });
  }

  function loadPricing() {
    fetch("/api/pricing/adjustments", { headers: authHeaders() })
      .then(jsonOrError)
      .then(function (data) {
        document.getElementById("pricing-default-pct-input").value = String(data.default_pct);
        pricingCategories = data.categories || [];
        pricingDirty = {};
        renderPricingMargins();
        showPricingPending(data.pending);
      })
      .catch(function () {});
  }

  function savePricing(body, msg, okText) {
    fetch("/api/pricing/adjustments", {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify(body),
    })
      .then(jsonOrError)
      .then(function (data) {
        flashMsg(
          msg,
          true,
          data.repriced
            ? okText + " " + data.repriced + " precio" + (data.repriced === 1 ? "" : "s") +
              " actualizado" + (data.repriced === 1 ? "" : "s") + "; tu web los mostrará en un par de minutos."
            : okText + " Ningún precio ha cambiado.",
        );
        loadPricing();
      })
      .catch(function (err) {
        flashMsg(msg, false, err.message);
      });
  }

  function initPricingActions() {
    document.getElementById("pricing-default-save").addEventListener("click", function () {
      savePricing(
        { default_pct: document.getElementById("pricing-default-pct-input").value.trim() },
        document.getElementById("pricing-default-msg"),
        "✓ Ajuste guardado.",
      );
    });

    document.getElementById("pricing-category-search").addEventListener("input", renderPricingMargins);

    document.getElementById("pricing-margins-save").addEventListener("click", function () {
      var msg = document.getElementById("pricing-margins-msg");
      var adjustments = dirtyPayload(pricingDirty);
      if (!Object.keys(adjustments).length) {
        flashMsg(msg, true, "No hay cambios que guardar.");
        return;
      }
      savePricing({ adjustments: adjustments }, msg, "✓ Ajustes guardados.");
    });
  }

  // ── PROFESIONALES (B2B) ─────────────────────────────────────────
  // Categories come from GET /api/b2b/discounts: every category the live
  // catalogue has, plus any that still carry a discount after leaving it. Edits
  // are held in b2bDirty and sent together by "Guardar descuentos", as only
  // the changed categories — the endpoint is partial, so a category nobody
  // touched is never rewritten.
  var b2bCategories = [];
  var b2bDirty = {};

  function flashMsg(el, ok, text) {
    el.hidden = false;
    el.textContent = text;
    el.style.color = ok ? "var(--accent)" : "var(--error)";
  }

  function jsonOrError(r) {
    return r.json().then(function (data) {
      if (!r.ok) throw new Error(data.error || "Error");
      return data;
    });
  }

  function loadB2bSettings() {
    fetch("/api/b2b/settings", { headers: authHeaders() })
      .then(jsonOrError)
      .then(function (data) {
        document.getElementById("b2b-enabled-input").checked = Boolean(data.enabled);
        document.getElementById("b2b-default-pct-input").value = String(data.default_pct);
      })
      .catch(function () {});
  }

  function renderB2bDiscounts() {
    renderCategoryPctList({
      listId: "b2b-discounts-list",
      searchId: "b2b-category-search",
      categories: b2bCategories,
      dirty: b2bDirty,
      pctKey: "discount_pct",
      max: "99.99",
      ariaLabel: "Descuento para",
    });
  }

  function loadB2bDiscounts() {
    fetch("/api/b2b/discounts", { headers: authHeaders() })
      .then(jsonOrError)
      .then(function (data) {
        b2bCategories = data.categories || [];
        b2bDirty = {};
        renderB2bDiscounts();
      })
      .catch(function () {});
  }

  function b2bAccountRow(a) {
    var row = document.createElement("div");
    row.className = "product-row" + (a.active ? "" : " b2b-account-inactive");

    var info = document.createElement("div");
    info.className = "product-row-info";
    var name = document.createElement("span");
    name.className = "product-row-name";
    name.textContent = a.company_name + (a.tax_id ? " · " + a.tax_id : "");
    var meta = document.createElement("span");
    meta.className = "product-row-meta";
    meta.textContent = [
      a.email,
      a.contact_name,
      a.phone,
      !a.has_password
        ? "pendiente de elegir contraseña"
        : a.last_login_at
          ? "último acceso " + new Date(a.last_login_at.replace(" ", "T") + "Z").toLocaleString("es-ES")
          : "nunca ha entrado",
    ]
      .filter(Boolean)
      .join(" · ");
    info.appendChild(name);
    info.appendChild(meta);

    var actions = document.createElement("div");
    actions.className = "product-row-actions";

    var label = document.createElement("label");
    label.style.display = "flex";
    label.style.alignItems = "center";
    label.style.gap = "0.5rem";
    var checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = Boolean(a.active);
    checkbox.addEventListener("change", function () {
      updateB2bAccount(a.id, { active: checkbox.checked });
    });
    var labelText = document.createElement("span");
    labelText.textContent = "Activa";
    label.appendChild(checkbox);
    label.appendChild(labelText);

    var passBtn = document.createElement("button");
    passBtn.type = "button";
    passBtn.className = "btn-ghost-sm";
    passBtn.textContent = "Enviar enlace de acceso";
    passBtn.addEventListener("click", function () {
      if (!confirm("¿Enviar a " + a.email + " un enlace para elegir una contraseña nueva?")) return;
      fetch("/api/b2b/accounts/" + a.id + "/password-link", { method: "POST", headers: authHeaders() })
        .then(jsonOrError)
        .then(function (data) {
          if (data.password_link.sent) alert("✓ Enlace enviado a " + a.email + ".");
          else showUnsentPasswordLink(data.password_link);
        })
        .catch(function (err) {
          alert(err.message);
        });
    });

    var delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn-danger-sm";
    delBtn.textContent = "Eliminar";
    delBtn.addEventListener("click", function () {
      if (!confirm("¿Eliminar la cuenta de " + a.company_name + "? Sus reservas anteriores se conservan.")) return;
      fetch("/api/b2b/accounts/" + a.id, { method: "DELETE", headers: authHeaders() })
        .then(jsonOrError)
        .then(loadB2bAccounts)
        .catch(function (err) {
          alert(err.message);
        });
    });

    actions.appendChild(label);
    actions.appendChild(passBtn);
    actions.appendChild(delBtn);
    row.appendChild(info);
    row.appendChild(actions);
    return row;
  }

  function updateB2bAccount(id, payload) {
    fetch("/api/b2b/accounts/" + id, {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify(payload),
    })
      .then(jsonOrError)
      .then(loadB2bAccounts)
      .catch(function (err) {
        alert(err.message);
        loadB2bAccounts();
      });
  }

  function loadB2bAccounts() {
    fetch("/api/b2b/accounts", { headers: authHeaders() })
      .then(jsonOrError)
      .then(function (data) {
        var list = document.getElementById("b2b-accounts-list");
        var accounts = data.accounts || [];
        list.textContent = "";
        if (!accounts.length) {
          var empty = document.createElement("p");
          empty.className = "misite-hint";
          empty.textContent = "Todavía no has dado de alta ninguna empresa.";
          list.appendChild(empty);
          return;
        }
        accounts.forEach(function (a) {
          list.appendChild(b2bAccountRow(a));
        });
      })
      .catch(function () {});
  }

  // The email did not go out (no SMTP, or it failed): hand the admin the link
  // in a prompt, where it can be selected and copied, to pass on by hand.
  function showUnsentPasswordLink(link) {
    prompt(link.error + " Copia este enlace y envíaselo tú (caduca en 7 días):", link.url);
  }

  function initB2bActions() {
    document.getElementById("b2b-settings-save").addEventListener("click", function () {
      var msg = document.getElementById("b2b-settings-msg");
      fetch("/api/b2b/settings", {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({
          enabled: document.getElementById("b2b-enabled-input").checked,
          default_pct: document.getElementById("b2b-default-pct-input").value.trim(),
        }),
      })
        .then(jsonOrError)
        .then(function (data) {
          flashMsg(
            msg,
            true,
            data.enabled
              ? "✓ Guardado. El área de profesionales aparecerá en tu web en unos segundos."
              : "✓ Guardado. El área de profesionales está desactivada.",
          );
        })
        .catch(function (err) {
          flashMsg(msg, false, err.message);
        });
    });

    document.getElementById("b2b-category-search").addEventListener("input", renderB2bDiscounts);

    document.getElementById("b2b-discounts-save").addEventListener("click", function () {
      var msg = document.getElementById("b2b-discounts-msg");
      var discounts = dirtyPayload(b2bDirty);
      if (!Object.keys(discounts).length) {
        flashMsg(msg, true, "No hay cambios que guardar.");
        return;
      }
      fetch("/api/b2b/discounts", {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({ discounts: discounts }),
      })
        .then(jsonOrError)
        .then(function () {
          flashMsg(msg, true, "✓ Descuentos guardados");
          loadB2bDiscounts();
        })
        .catch(function (err) {
          flashMsg(msg, false, err.message);
        });
    });

    document.getElementById("b2b-account-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var form = e.target;
      var msg = document.getElementById("b2b-account-msg");
      fetch("/api/b2b/accounts", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          company_name: document.getElementById("b2b-new-company").value,
          tax_id: document.getElementById("b2b-new-taxid").value,
          contact_name: document.getElementById("b2b-new-contact").value,
          phone: document.getElementById("b2b-new-phone").value,
          email: document.getElementById("b2b-new-email").value,
        }),
      })
        .then(jsonOrError)
        .then(function (data) {
          if (data.password_link.sent) {
            flashMsg(
              msg,
              true,
              "✓ Cuenta creada. Hemos enviado a " + data.account.email +
                " un enlace para que elija su contraseña.",
            );
          } else {
            flashMsg(msg, false, "Cuenta creada, pero el email no se ha enviado.");
            showUnsentPasswordLink(data.password_link);
          }
          form.reset();
          loadB2bAccounts();
        })
        .catch(function (err) {
          flashMsg(msg, false, err.message);
        });
    });
  }

  var profesionalesInitialized = false;

  // Profesionales is hidden on a deploy with no catalogue: trade prices are a
  // discount off it, so there is nothing to set up. It stays visible while the
  // area is switched on, so an active area can always be reached and turned
  // off. Productos is never hidden — its Sincronización tab is where a
  // catalogue gets connected in the first place.
  function refreshProfesionalesNav() {
    fetch("/api/b2b/settings", { headers: authHeaders() })
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(function (data) {
        if (!data) return;
        var item = document.querySelector('[data-section="profesionales"]');
        item.closest("li").hidden = !data.has_catalog && !data.enabled;
      })
      .catch(function () {});
  }

  function initProfesionales() {
    loadB2bSettings();
    loadB2bDiscounts();
    loadB2bAccounts();

    if (profesionalesInitialized) return;
    profesionalesInitialized = true;
    initB2bActions();
  }

  // Pay-by-transfer details (Pedidos section). Public config, read back from
  // GET /api/site/config; the server rejects an IBAN or BIC that does not
  // check out (src/utils/iban.js).
  function loadBankSettings() {
    fetch("/api/site/config")
      .then(function (r) {
        return r.json();
      })
      .then(function (cfg) {
        document.getElementById("bank-holder-input").value = cfg.bank_holder || "";
        document.getElementById("bank-iban-input").value = cfg.bank_iban || "";
        document.getElementById("bank-bic-input").value = cfg.bank_bic || "";
      })
      .catch(function () {});
  }

  function initBankSettings() {
    document.getElementById("save-bank-btn").addEventListener("click", async function () {
      var msg = document.getElementById("save-bank-msg");
      var payload = {
        bank_holder: document.getElementById("bank-holder-input").value.trim(),
        bank_iban: document.getElementById("bank-iban-input").value.replace(/\s+/g, "").toUpperCase(),
        bank_bic: document.getElementById("bank-bic-input").value.trim().toUpperCase(),
      };
      var errors = {
        bank_iban: "El IBAN no es válido: revisa que esté completo y sin errores.",
        bank_bic: "El BIC no es válido: son 8 u 11 letras y números.",
      };
      try {
        var res = await fetch("/api/site/texts", {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(payload),
        });
        var data = await res.json();
        var badKey = !data.success && Object.keys(errors).find(function (k) {
          return (data.error || "").indexOf(k) !== -1;
        });
        msg.textContent = data.success
          ? payload.bank_iban
            ? "✓ Guardado. Tus clientes verán estos datos al reservar."
            : "✓ Guardado. No se pedirá transferencia."
          : badKey
            ? errors[badKey]
            : data.error || "Error";
        msg.style.color = data.success ? "var(--accent)" : "var(--error)";
        msg.style.display = "inline";
      } catch {
        msg.textContent = "Error de conexión";
        msg.style.color = "var(--error)";
        msg.style.display = "inline";
      }
    });
  }

  var pedidosInitialized = false;

  function initPedidos() {
    loadReservationsList();
    loadBankSettings();

    if (pedidosInitialized) return;
    pedidosInitialized = true;
    initBankSettings();
  }

  function initProductos() {
    // loadShopFront() loads the config and facets first, then paints the
    // catalogue list — the stars need to know what is already pinned before the
    // rows are drawn.
    loadShopFront();
    loadSyncStatus();
    loadFichas();
    loadFichasLog(false);
    loadPricing();

    if (productosInitialized) return;
    productosInitialized = true;
    initFichasActions();
    initPricingActions();
    initFichasLog();
    initShopFrontActions();

    document.querySelectorAll(".productos-tab").forEach(function (tab) {
      tab.addEventListener("click", function () {
        document.querySelectorAll(".productos-tab").forEach(function (t) {
          t.classList.remove("active");
        });
        tab.classList.add("active");
        document.querySelectorAll(".productos-tab-panel").forEach(function (p) {
          p.classList.remove("active");
        });
        document
          .getElementById("productos-" + tab.dataset.productosTab)
          .classList.add("active");
      });
    });

    ["sync-host-input", "sync-port-input", "sync-user-input", "sync-supplier-input"].forEach(function (id) {
      document.getElementById(id).addEventListener("input", function (e) {
        e.target.dataset.touched = "1";
      });
    });

    document.getElementById("sync-config-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      var msg = document.getElementById("sync-config-msg");
      var payload = {
        liderpapel_sftp_host: document.getElementById("sync-host-input").value.trim(),
        liderpapel_sftp_port: document.getElementById("sync-port-input").value.trim(),
        liderpapel_sftp_user: document.getElementById("sync-user-input").value.trim(),
        liderpapel_supplier_code: document.getElementById("sync-supplier-input").value.trim(),
      };
      var pass = document.getElementById("sync-pass-input").value;
      if (pass) payload.liderpapel_sftp_pass = pass;

      try {
        var res = await fetch("/api/sync/liderpapel/config", {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify(payload),
        });
        var data = await res.json();
        msg.hidden = false;
        msg.textContent = data.success ? "✓ Guardado" : data.error || "Error";
        msg.style.color = data.success ? "var(--accent)" : "var(--error)";
        document.getElementById("sync-pass-input").value = "";
        loadSyncStatus();
      } catch {
        msg.hidden = false;
        msg.textContent = "Error de conexión";
        msg.style.color = "var(--error)";
      }
    });

    document.getElementById("sync-run-btn").addEventListener("click", async function () {
      var btn = document.getElementById("sync-run-btn");
      var msg = document.getElementById("sync-run-msg");
      btn.disabled = true;
      msg.hidden = false;
      msg.textContent = "Sincronizando…";
      msg.style.color = "var(--text-muted)";
      try {
        var res = await fetch("/api/sync/liderpapel/run", {
          method: "POST",
          headers: authHeaders(),
        });
        var data = await res.json();
        if (data.success) {
          msg.textContent = "✓ " + data.count + " productos sincronizados";
          msg.style.color = "var(--accent)";
          loadProductsList();
        } else {
          msg.textContent = data.error || "Error en la sincronización";
          msg.style.color = "var(--error)";
        }
        loadSyncStatus();
      } catch {
        msg.textContent = "Error de conexión";
        msg.style.color = "var(--error)";
      } finally {
        btn.disabled = false;
      }
    });
  }
});
