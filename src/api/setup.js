import { Router } from "express";
import { randomBytes } from "node:crypto";
import db, { getConfig, setConfig } from "../db/database.js";
import { requireAuth } from "../middleware/auth.js";
import { isAutomationRequest } from "../middleware/automation-key.js";
import { SUPPORTED_LANGUAGES } from "../i18n/languages.js";
import { LAYOUTS } from "../content/layouts.js";

const router = Router();

router.get("/status", (req, res) => {
  const configured = !!(
    process.env.PANEL_PASSWORD || getConfig("panel_password")
  );
  res.json({
    configured,
    company_name: getConfig("company_name") || "",
  });
});

router.post("/complete", (req, res) => {
  // First-run only. Once setup has completed once, `jwt_secret` lives in config
  // (set below, in both env- and wizard-password deploy modes), so its presence
  // is a reliable "already configured" flag. Without this guard the endpoint is
  // an unauthenticated takeover: anyone reaching the URL could reset the panel
  // password and overwrite the client's OpenRouter key. To reconfigure, use the
  // authenticated DELETE /api/setup/reset first.
  if (getConfig("jwt_secret")) {
    return res
      .status(409)
      .json({ error: "La instalación ya está configurada" });
  }

  // A pool instance is deployed blank ahead of a Site Launch sale
  // (hermes-sandbox hermes_cli/bl_rental_webhook.py) and waits, maybe for weeks,
  // on a public URL whose hostname Certificate Transparency logs publish the
  // moment it gets a certificate. Whoever completes setup first owns the site,
  // so an instance deployed with RENTAL_AUTOMATION_KEY accepts setup only from
  // BigLobster's automation. A manual install runs this wizard before the key
  // is set (ONBOARDING-INTERNO.md) and never meets the check.
  if (process.env.RENTAL_AUTOMATION_KEY && !isAutomationRequest(req)) {
    return res.status(403).json({
      error:
        "Esta instalación la configura BigLobster automáticamente. Para usar el asistente, quita RENTAL_AUTOMATION_KEY del entorno.",
    });
  }

  const {
    companyName,
    sector,
    panelPassword,
    openrouterApiKey,
    languages,
    defaultLanguage,
    siteStyle,
  } = req.body;

  if (!companyName || !sector || !panelPassword) {
    return res
      .status(400)
      .json({ error: "companyName, sector y panelPassword son obligatorios" });
  }
  if (panelPassword.length < 8) {
    return res
      .status(400)
      .json({ error: "La contraseña debe tener mínimo 8 caracteres" });
  }

  // Validate optional i18n/layout fields BEFORE any setConfig (a bad value must
  // not leave a half-configured install behind).
  let resolvedDefault = null;
  let resolvedLanguages = null;
  const languagesProvided = languages !== undefined;
  const defaultLanguageProvided = defaultLanguage !== undefined;

  if (languagesProvided || defaultLanguageProvided) {
    let langs;
    if (languagesProvided) {
      if (!Array.isArray(languages) || languages.length < 1) {
        return res.status(400).json({ error: "Idiomas no válidos" });
      }
      langs = languages.map((code) =>
        typeof code === "string" ? code.trim().toLowerCase() : "",
      );
    } else {
      // defaultLanguage given alone: languages = [it].
      const dl =
        typeof defaultLanguage === "string" ? defaultLanguage.trim().toLowerCase() : "";
      langs = [dl];
    }

    if (langs.some((code) => !code || !Object.prototype.hasOwnProperty.call(SUPPORTED_LANGUAGES, code))) {
      return res.status(400).json({ error: "Idioma no soportado" });
    }
    if (new Set(langs).size !== langs.length) {
      return res.status(400).json({ error: "Los idiomas no pueden repetirse" });
    }

    let def;
    if (defaultLanguageProvided) {
      def = typeof defaultLanguage === "string" ? defaultLanguage.trim().toLowerCase() : "";
      if (!def || !Object.prototype.hasOwnProperty.call(SUPPORTED_LANGUAGES, def)) {
        return res.status(400).json({ error: "Idioma por defecto no válido" });
      }
      if (!langs.includes(def)) {
        return res.status(400).json({ error: "El idioma por defecto debe estar en la lista de idiomas" });
      }
    } else {
      // languages provided but no defaultLanguage: reject (default must be one of them).
      return res.status(400).json({ error: "El idioma por defecto es obligatorio" });
    }

    resolvedDefault = def;
    // Normalised: default first, then the rest in the given order.
    resolvedLanguages = [def, ...langs.filter((code) => code !== def)];
  }

  let resolvedSiteStyle = "calida";
  if (siteStyle !== undefined) {
    if (typeof siteStyle !== "string" || !Object.prototype.hasOwnProperty.call(LAYOUTS, siteStyle)) {
      return res.status(400).json({ error: "Estilo no válido" });
    }
    resolvedSiteStyle = siteStyle;
  }

  setConfig("company_name", companyName);
  setConfig("sector", sector);
  // New installs get the Cálida look by default (DESIGN.md §2). An explicit
  // siteStyle from the wizard overrides it.
  setConfig("site_style", resolvedSiteStyle);
  setConfig("panel_password", panelPassword);
  if (openrouterApiKey) setConfig("openrouter_api_key", openrouterApiKey);

  // Only persist language config when it differs from a plain Spanish install
  // (no keys written = single-language Spanish, like today).
  if (resolvedLanguages && (resolvedLanguages.length > 1 || resolvedDefault !== "es")) {
    setConfig("default_language", resolvedDefault);
    setConfig("site_languages", resolvedLanguages.join(","));
  }

  if (!getConfig("jwt_secret")) {
    setConfig("jwt_secret", randomBytes(32).toString("hex"));
  }

  res.json({ success: true });
});

router.delete("/reset", requireAuth, (req, res) => {
  const reset = db.transaction(() => {
    db.prepare("DELETE FROM config").run();
    db.prepare("DELETE FROM articles").run();
    db.prepare("DELETE FROM chat_history").run();
    db.prepare("DELETE FROM contact_messages").run();
  });

  reset();

  res.json({ success: true });
});

export default router;
