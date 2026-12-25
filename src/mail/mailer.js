import { setTimeout as sleep } from "node:timers/promises";
import nodemailer from "nodemailer";
import { getConfig } from "../db/database.js";

// Single outbound-mail pathway for the whole instance. Both the public contact
// form (src/api/contact.js) and the authenticated notify endpoint
// (src/api/site.js) go through here, so there is one place that knows how SMTP
// is resolved (env var, panel config, then the pool relay) and one place that can be
// swapped if a client ever needs a different transport.

// Three tiers, first complete one wins:
//   1. SMTP_* env vars, field by field over the panel's smtp_* (as always: an
//      env var wins over the value the client saved, so a host-level override
//      doesn't need a panel edit);
//   2. the client's own panel SMTP (same mixing);
//   3. RELAY_SMTP_*, the shared relay a hosting pool hands every instance so a
//      new site can send mail before its owner configures anything. It only
//      applies while tiers 1+2 are incomplete, so a client who sets up their
//      own SMTP takes over without anyone removing the relay.
// `from` is the sender address. A relay login is usually not a valid sender
// (Brevo's is …@smtp-brevo.com), hence SMTP_FROM / RELAY_SMTP_FROM; without
// one the login is the sender, as before.
export function getMailSettings() {
  const own = {
    host: process.env.SMTP_HOST || getConfig("smtp_host") || "",
    port: parseInt(process.env.SMTP_PORT || getConfig("smtp_port") || "587", 10),
    user: process.env.SMTP_USER || getConfig("smtp_user") || "",
    pass: process.env.SMTP_PASS || getConfig("smtp_pass") || "",
  };
  const relay = {
    host: process.env.RELAY_SMTP_HOST || "",
    port: parseInt(process.env.RELAY_SMTP_PORT || "587", 10),
    user: process.env.RELAY_SMTP_USER || "",
    pass: process.env.RELAY_SMTP_PASS || "",
  };
  const relayed = !isSmtpConfigured(own) && isSmtpConfigured(relay);
  const smtp = relayed ? relay : own;
  const from = (relayed ? process.env.RELAY_SMTP_FROM : process.env.SMTP_FROM) || smtp.user;
  return {
    ...smtp,
    from,
    relayed,
    notifyEmail: process.env.NOTIFY_EMAIL || getConfig("notify_email") || "",
  };
}

// The From header for a send: a display name (always the company's, see
// ownerNoticeName) over the instance's sender address. An object, not a
// `"name" <addr>` string, so nodemailer does the quoting: the name can be
// visitor input, and a stray quote must not turn into a second address.
export function fromHeader(settings, displayName) {
  const name = String(displayName || "").replace(/[\r\n]/g, " ").trim() || "Web";
  return { name, address: settings.from };
}

// The display name of a notice to the site's owner (a contact message, an
// order). Never the visitor's own name: one sender address under a different
// name on every message is what Gmail reads as spoofing, and it put the owner
// notices of every pool site in spam (2026-12-21). The visitor goes in the
// subject and the Reply-To instead.
export function ownerNoticeName(companyName, kind) {
  return `${String(companyName || "").trim() || "Web"} · ${kind}`;
}

// Presence checks, deliberately split from the values. GET /api/site/status
// reports these two booleans and never the settings themselves — a monitoring
// caller needs to know whether mail can go out, not who it goes to or with
// which password.
export function isSmtpConfigured(settings = getMailSettings()) {
  return !!(settings.host && settings.user && settings.pass);
}

// Mail to an address a visitor typed (the contact form's copy, an order's
// confirmation) goes out only through the instance's own SMTP, never the shared
// relay: on the relay, a form that mails whatever address and text a stranger
// submits would turn the pool's sender into a spam tool for every site at once.
// The legal pages and the chat promise those copies only when this is true.
export function canMailVisitors(settings = getMailSettings()) {
  return isSmtpConfigured(settings) && !settings.relayed;
}

export function isNotifyEmailConfigured(settings = getMailSettings()) {
  return !!settings.notifyEmail;
}

// Sends and throws on failure. Callers decide what to do with the error:
// the contact form swallows it (a visitor must not see the client's SMTP
// problems), the notify endpoint surfaces it (its caller is a monitoring
// agent that exists to find exactly this).
// Reply-To is often visitor input (the forms do not validate the address): it is
// set only for one plain address, so a comma or a newline cannot add recipients
// or headers.
export function isPlainAddress(value) {
  return typeof value === "string" && /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(value);
}

// A connection refused or unroutable at once is tried again: on 2026-12-24 the
// route to the relay was down for seconds and an owner notice was lost. Only
// syscall "connect" counts, which is before any SMTP dialogue, so a retry can
// never send a message twice. nodemailer reports a reset in mid-session as
// ESOCKET too, but with syscall "read" or "write". Its connection timeout has no
// syscall and is not retried: it already took 10 s. The pauses stay short
// because a visitor's form, or Hermes' 15 s request, is waiting.
const CONNECT_RETRY_PAUSES_MS = [1000, 3000];

async function sendWithRetry(transporter, message, pauses) {
  for (const pause of pauses) {
    try {
      return await transporter.sendMail(message);
    } catch (err) {
      if (err?.syscall !== "connect") throw err;
      await sleep(pause);
    }
  }
  return transporter.sendMail(message);
}

export async function sendMail({ from, to, bcc, replyTo, subject, text, html }, settings = getMailSettings(), retryPauses = CONNECT_RETRY_PAUSES_MS) {
  const transporter = nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.port === 465,
    auth: { user: settings.user, pass: settings.pass },
    // A blocked port must fail in seconds, not hang for nodemailer's default
    // 2 minutes: the Netcup server drops outbound 587 and 465 (2026-12-06).
    connectionTimeout: 10_000,
  });

  const message = { from, to, subject, text, html, bcc, ...(isPlainAddress(replyTo) ? { replyTo } : {}) };
  await sendWithRetry(transporter, message, retryPauses);
}

// Outcome of the most recent contact-form notification attempt.
//
// The contact form answers {success:true} whether or not the e-mail actually
// left the building (a visitor must not be shown the client's SMTP failures),
// which historically made a silently broken mailer invisible from outside the
// instance — leads persisted, notifications vanished. Recording the outcome
// here lets GET /api/site/status expose it.
//
// Error *class* only (nodemailer's code, e.g. "EAUTH"), never the message:
// SMTP servers routinely echo the username back in a rejection string, and
// this field is read by an external caller.
//
// In-memory on purpose. It describes the running process, and persisting it
// would mean a config write on every contact submission — which triggers
// scheduleRebuild(). A restart resets it to null, which reads as "no attempt
// observed yet", not as "healthy".
let lastContactEmail = null;

export function recordContactEmailResult(ok, err) {
  lastContactEmail = {
    at: new Date().toISOString(),
    ok,
    error: ok ? null : err?.code || err?.name || "unknown",
  };
}

export function getLastContactEmail() {
  return lastContactEmail ? { ...lastContactEmail } : null;
}

// Same tracking, for the confirmation copy sent back to the visitor
// (src/api/contact.js). A separate slot from lastContactEmail above: the two
// sends go to different recipients over the same SMTP settings and can fail
// independently — conflating them would hide which one actually broke.
let lastVisitorEmail = null;

export function recordVisitorEmailResult(ok, err) {
  lastVisitorEmail = {
    at: new Date().toISOString(),
    ok,
    error: ok ? null : err?.code || err?.name || "unknown",
  };
}

export function getLastVisitorEmail() {
  return lastVisitorEmail ? { ...lastVisitorEmail } : null;
}

// Test seam only — the module-level state above would otherwise leak between
// test cases.
export function _resetLastContactEmail() {
  lastContactEmail = null;
  lastVisitorEmail = null;
}
