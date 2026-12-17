// How the panel names each content key: in the agent's before/after preview
// and in Mi sitio → Páginas → Historial de cambios. One list for both, so a
// key the agent can edit always has a name the customer recognises.
export const KEY_LABELS = {
  page_index_title: "Inicio · título",
  page_index_subtitle: "Inicio · subtítulo",
  page_index_desc: "Inicio · texto del héroe",
  page_index_body: "Inicio · cuerpo",
  page_index_highlights: "Inicio · puntos destacados",
  page_index_image_alt: "Inicio · texto alternativo de la imagen",
  page_quienes_title: "Quiénes somos · título",
  page_quienes_subtitle: "Quiénes somos · subtítulo",
  page_quienes_desc: "Quiénes somos · texto",
  page_quienes_image_alt: "Quiénes somos · texto alternativo de la imagen",
  page_servicios_title: "Servicios · título",
  page_servicios_subtitle: "Servicios · subtítulo",
  page_servicios_desc: "Servicios · texto",
  page_servicios_image_alt: "Servicios · texto alternativo de la imagen",
  page_contacto_title: "Contacto · título",
  page_contacto_subtitle: "Contacto · subtítulo",
  page_contacto_desc: "Contacto · texto",
  page_contacto_image_alt: "Contacto · texto alternativo de la imagen",
  page_blog_title: "Blog · título",
  page_blog_subtitle: "Blog · subtítulo",
  biz_hours: "Horario (chip de la portada)",
  sector: "Sector (chip de la portada)",
  servicios_blocks: "Servicios · bloques (resumen, socio, tarjetas y botón)",
  shop_vendidos_title: "Tienda · título «Lo más vendido»",
  shop_destacados_title: "Tienda · título «Destacados»",
  shop_novedades_title: "Tienda · título «Novedades»",
  shop_categorias_title: "Tienda · título de categorías",
  shop_marcas_title: "Tienda · título de marcas",
};

// Translations carry the same label plus the language.
export function contentLabel(key, lang = "") {
  const base = KEY_LABELS[key] || key;
  return lang ? `${base} (${lang})` : base;
}
