import { localizedPage } from "../src/i18n/page-data.js";

const base = localizedPage("cookies", "legal");
const TEXT = {
  es: {
    title: "Política de cookies",
    description: "Qué guarda este sitio web en tu navegador, para qué y durante cuánto tiempo. No usamos cookies de análisis, publicidad ni de terceros.",
  },
  de: {
    title: "Cookie-Richtlinie",
    description: "Was diese Website in Ihrem Browser speichert, zu welchem Zweck und wie lange. Wir verwenden keine Analyse-, Werbe- oder Drittanbieter-Cookies.",
  },
  en: {
    title: "Cookie policy",
    description: "What this website stores in your browser, for what purpose and for how long. We do not use analytics, advertising or third-party cookies.",
  },
  fr: {
    title: "Politique de cookies",
    description: "Ce que ce site web enregistre dans votre navigateur, dans quel but et pendant combien de temps. Nous n'utilisons pas de cookies d'analyse, de publicité ni de tiers.",
  },
};

export default {
  eleventyComputed: {
    ...base.eleventyComputed,
    title: (data) => TEXT[data.language.code].title,
    description: (data) => TEXT[data.language.code].description,
  },
};
