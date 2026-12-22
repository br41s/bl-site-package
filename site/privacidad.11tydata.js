import { localizedPage } from "../src/i18n/page-data.js";

const base = localizedPage("privacidad", "legal");
const TEXT = {
  es: {
    title: "Política de privacidad",
    description: "Qué datos personales tratamos, para qué, con qué base legal, a quién los comunicamos, cuánto tiempo los conservamos y cómo ejercer tus derechos.",
  },
  de: {
    title: "Datenschutzerklärung",
    description: "Welche personenbezogenen Daten wir verarbeiten, zu welchem Zweck, auf welcher Rechtsgrundlage, an wen wir sie übermitteln, wie lange wir sie speichern und wie Sie Ihre Rechte ausüben können.",
  },
  en: {
    title: "Privacy policy",
    description: "What personal data we process, for what purpose, on what legal basis, who we share it with, how long we keep it and how to exercise your rights.",
  },
  fr: {
    title: "Politique de confidentialité",
    description: "Quelles données personnelles nous traitons, dans quel but, sur quelle base juridique, à qui nous les communiquons, combien de temps nous les conservons et comment exercer vos droits.",
  },
};

export default {
  eleventyComputed: {
    ...base.eleventyComputed,
    title: (data) => TEXT[data.language.code].title,
    description: (data) => TEXT[data.language.code].description,
  },
};
