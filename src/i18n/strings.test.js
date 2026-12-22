import { describe, it } from "node:test";
import assert from "node:assert/strict";
import es from "./strings/es.js";
import de from "./strings/de.js";
import en from "./strings/en.js";
import fr from "./strings/fr.js";
import { stringsFor } from "./strings/index.js";

describe("i18n strings", () => {
  it("es/de/en/fr have identical key sets", () => {
    const esKeys = Object.keys(es).sort();
    const deKeys = Object.keys(de).sort();
    const enKeys = Object.keys(en).sort();
    assert.deepEqual(deKeys, esKeys);
    assert.deepEqual(enKeys, esKeys);
    assert.deepEqual(Object.keys(fr).sort(), esKeys);
  });

  it("no empty value", () => {
    for (const [lang, dict] of Object.entries({ es, de, en, fr })) {
      for (const [key, value] of Object.entries(dict)) {
        assert.equal(typeof value, "string", `${lang}.${key} type`);
        assert.ok(value.length > 0, `${lang}.${key} empty`);
      }
    }
  });

  it("es values match the current template texts (spot checks)", () => {
    assert.equal(es.nav_home, "Inicio");
    assert.equal(es.nav_about, "Quiénes somos");
    assert.equal(es.nav_services, "Servicios");
    assert.equal(es.nav_contact, "Contacto");
    assert.equal(es.nav_blog, "Blog");
    assert.equal(es.nav_catalogue, "Catálogo");
    assert.equal(es.nav_cart, "Carrito");
    assert.equal(es.nav_theme, "Cambiar tema");
    assert.equal(es.nav_menu, "Menú");
    assert.equal(es.hero_catalogue, "Ver catálogo");
    assert.equal(es.hero_contact, "Contactar");
    assert.equal(es.hero_call, "Llámanos");
    assert.equal(es.home_services_all, "Ver todos los servicios");
    assert.equal(es.home_services_more, "Ver servicios");
    assert.equal(es.home_about_link, "Conocer al equipo");
    assert.equal(es.home_posts_title, "Últimas publicaciones");
    assert.equal(es.home_posts_all_short, "Ver todas");
    assert.equal(es.home_posts_all, "Ver todas las publicaciones");
    assert.equal(es.home_cta_title, "¿Hablamos?");
    assert.equal(es.construction_title, "Página en construcción");
    assert.equal(es.construction_text, "Estamos preparando esta página. Vuelve pronto.");
    assert.equal(es.back_home, "Volver al inicio");
    assert.equal(es.contact_where, "Dónde estamos");
    assert.equal(es.contact_phone, "Teléfono");
    assert.equal(es.contact_hours, "Horario");
    assert.equal(es.form_name, "Nombre");
    assert.equal(es.form_email, "Email");
    assert.equal(es.form_message, "Mensaje");
    assert.equal(es.form_controller, "Responsable:");
    assert.equal(es.form_send, "Enviar");
    assert.equal(es.footer_ai_notice, "Parte de los contenidos de este sitio se generan con asistencia de inteligencia artificial.");
    assert.equal(es.footer_ai_more, "Más información");
    assert.equal(es.notfound_title, "Página no encontrada");
    assert.equal(es.notfound_desc, "Esta página no existe o ha cambiado de dirección.");
    assert.equal(es.whatsapp_label, "Contactar por WhatsApp");
  });

  it("stringsFor falls back to es", () => {
    assert.equal(stringsFor("de").nav_about, "Über uns");
    assert.equal(stringsFor("en").nav_about, "About us");
    assert.equal(stringsFor("fr").nav_about, "Qui sommes-nous");
    assert.equal(stringsFor("xx").nav_about, "Quiénes somos");
  });
});
