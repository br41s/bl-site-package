export const LAYOUTS = {
  clasico: {
    label: "Clásico",
    accent: "",
    radius: { sharp: "4px", rounded: "16px" },
    sheets: [],
  },
  calida: {
    label: "Cálida",
    accent: "#1a7e6f",
    radius: { sharp: "12px", rounded: "32px" },
    sheets: ["/fonts/fonts-calida.css", "/style-calida.css"],
  },
  editorial: {
    label: "Editorial",
    accent: "#9a3412",
    radius: { sharp: "0px", rounded: "8px" },
    sheets: ["/style-editorial.css"],
  },
  studio: {
    label: "Studio",
    accent: "#e4572e",
    radius: { sharp: "0px", rounded: "20px" },
    sheets: ["/fonts/fonts-calida.css", "/style-studio.css"],
  },
  despacho: {
    label: "Despacho",
    accent: "#1e3a5f",
    radius: { sharp: "4px", rounded: "14px" },
    sheets: ["/style-despacho.css"],
  },
};

export function normalizeLayout(siteStyle) {
  return siteStyle && LAYOUTS[siteStyle] ? siteStyle : "clasico";
}
