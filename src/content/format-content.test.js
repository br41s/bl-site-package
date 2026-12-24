import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { formatContent } from "./format-content.js";

// The allowlist in format-content.js IS the XSS boundary for all article and
// page content: anything an agent or a panel user writes goes through it. A
// refactor that accidentally admits `href`, `style`, or a script-bearing
// element would create a silent injection sink, so each excluded vector gets
// its own test rather than relying on the comments to hold the line.

describe("formatContent — dangerous SVG vectors are stripped", () => {
  // Each case is [name, markdown input, substring that must NOT appear].
  // Checking for the payload rather than the tag catches the case where the
  // tag is dropped but its contents get re-emitted as text.
  const vectors = [
    ["inline event handler on svg", '<svg viewBox="0 0 10 10" onload="alert(1)"></svg>', "alert(1)"],
    ["inline event handler on a shape", '<svg viewBox="0 0 10 10"><rect onclick="alert(1)" x="0"/></svg>', "alert(1)"],
    ["script element inside svg", '<svg viewBox="0 0 10 10"><script>alert(1)</script></svg>', "alert(1)"],
    ["style element inside svg", '<svg viewBox="0 0 10 10"><style>*{x:y}</style></svg>', "<style"],
    ["foreignObject re-entering HTML", '<svg viewBox="0 0 10 10"><foreignObject><img src=x onerror="alert(1)"></foreignObject></svg>', "onerror"],
    ["use with a data: reference", '<svg viewBox="0 0 10 10"><use href="data:image/svg+xml;base64,PHN2Zz4="/></svg>', "data:image"],
    ["use with a fragment reference", '<svg viewBox="0 0 10 10"><use href="#evil"/></svg>', "#evil"],
    ["style attribute with a url()", '<svg viewBox="0 0 10 10"><rect style="background:url(javascript:alert(1))" x="0"/></svg>', "javascript:"],
    ["image element fetching an external URL", '<svg viewBox="0 0 10 10"><image href="https://evil.tld/track.png"/></svg>', "evil.tld"],
    ["xlink:href on an image element", '<svg viewBox="0 0 10 10"><image xlink:href="https://evil.tld/x.png"/></svg>', "evil.tld"],
    ["SMIL animate", '<svg viewBox="0 0 10 10"><animate attributeName="x" to="9"/></svg>', "<animate"],
  ];

  for (const [name, input, forbidden] of vectors) {
    test(name, () => {
      const out = formatContent(input);
      assert.ok(
        !out.includes(forbidden),
        `expected ${JSON.stringify(forbidden)} to be stripped, got: ${out}`,
      );
    });
  }

  test("no event-handler attribute of any name survives", () => {
    const out = formatContent(
      '<svg viewBox="0 0 10 10" onload="a()" onfocus="b()"><g onmouseover="c()"><rect x="0" onclick="d()"/></g></svg>',
    );
    assert.ok(!/\son[a-z]+\s*=/i.test(out), `event handler survived: ${out}`);
  });

  test("the excluded elements are gone, not merely inert", () => {
    const out = formatContent(
      '<svg viewBox="0 0 10 10"><defs></defs><marker></marker><use href="#a"/><foreignObject></foreignObject></svg>',
    );
    for (const tag of ["<defs", "<marker", "<use", "<foreignobject", "<foreignObject"]) {
      assert.ok(!out.includes(tag), `${tag} survived: ${out}`);
    }
  });
});

describe("formatContent — legitimate infographics survive", () => {
  test("a representative inline SVG is preserved", () => {
    const out = formatContent(
      '<svg viewBox="0 0 100 100"><rect width="100" height="100" fill="red"/></svg>',
    );
    assert.ok(out.includes("<svg"), `svg dropped: ${out}`);
    assert.ok(out.includes("<rect"), `rect dropped: ${out}`);
    assert.ok(out.includes('width="100"'), `geometry dropped: ${out}`);
    assert.ok(out.includes('fill="red"'), `fill dropped: ${out}`);
    // sanitize-html lowercases attribute names. That is CORRECT and must not be
    // "fixed": HTML tree construction remaps viewbox -> viewBox for inline SVG
    // (verified with parse5), so responsive scaling still works in the browser.
    assert.ok(/viewbox="0 0 100 100"/i.test(out), `viewBox dropped: ${out}`);
  });

  test("the full shape/text vocabulary the agent draws with is preserved", () => {
    const out = formatContent(
      '<svg viewBox="0 0 200 100" role="img" aria-label="Flujo">' +
        "<title>Flujo</title><desc>Un flujo</desc>" +
        '<g transform="translate(5,5)" stroke="currentColor" stroke-width="2" stroke-dasharray="4 2">' +
        '<path d="M0 0 L10 10"/><circle cx="5" cy="5" r="3"/><ellipse cx="5" cy="5" rx="3" ry="2"/>' +
        '<line x1="0" y1="0" x2="9" y2="9"/><polyline points="0,0 5,5"/><polygon points="0,0 5,5 0,10"/>' +
        '<text x="5" y="9" text-anchor="middle" font-size="14" fill-opacity="0.6">Hola<tspan dx="2">!</tspan></text>' +
        "</g></svg>",
    );
    for (const tag of [
      "<title", "<desc", "<g", "<path", "<circle", "<ellipse",
      "<line", "<polyline", "<polygon", "<text", "<tspan",
    ]) {
      assert.ok(out.includes(tag), `${tag} was stripped: ${out}`);
    }
    assert.ok(out.includes('stroke="currentColor"'), `currentColor dropped: ${out}`);
    assert.ok(out.includes('fill-opacity="0.6"'), `fill-opacity dropped: ${out}`);
    assert.ok(out.includes('transform="translate(5,5)"'), `transform dropped: ${out}`);
  });

  test("aria-labelledby resolves — title/desc keep their id", () => {
    // The svg allowlist has always accepted aria-labelledby, but `id` was not
    // allowed on any element, so the IDREF could only ever dangle: the agent
    // emitted a labelled infographic and shipped one with no resolvable name.
    const out = formatContent(
      '<svg viewBox="0 0 10 10" role="img" aria-labelledby="t1 d1">' +
        '<title id="t1">Flujo</title><desc id="d1">Un flujo de tres pasos</desc>' +
        "</svg>",
    );
    assert.ok(out.includes('aria-labelledby="t1 d1"'), `aria-labelledby dropped: ${out}`);
    assert.ok(/<title id="t1"/.test(out), `title id dropped — IDREF dangles: ${out}`);
    assert.ok(/<desc id="d1"/.test(out), `desc id dropped — IDREF dangles: ${out}`);
  });

  test("id stays confined to title/desc", () => {
    // id is inert on title/desc because nothing in SVG_TAGS can reference one.
    // It must not spread to drawable elements, which is where a reference-based
    // bypass would need it.
    const out = formatContent(
      '<svg viewBox="0 0 10 10"><rect id="r1" width="5" height="5"/>' +
        '<g id="g1"><circle id="c1" cx="1" cy="1" r="1"/></g></svg>',
    );
    assert.ok(!out.includes('id="r1"'), `id leaked onto rect: ${out}`);
    assert.ok(!out.includes('id="g1"'), `id leaked onto g: ${out}`);
    assert.ok(!out.includes('id="c1"'), `id leaked onto circle: ${out}`);
    assert.ok(out.includes("<rect"), `rect itself dropped: ${out}`);
  });

  test("tspan can be vertically aligned like text", () => {
    // dominant-baseline was allowed on <text> but not <tspan>, so a baseline
    // shift inside a run of text was silently dropped mid-render.
    const out = formatContent(
      '<svg viewBox="0 0 10 10"><text x="1" y="1" dominant-baseline="middle">A' +
        '<tspan dx="2" dominant-baseline="central">B</tspan></text></svg>',
    );
    assert.ok(
      (out.match(/dominant-baseline/g) || []).length === 2,
      `dominant-baseline dropped from tspan: ${out}`,
    );
  });

  test("dashed strokes keep their phase", () => {
    const out = formatContent(
      '<svg viewBox="0 0 10 10"><line x1="0" y1="0" x2="9" y2="0" ' +
        'stroke="currentColor" stroke-dasharray="4 2" stroke-dashoffset="2"/></svg>',
    );
    assert.ok(out.includes('stroke-dasharray="4 2"'), `dasharray dropped: ${out}`);
    assert.ok(out.includes('stroke-dashoffset="2"'), `dashoffset dropped: ${out}`);
  });

  test("var() in a geometry attribute passes through untouched — deliberately", () => {
    // Characterisation test, not an endorsement. rx="var(--radius)" renders
    // SQUARE corners: geometry attributes parse as SVG data types, so var() is
    // never resolved and the attribute falls back to its default. See the long
    // note above formatContent for why this sanitizer does not police it —
    // wrong layer, --radius is per-client, and throwing would stop all
    // publishing for that client rather than block one bad infographic.
    //
    // If this test fails because someone taught the sanitizer to strip or
    // rewrite these, read that note first: a stripped attribute renders exactly
    // as badly, and substituting a constant overrides the client's radius_style.
    // The fix belongs in the drawing agent's prompt.
    const out = formatContent(
      '<svg viewBox="0 0 10 10"><rect x="1" y="1" width="8" height="8" ' +
        'rx="var(--radius)" fill="var(--accent)"/></svg>',
    );
    assert.ok(out.includes('rx="var(--radius)"'), `rx was altered: ${out}`);
    // The colour attribute in the same element is the contrast: there var()
    // genuinely resolves in the browser, which is what makes the bug invisible.
    assert.ok(out.includes('fill="var(--accent)"'), `fill was altered: ${out}`);
  });

  test("the figure/figcaption wrapper survives with its class", () => {
    const out = formatContent(
      '<figure class="article-infographic"><svg viewBox="0 0 10 10"></svg><figcaption>Pie</figcaption></figure>',
    );
    assert.ok(out.includes('class="article-infographic"'), `class dropped: ${out}`);
    assert.ok(out.includes("<figcaption>Pie</figcaption>"), `figcaption dropped: ${out}`);
  });

  test("interactive parts keep their title and detail, and nothing executable", () => {
    const out = formatContent(
      '<figure class="article-infographic"><svg viewBox="0 0 800 300">' +
        '<g class="infographic-part" data-title="Paso 1" data-detail="Tus &lt;b&gt;datos&lt;/b&gt;" onclick="alert(1)">' +
        '<text x="10" y="30" font-size="15">Paso 1</text></g></svg></figure>',
    );
    assert.ok(out.includes('class="infographic-part" data-title="Paso 1"'), out);
    assert.ok(out.includes('data-detail="Tus &lt;b&gt;datos&lt;/b&gt;"'), out);
    assert.ok(!out.includes("onclick"), out);
  });

  test("an infographic embedded in an article leaves the prose untouched", () => {
    const md = [
      "## Antes",
      "",
      "Parrafo previo.",
      "",
      '<figure class="article-infographic">',
      '<svg viewBox="0 0 10 10"><rect x="0" y="0" width="5" height="5" fill="currentColor"/></svg>',
      "<figcaption>Pie</figcaption>",
      "</figure>",
      "",
      "Parrafo posterior.",
      "",
      "## Preguntas frecuentes",
      "",
      "### Cuanto tarda?",
      "",
      "Poco.",
    ].join("\n");
    const out = formatContent(md);
    assert.ok(out.includes("<svg"), `svg dropped: ${out}`);
    assert.ok(out.includes("Parrafo previo."), "prose before the figure was lost");
    assert.ok(out.includes("Parrafo posterior."), "prose after the figure was lost");
    // The FAQ heading shape is a cross-repo contract: buildFaqLd() keys off it
    // to emit FAQPage JSON-LD, so an infographic must never disturb it.
    assert.ok(out.includes("<h2>Preguntas frecuentes</h2>"), `FAQ h2 changed: ${out}`);
    assert.ok(out.includes("<h3>Cuanto tarda?</h3>"), `FAQ h3 changed: ${out}`);
  });
});

describe("formatContent — pre-existing behaviour is unchanged", () => {
  test("ordinary markdown still renders", () => {
    const out = formatContent("## Titulo\n\nTexto con **negrita** y [enlace](/contacto).\n\n- uno\n- dos");
    assert.ok(out.includes("<h2>Titulo</h2>"));
    assert.ok(out.includes("<strong>negrita</strong>"));
    assert.ok(out.includes('<a href="/contacto">enlace</a>'));
    assert.ok(out.includes("<li>uno</li>"));
  });

  test("legacy plain text keeps its line breaks", () => {
    assert.equal(formatContent("Linea uno\nLinea dos"), "<p>Linea uno<br />Linea dos</p>\n");
  });

  test("non-SVG HTML injection is still blocked", () => {
    const out = formatContent('<img src=x onerror="alert(1)"> <iframe src="//evil.tld"></iframe>');
    assert.ok(!out.includes("onerror"), `onerror survived: ${out}`);
    assert.ok(!out.includes("<iframe"), `iframe survived: ${out}`);
    assert.ok(!out.includes("<img"), `img with disallowed src survived: ${out}`);
  });

  test("img is allowed only for this site's own uploaded images", () => {
    const allowed = formatContent('<img src="/uploads/ab12cd34.webp" alt="Diagrama">');
    assert.ok(allowed.includes('src="/uploads/ab12cd34.webp"'), `uploaded image stripped: ${allowed}`);
    assert.ok(allowed.includes('alt="Diagrama"'), `alt stripped: ${allowed}`);

    const external = formatContent('<img src="https://evil.tld/track.gif" alt="x">');
    assert.ok(!external.includes("<img"), `external src survived: ${external}`);

    const dataUri = formatContent('<img src="data:image/png;base64,abc" alt="x">');
    assert.ok(!dataUri.includes("<img"), `data: src survived: ${dataUri}`);

    const traversal = formatContent('<img src="/uploads/../../etc/passwd" alt="x">');
    assert.ok(!traversal.includes("<img"), `path traversal src survived: ${traversal}`);
  });

  test("links keep only the guide-buy class, and nothing else", () => {
    const out = formatContent('<a href="/productos/x" class="guide-buy site-btn evil" onclick="x()">Comprar</a>');
    assert.ok(out.includes('class="guide-buy"'), `guide-buy stripped: ${out}`);
    assert.ok(!out.includes("site-btn") && !out.includes("evil") && !out.includes("onclick"), out);
    const other = formatContent('<a href="/x" class="anything">x</a> <p class="guide-buy">p</p>');
    assert.ok(!other.includes("class="), `a class survived: ${other}`);
  });

  test("a catalogue image is allowed only when it is in the catalogue set", () => {
    const photo = "https://img.distributor.example/products/170753g.jpg";
    const catalogueImages = new Set([photo]);
    const md = `<img src="${photo}" alt="Plastificadora A3" width="320" loading="lazy">`;

    const kept = formatContent(md, { catalogueImages });
    assert.ok(kept.includes(`src="${photo}"`), `catalogue photo stripped: ${kept}`);
    assert.ok(kept.includes('width="320"') && kept.includes('loading="lazy"'), `size/lazy stripped: ${kept}`);

    // Without the set (pages, the panel preview, a site with no catalogue) the
    // same markup is stripped, exactly as before.
    assert.ok(!formatContent(md).includes("<img"), "catalogue photo kept with no set");

    // Membership is exact: another file on the same host, a query string, or an
    // http:// copy of a listed URL are all refused.
    const sameHost = formatContent('<img src="https://img.distributor.example/products/other.jpg" alt="x">', { catalogueImages });
    assert.ok(!sameHost.includes("<img"), `unlisted same-host image survived: ${sameHost}`);
    const withQuery = formatContent(`<img src="${photo}?x=1" alt="x">`, { catalogueImages });
    assert.ok(!withQuery.includes("<img"), `query-string variant survived: ${withQuery}`);
    const plainHttp = "http://img.distributor.example/products/170753g.jpg";
    const httpOut = formatContent(`<img src="${plainHttp}" alt="x">`, { catalogueImages: new Set([plainHttp]) });
    assert.ok(!httpOut.includes("<img"), `http catalogue image survived: ${httpOut}`);

    // Event handlers are still stripped from an allowed catalogue image.
    const handler = formatContent(`<img src="${photo}" alt="x" onerror="alert(1)">`, { catalogueImages });
    assert.ok(handler.includes("<img") && !handler.includes("onerror"), `onerror survived: ${handler}`);
  });

  test("empty and nullish input stay empty", () => {
    assert.equal(formatContent(""), "");
    assert.equal(formatContent(null), "");
    assert.equal(formatContent(undefined), "");
  });

  // El Infographic Engineer es un agente compartido con biglobster: un unico
  // prompt dibuja para los dos sitios. Depende de que ESTA forma exacta
  // sobreviva al saneador. Si alguien recorta la lista de etiquetas o de
  // atributos, el agente seguira publicando y el grafico desaparecera de la
  // pagina sin ningun error en ningun sitio, asi que se fija aqui.
  test("una infografia del formato estandar sobrevive entera", () => {
    const svg = [
      '<figure class="article-infographic">',
      '<svg viewBox="0 0 800 400" role="img" aria-labelledby="t d">',
      '<title id="t">Comparativa</title><desc id="d">Dos modalidades.</desc>',
      '<g fill="currentColor">',
      '<rect x="40" y="40" width="340" height="120" rx="8" fill="var(--bg-subtle)" stroke="var(--border)"/>',
      '<path d="M 8 0 h 324 a 8 8 0 0 1 8 8 v 52 h -340 z" fill="var(--accent)"/>',
      '<circle cx="60" cy="100" r="12"/><line x1="40" y1="180" x2="380" y2="180"/>',
      '<polygon points="175,170 185,170 180,176"/>',
      '<text x="60" y="80" font-size="16" font-weight="600" text-anchor="middle">Titulo',
      '<tspan x="60" dy="1.2em">Segunda linea</tspan></text>',
      "</g></svg>",
      "<figcaption>La conclusion.</figcaption></figure>",
    ].join("");

    const out = formatContent(svg);

    for (const tag of ["figure", "svg", "title", "desc", "g", "rect", "path",
                       "circle", "line", "polygon", "text", "tspan", "figcaption"]) {
      assert.ok(out.includes(`<${tag}`), `<${tag}> fue eliminado: ${out}`);
    }
    // viewBox sale en minusculas porque sanitize-html normaliza el nombre; el
    // parser de SVG en linea lo vuelve a mapear, asi que es correcto.
    assert.ok(/viewbox="0 0 800 400"/i.test(out), `viewBox eliminado: ${out}`);
    assert.ok(out.includes("article-infographic"), `la clase marcadora se perdio: ${out}`);
    assert.ok(out.includes("var(--bg-subtle)"), `los tokens de color se perdieron: ${out}`);
    assert.ok(out.includes("currentColor"), `currentColor se perdio: ${out}`);
    assert.ok(out.includes('font-size="16"'), `font-size se perdio: ${out}`);
    assert.ok(out.includes('text-anchor="middle"'), `text-anchor se perdio: ${out}`);
    assert.ok(out.includes('dy="1.2em"'), `dy se perdio: ${out}`);
  });

  // El agente ya NO escribe este centinela, precisamente por esto. Se fija el
  // comportamiento para que nadie lo reintroduzca creyendo que funciona.
  test("un comentario HTML no llega a la pagina", () => {
    const out = formatContent("<!-- infographic:auto -->\n\nTexto");
    assert.ok(!out.includes("infographic:auto"), `el comentario sobrevivio: ${out}`);
  });
});
