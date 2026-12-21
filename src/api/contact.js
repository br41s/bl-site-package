import { Router } from "express";
import db, { getConfig } from "../db/database.js";
import { requireAuth, verifyRequestToken } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import {
  canMailVisitors,
  fromHeader,
  ownerNoticeName,
  getMailSettings,
  isSmtpConfigured,
  isNotifyEmailConfigured,
  sendMail,
  recordContactEmailResult,
  recordVisitorEmailResult,
} from "../mail/mailer.js";
import { isTurnstileConfigured, verifyTurnstileToken } from "../turnstile.js";
import { spamReason } from "../spam.js";
import { asyncHandler } from "../middleware/async-handler.js";

const router = Router();

// Public endpoint: cap volume to blunt spam/DB-flooding.
const contactLimiter = rateLimit({ windowMs: 60 * 1000, max: 10 });

const MAX_NAME = 200;
const MAX_EMAIL = 200;
const MAX_MESSAGE = 5000;

// Thrown inside the test-mode transaction so better-sqlite3 rolls it back.
// Catching only this keeps a real DB error propagating to asyncHandler.
const TEST_ROLLBACK = Symbol("test-rollback");

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// GET /api/contact — inbox del panel
router.get("/", requireAuth, (req, res) => {
  const messages = db
    .prepare(
      "SELECT id, name, email, message, created_at FROM contact_messages ORDER BY datetime(created_at) DESC, id DESC",
    )
    .all();

  res.json({ messages });
});

// DELETE /api/contact/:id — borrar un mensaje desde el panel (derecho de
// supresión). Sin esto la única forma era tocar la base de datos.
router.delete("/:id", requireAuth, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "id no válido" });
  const { changes } = db.prepare("DELETE FROM contact_messages WHERE id = ?").run(id);
  if (!changes) return res.status(404).json({ error: "Mensaje no encontrado" });
  res.json({ success: true });
});

// POST /api/contact — formulario público
router.post("/", contactLimiter, asyncHandler(async (req, res) => {
  const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
  const email = typeof req.body.email === "string" ? req.body.email.trim() : "";
  const message =
    typeof req.body.message === "string" ? req.body.message.trim() : "";

  // Test mode is requested only by a strict boolean. A string "true" is a
  // normal public submission (Turnstile and spam gate included), so a bot that
  // guesses the flag still gets the public path.
  const isTest = req.body.test === true;
  if (isTest && !verifyRequestToken(req)) {
    return res.status(401).json({ error: "test_mode_requires_auth" });
  }

  if (!name || !email || !message) {
    return res
      .status(400)
      .json({ error: "name, email y message son obligatorios" });
  }

  if (
    name.length > MAX_NAME ||
    email.length > MAX_EMAIL ||
    message.length > MAX_MESSAGE
  ) {
    return res.status(400).json({ error: "Uno de los campos es demasiado largo" });
  }

  // Turnstile is opt-in (see src/turnstile.js): an instance with no keys
  // configured skips this block entirely, so the form keeps working exactly
  // as before on a deploy that hasn't set it up. The maintenance agent holds a
  // panel session, so its test request skips the widget too.
  if (!isTest && isTurnstileConfigured()) {
    const turnstileToken =
      typeof req.body.turnstile_token === "string" ? req.body.turnstile_token : "";
    const verified = await verifyTurnstileToken(turnstileToken);
    if (!verified) {
      return res
        .status(400)
        .json({ error: "No se pudo verificar que no eres un robot. Inténtalo de nuevo." });
    }
  }

  const reason = isTest ? "" : spamReason({ name, message, raw: req.body });
  if (reason) {
    // Same response as a real submission: an error would tell the bot what to
    // change. Not stored either, so the panel inbox stays clean.
    // WARN with the sender: if the filter ever drops a real customer, this line
    // is the only trace of them. JSON.stringify because email is unvalidated
    // here and a newline in it could forge a log line.
    console.warn(`Contacto descartado como spam (${reason}) de ${JSON.stringify(email)}, sin guardar ni enviar`);
    return res.json({ success: true });
  }

  const insertMessage = () =>
    db.prepare(
      "INSERT INTO contact_messages (name, email, message) VALUES (?, ?, ?)",
    ).run(name, email, message);

  // Test mode proves the write without keeping it: the row goes in and the
  // transaction is rolled back, so no lead is invented and the AUTOINCREMENT
  // counter rolls back with it.
  let persisted = true;
  if (isTest) {
    try {
      db.transaction(() => {
        persisted = insertMessage().changes === 1;
        throw TEST_ROLLBACK;
      })();
    } catch (err) {
      if (err !== TEST_ROLLBACK) throw err;
    }
  } else {
    insertMessage();
  }

  const settings = getMailSettings();

  if (isTest) {
    let owner_email = { sent: false, error: null };
    if (isSmtpConfigured(settings) && isNotifyEmailConfigured(settings)) {
      const companyName = getConfig("company_name") || "Web";
      const testIntro =
        "Prueba automática diaria del mantenimiento de BigLobster: el formulario de contacto de tu web ha recibido, guardado y enviado este mensaje correctamente.";
      const testHint =
        "No requiere respuesta. Puedes filtrar estos correos por el asunto «TEST:».";
      try {
        await sendMail(
          {
            from: fromHeader(settings, ownerNoticeName(companyName, "Formulario web")),
            to: settings.notifyEmail,
            replyTo: email,
            subject: `TEST: el formulario funciona — ${companyName}`,
            text: `${testIntro}\n${testHint}\n\nNombre: ${name}\nEmail: ${email}\n\nMensaje:\n${message}`,
            html: `<p>${escapeHtml(testIntro)}</p><p>${escapeHtml(testHint)}</p><hr><p><strong>Nombre:</strong> ${escapeHtml(name)}</p><p><strong>Email:</strong> ${escapeHtml(email)}</p><hr><p>${escapeHtml(message).replace(/\n/g, "<br>")}</p>`,
          },
          settings,
        );
        owner_email = { sent: true, error: null };
      } catch (err) {
        // Error class only: SMTP rejections routinely echo the username back.
        owner_email = { sent: false, error: err.code || err.name || "send_failed" };
      }
    } else {
      owner_email = { sent: false, error: "smtp_not_configured" };
    }
    // No visitor copy and no recordContactEmailResult / recordVisitorEmailResult:
    // a test must not overwrite the real leads' status shown in /api/site/status.
    return res.json({ success: true, test: true, persisted, owner_email });
  }

  if (isSmtpConfigured(settings) && isNotifyEmailConfigured(settings)) {
    try {
      await sendMail(
        {
          from: fromHeader(settings, ownerNoticeName(getConfig("company_name"), "Formulario web")),
          to: settings.notifyEmail,
          replyTo: email,
          subject: `Nuevo mensaje de contacto de ${name}`,
          text: `Nombre: ${name}\nEmail: ${email}\n\nMensaje:\n${message}`,
          html: `<p><strong>Nombre:</strong> ${escapeHtml(name)}</p><p><strong>Email:</strong> ${escapeHtml(email)}</p><hr><p>${escapeHtml(message).replace(/\n/g, "<br>")}</p>`,
        },
        settings,
      );
      recordContactEmailResult(true);
    } catch (err) {
      // The visitor still gets {success:true}: the message is already stored,
      // and the client's SMTP problems are not theirs to see. The failure is
      // recorded so GET /api/site/status can report it — before that existed,
      // a silently broken mailer only showed up in the container logs.
      console.error("Error enviando email de notificación:", err.message);
      recordContactEmailResult(false, err);
    }
  }

  // Confirmation copy back to the visitor, so they have proof the message went
  // through. Independent of notify_email (that's the owner's address) — only
  // needs SMTP itself configured. Swallowed on failure like the owner
  // notification above: a visitor must not see the client's SMTP problems, and
  // the message is already stored either way.
  if (canMailVisitors(settings)) {
    try {
      const companyName = getConfig("company_name") || "Web";
      await sendMail(
        {
          from: fromHeader(settings, companyName),
          to: email,
          subject: `Hemos recibido tu mensaje — ${companyName}`,
          text: `Hola ${name},\n\nHemos recibido tu mensaje y te responderemos lo antes posible.\n\nCopia de tu mensaje:\n${message}\n\n— ${companyName}`,
          html: `<p>Hola ${escapeHtml(name)},</p><p>Hemos recibido tu mensaje y te responderemos lo antes posible.</p><p><strong>Copia de tu mensaje:</strong></p><p>${escapeHtml(message).replace(/\n/g, "<br>")}</p><p>— ${escapeHtml(companyName)}</p>`,
        },
        settings,
      );
      recordVisitorEmailResult(true);
    } catch (err) {
      console.error("Error enviando confirmación al visitante:", err.message);
      recordVisitorEmailResult(false, err);
    }
  }

  res.json({ success: true });
}));

export default router;
