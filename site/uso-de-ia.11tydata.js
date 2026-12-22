import { localizedPage } from "../src/i18n/page-data.js";

const base = localizedPage("uso_ia", "legal");
const TEXT = {
  es: {
    title: "Uso de inteligencia artificial",
    description: "Cómo se usa la inteligencia artificial en este sitio web: qué contenidos se generan con asistencia de IA, dónde interviene una persona y transparencia conforme al artículo 50 del Reglamento (UE) 2024/1689.",
  },
  de: {
    title: "Einsatz künstlicher Intelligenz",
    description: "Wie künstliche Intelligenz auf dieser Website eingesetzt wird: welche Inhalte mit KI-Unterstützung erstellt werden, wo eine Person eingreift, und Transparenz gemäß Artikel 50 der Verordnung (EU) 2024/1689.",
  },
  en: {
    title: "Use of artificial intelligence",
    description: "How artificial intelligence is used on this website: which content is generated with AI assistance, where a person is involved, and transparency in accordance with Article 50 of Regulation (EU) 2024/1689.",
  },
  fr: {
    title: "Usage de l'intelligence artificielle",
    description: "Comment l'intelligence artificielle est utilisée sur ce site web : quels contenus sont générés avec l'aide de l'IA, où une personne intervient, et transparence conformément à l'article 50 du règlement (UE) 2024/1689.",
  },
};

export default {
  eleventyComputed: {
    ...base.eleventyComputed,
    title: (data) => TEXT[data.language.code].title,
    description: (data) => TEXT[data.language.code].description,
  },
};
