import { localizedPage } from "../src/i18n/page-data.js";

const base = localizedPage("aviso_legal", "legal");
const TEXT = {
  es: {
    title: "Aviso legal",
    description: "Aviso legal: datos identificativos del titular del sitio web, condiciones de uso, propiedad intelectual y legislación aplicable.",
  },
  de: {
    title: "Impressum",
    description: "Impressum: Angaben zum Inhaber der Website, Nutzungsbedingungen, geistiges Eigentum und anwendbares Recht.",
  },
  en: {
    title: "Legal notice",
    description: "Legal notice: identifying details of the website owner, terms of use, intellectual property and applicable law.",
  },
  fr: {
    title: "Mentions légales",
    description: "Mentions légales : identification du titulaire du site web, conditions d'utilisation, propriété intellectuelle et droit applicable.",
  },
};

export default {
  eleventyComputed: {
    ...base.eleventyComputed,
    title: (data) => TEXT[data.language.code].title,
    description: (data) => TEXT[data.language.code].description,
  },
};
