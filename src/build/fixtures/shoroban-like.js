// A deploy shaped like Shoroban's (fleet/manifest.json: shoroban-prod): one
// language (Spanish), the original look (no site_style row), a synced
// catalogue with owned sheets, the B2B area, shipping zones, a bank transfer,
// the chat widget, Turnstile, the homepage game and a blog whose guides link
// the catalogue. Every value is invented; nothing here comes from the real
// instance. src/build/single-language-snapshot.test.js builds it and compares
// the HTML with a snapshot taken before a change, so a new feature cannot
// alter the pages of a client who has not switched it on.

export function seedShorobanLike(db) {
  const put = db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)");
  for (const [k, v] of Object.entries({
    company_name: "Papelería Ejemplo",
    sector: "Material de oficina",
    site_url: "https://tienda.example",
    accent_color: "#1d4ed8",
    hero_game: "1",
    b2b_enabled: "1",
    whatsapp_number: "34600000000",
    whatsapp_bot_enabled: "1",
    chat_widget_base_url: "https://chat.example",
    chat_widget_website_token: "tokenEjemplo123",
    turnstile_site_key: "0x4AAAAAAAexample",
    bank_holder: "Papelería Ejemplo S.L.",
    bank_iban: "ES9121000418450200051332",
    shipping_zones: JSON.stringify([
      { id: "peninsula", label: "Península", price_cents: 700 },
      { id: "baleares", label: "Baleares", price_cents: 1000 },
    ]),
    sales_shipping_text: "Envío en 24-48 h laborables.",
    legal_name: "Papelería Ejemplo S.L.",
    legal_id: "B00000000",
    legal_address: "Calle Mayor 1, 28001 Madrid",
    legal_email: "hola@tienda.example",
    legal_registry: "Registro Mercantil de Madrid, tomo 1, folio 1, hoja M-1",
    biz_street: "Calle Mayor 1",
    biz_city: "Madrid",
    biz_postal_code: "28001",
    biz_phone: "910 000 000",
    biz_hours: "L-V 9:00-14:00 y 16:30-20:00",
    biz_instagram: "https://instagram.com/ejemplo",
    biz_facebook: "https://facebook.com/ejemplo",
    page_index_title: "Todo para tu *oficina*",
    page_index_subtitle: "Material de oficina y papelería",
    page_index_desc: "Más de veinte mil productos con envío rápido.",
    page_index_body: "## Por qué comprar aquí\n\nAtención cercana y precios de catálogo.",
    page_quienes_title: "Quiénes somos",
    page_quienes_desc: "Una papelería de barrio desde 1990.\n\n### Ana\n\nAtención al cliente.",
    page_servicios_title: "Servicios",
    page_servicios_subtitle: "Para empresas y particulares",
    page_servicios_desc: "### Impresión\n\nCopias y encuadernación.\n\n### Reparto\n\nA domicilio.",
    page_contacto_title: "Contacto",
    page_contacto_subtitle: "Te respondemos en el día",
    page_contacto_desc: "Escríbenos o ven a vernos.",
    page_blog_title: "Guías",
  })) put.run(k, v);

  const product = db.prepare(
    `INSERT INTO products (sku, slug, name, description, category, brand, search_text,
       price_cents, stock_qty, image_url, feed_active, active, vat_rate, created_at, updated_at)
     VALUES (@sku, @slug, @name, @description, @category, @brand, '', @price_cents, @stock_qty,
       @image_url, 1, @active, 21, @created_at, @created_at)`,
  );
  const items = [
    ["1001", "Bolígrafo azul", "Escritura", "BIC", 120, 50],
    ["1002", "Bolígrafo negro", "Escritura", "BIC", 120, 0],
    ["1003", "Rotulador fluorescente", "Escritura", "Stabilo", 95, 20],
    ["2001", "Paquete de folios A4", "Papel", "Navigator", 599, 100],
    ["2002", "Cuaderno espiral", "Papel", "Oxford", 350, 12],
    ["3001", "Archivador de palanca", "Archivo", "Esselte", 410, 8],
    ["3002", "Carpeta de gomas", "Archivo", "Grafoplas", 180, 30],
    ["4001", "Grapadora de sobremesa", "Oficina", "Rapid", 1290, 4],
  ];
  items.forEach(([sku, name, category, brand, price_cents, stock_qty], i) => {
    product.run({
      sku,
      slug: `${sku}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      name,
      description: `<p>${name} de uso diario.</p>`,
      category,
      brand,
      price_cents,
      stock_qty,
      image_url: `https://img.example/${sku}.jpg`,
      active: sku === "3002" ? 0 : 1,
      created_at: `2026-0${(i % 8) + 1}-15 10:00:00`,
    });
  });
  db.prepare(
    "INSERT INTO product_features (sku, name, value, position) VALUES ('1001', 'Color', 'Azul', 0), ('1001', 'Punta', '1 mm', 1)",
  ).run();
  db.prepare(
    "INSERT INTO product_images (sku, url, position) VALUES ('1001', 'https://img.example/1001-b.jpg', 1)",
  ).run();
  db.prepare(
    "INSERT INTO product_documents (sku, url, label, position) VALUES ('4001', 'https://img.example/4001.pdf', 'Ficha técnica', 0)",
  ).run();
  db.prepare(
    "INSERT INTO product_content (sku, display_name, description_md, status) VALUES ('2001', 'Folios A4 de 80 g, paquete de 500', 'Papel **blanco** para impresora.', 'owned')",
  ).run();

  const article = db.prepare(
    "INSERT INTO articles (title, slug, content, excerpt, status, cta_url, cta_label, badges, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  for (let i = 1; i <= 13; i++) {
    const date = `2026-${String((i % 9) + 1).padStart(2, "0")}-1${i % 9} 09:00:00`;
    article.run(
      `Guía ${i}`,
      `guia-${i}`,
      `## Qué elegir\n\nTexto de la guía ${i}.\n\n<p><a href="/productos/1001-bol-grafo-azul" class="guide-buy">Comprar</a></p>\n\n## Preguntas frecuentes\n\n### ¿Envío?\n\nSí.\n\n### ¿Factura?\n\nSí.`,
      `Resumen ${i}`,
      i === 13 ? "draft" : "published",
      i === 1 ? "/productos/2001-paquete-de-folios-a4" : null,
      i === 1 ? "Ver folios" : null,
      "Guía, Oficina",
      date,
      date,
    );
  }
}
