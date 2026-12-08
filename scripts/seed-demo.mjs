#!/usr/bin/env node
// Fills a bl-site-package instance with complete fictitious demo content
// through the panel's own HTTP API. Safe by default: dry run unless --write.
// Idempotent: a second run reports 0 created / 0 updated.
//
// Secrets come only from env (SEED_PANEL_PASSWORD / FLEET_PASSWORD_BLCLIENTE,
// optional SEED_AUTOMATION_KEY, optional SITE_ACCESS_USER+SITE_ACCESS_PASSWORD).
// Never passed as CLI args, never printed, never written to disk.
// Do not run two instances at once: concurrent runs could double-create posts.

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import sharp from "sharp";
import { DEMO } from "./seed-demo-content.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

const POST_COMPARE_FIELDS = [
  "title",
  "content",
  "excerpt",
  "status",
  "cta_url",
  "cta_label",
  "image_url",
  "image_alt",
  "badges",
];

// --- pure helpers (exported for tests) --------------------------------------

export function usageError(message) {
  const err = new Error(message);
  err.code = "USAGE";
  return err;
}

export function parseArgs(argv) {
  let baseUrl = "";
  let write = false;
  let lang = "es";
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--write") {
      write = true;
      continue;
    }
    if (a === "--lang") {
      const v = argv[++i];
      if (v === undefined) throw usageError("--lang requiere un valor");
      lang = v;
      continue;
    }
    if (a.startsWith("--lang=")) {
      lang = a.slice("--lang=".length);
      continue;
    }
    if (a.startsWith("--")) throw usageError(`flag desconocida: ${a}`);
    if (baseUrl) throw usageError("solo se acepta una URL");
    baseUrl = a;
  }
  if (!baseUrl) throw usageError("falta la URL base");
  baseUrl = baseUrl.replace(/\/+$/, "");
  if (!/^https?:\/\//.test(baseUrl)) throw usageError("la URL debe ser http(s)");
  if (lang !== "es") throw usageError(`idioma no soportado: ${lang}`);
  return { baseUrl, write, lang };
}

export function diffTexts(current, target) {
  const changed = {};
  const unchanged = [];
  for (const [key, value] of Object.entries(target)) {
    if ((current?.[key] ?? null) === value) unchanged.push(key);
    else changed[key] = value;
  }
  return { changed, unchanged };
}

function normalize(v) {
  return v === null || v === undefined ? "" : String(v);
}

export function planPosts(existing, demo) {
  const create = [];
  const update = [];
  const unchanged = [];
  const matched = new Set();
  const byTitle = new Map();
  for (const p of existing) byTitle.set(p.title, p);

  for (const post of demo) {
    const ex = byTitle.get(post.title);
    if (!ex) {
      create.push(post);
      continue;
    }
    matched.add(ex.id);
    const differs = POST_COMPARE_FIELDS.some(
      (f) => normalize(ex[f]) !== normalize(post[f]),
    );
    if (differs) update.push({ id: ex.id, post });
    else unchanged.push(post);
  }

  const leftAlone = existing.filter((p) => !matched.has(p.id));
  return { create, update, unchanged, leftAlone };
}

export function backupFileName(baseUrl, date) {
  const host = new URL(baseUrl).host || "site";
  const safeHost = host.replace(/[^a-zA-Z0-9.-]/g, "_");
  const stamp = date.toISOString().replace(/:/g, "-");
  return `${safeHost}-${stamp}.json`;
}

function esc(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function motifShapes(motif, w, h, fg, accent, label) {
  const cx = w / 2;
  const cy = h / 2;
  switch (motif) {
    case "wheel": {
      const r = Math.min(w, h) * 0.28;
      const hub = r * 0.18;
      const spokes = Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4;
        const x2 = cx + Math.cos(a) * (r - 8);
        const y2 = cy + Math.sin(a) * (r - 8);
        return `<line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${fg}" stroke-width="${Math.max(4, w * 0.008)}" stroke-linecap="round"/>`;
      }).join("");
      return `
        <circle cx="${cx}" cy="${cy}" r="${r.toFixed(1)}" fill="none" stroke="${fg}" stroke-width="${Math.max(10, w * 0.018)}"/>
        <circle cx="${cx}" cy="${cy}" r="${(r * 0.72).toFixed(1)}" fill="none" stroke="${accent}" stroke-width="${Math.max(3, w * 0.005)}"/>
        ${spokes}
        <circle cx="${cx}" cy="${cy}" r="${hub.toFixed(1)}" fill="${accent}"/>`;
    }
    case "wrench": {
      const s = Math.min(w, h);
      const x = cx - s * 0.18;
      const y = cy - s * 0.28;
      return `
        <g transform="rotate(-35 ${cx} ${cy})">
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(s * 0.12).toFixed(1)}" height="${(s * 0.56).toFixed(1)}" rx="${(s * 0.03).toFixed(1)}" fill="${fg}"/>
          <circle cx="${cx}" cy="${(cy - s * 0.22).toFixed(1)}" r="${(s * 0.13).toFixed(1)}" fill="none" stroke="${fg}" stroke-width="${Math.max(10, w * 0.018)}"/>
          <rect x="${(cx - s * 0.04).toFixed(1)}" y="${(cy - s * 0.36).toFixed(1)}" width="${(s * 0.08).toFixed(1)}" height="${(s * 0.12).toFixed(1)}" fill="${accent}"/>
          <circle cx="${(cx + s * 0.16).toFixed(1)}" cy="${(cy + s * 0.18).toFixed(1)}" r="${(s * 0.07).toFixed(1)}" fill="none" stroke="${accent}" stroke-width="${Math.max(6, w * 0.01)}"/>
          <circle cx="${(cx + s * 0.16).toFixed(1)}" cy="${(cy + s * 0.18).toFixed(1)}" r="${(s * 0.015).toFixed(1)}" fill="${accent}"/>
        </g>`;
    }
    case "map": {
      const s = Math.min(w, h);
      const left = cx - s * 0.32;
      const top = cy - s * 0.22;
      const bw = s * 0.64;
      const bh = s * 0.44;
      return `
        <rect x="${left.toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="${(s * 0.04).toFixed(1)}" fill="none" stroke="${fg}" stroke-width="${Math.max(8, w * 0.012)}"/>
        <path d="M ${(left + bw * 0.1).toFixed(1)} ${(top + bh * 0.75).toFixed(1)} C ${(left + bw * 0.25).toFixed(1)} ${(top + bh * 0.25).toFixed(1)}, ${(left + bw * 0.45).toFixed(1)} ${(top + bh * 0.85).toFixed(1)}, ${(left + bw * 0.6).toFixed(1)} ${(top + bh * 0.35).toFixed(1)} S ${(left + bw * 0.85).toFixed(1)} ${(top + bh * 0.5).toFixed(1)}, ${(left + bw * 0.9).toFixed(1)} ${(top + bh * 0.2).toFixed(1)}" fill="none" stroke="${accent}" stroke-width="${Math.max(6, w * 0.01)}" stroke-linecap="round"/>
        <circle cx="${(left + bw * 0.6).toFixed(1)}" cy="${(top + bh * 0.35).toFixed(1)}" r="${(s * 0.035).toFixed(1)}" fill="${accent}"/>
        <circle cx="${(left + bw * 0.2).toFixed(1)}" cy="${(top + bh * 0.55).toFixed(1)}" r="${(s * 0.02).toFixed(1)}" fill="${fg}"/>
        <line x1="${(left + bw * 0.33).toFixed(1)}" y1="${top.toFixed(1)}" x2="${(left + bw * 0.33).toFixed(1)}" y2="${(top + bh).toFixed(1)}" stroke="${fg}" stroke-width="${Math.max(2, w * 0.003)}" opacity="0.35"/>
        <line x1="${(left + bw * 0.66).toFixed(1)}" y1="${top.toFixed(1)}" x2="${(left + bw * 0.66).toFixed(1)}" y2="${(top + bh).toFixed(1)}" stroke="${fg}" stroke-width="${Math.max(2, w * 0.003)}" opacity="0.35"/>`;
    }
    case "battery": {
      const s = Math.min(w, h);
      const bw = s * 0.46;
      const bh = s * 0.24;
      const x = cx - bw / 2;
      const y = cy - bh / 2;
      return `
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="${(s * 0.03).toFixed(1)}" fill="none" stroke="${fg}" stroke-width="${Math.max(8, w * 0.014)}"/>
        <rect x="${(x + bw).toFixed(1)}" y="${(cy - bh * 0.2).toFixed(1)}" width="${(s * 0.04).toFixed(1)}" height="${(bh * 0.4).toFixed(1)}" rx="${(s * 0.01).toFixed(1)}" fill="${fg}"/>
        <rect x="${(x + bw * 0.1).toFixed(1)}" y="${(y + bh * 0.2).toFixed(1)}" width="${(bw * 0.55).toFixed(1)}" height="${(bh * 0.6).toFixed(1)}" rx="${(s * 0.015).toFixed(1)}" fill="${accent}" opacity="0.85"/>
        <polygon points="${cx + s * 0.02},${cy - s * 0.18} ${cx - s * 0.06},${cy + s * 0.02} ${cx + s * 0.0},${cy + s * 0.02} ${cx - s * 0.02},${cy + s * 0.18} ${cx + s * 0.06},${cy - s * 0.02} ${cx + s * 0.0},${cy - s * 0.02}" fill="${fg}"/>`;
    }
    case "sun": {
      const s = Math.min(w, h);
      const r = s * 0.16;
      const rays = Array.from({ length: 12 }, (_, i) => {
        const a = (i * Math.PI) / 6;
        const x1 = cx + Math.cos(a) * r * 1.45;
        const y1 = cy + Math.sin(a) * r * 1.45;
        const x2 = cx + Math.cos(a) * r * 2.1;
        const y2 = cy + Math.sin(a) * r * 2.1;
        return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${accent}" stroke-width="${Math.max(5, w * 0.008)}" stroke-linecap="round"/>`;
      }).join("");
      return `
        ${rays}
        <circle cx="${cx}" cy="${cy}" r="${r.toFixed(1)}" fill="${accent}" opacity="0.9"/>
        <circle cx="${cx}" cy="${cy}" r="${(r * 0.6).toFixed(1)}" fill="none" stroke="${fg}" stroke-width="${Math.max(3, w * 0.004)}" opacity="0.5"/>
        <path d="M ${(cx - s * 0.35).toFixed(1)} ${(cy + s * 0.25).toFixed(1)} Q ${(cx - s * 0.1).toFixed(1)} ${(cy + s * 0.12).toFixed(1)} ${cx.toFixed(1)} ${(cy + s * 0.24).toFixed(1)} T ${(cx + s * 0.35).toFixed(1)} ${(cy + s * 0.2).toFixed(1)}" fill="none" stroke="${fg}" stroke-width="${Math.max(5, w * 0.008)}" stroke-linecap="round"/>`;
    }
    case "chain": {
      const s = Math.min(w, h);
      const linkW = s * 0.16;
      const linkH = s * 0.09;
      const links = [-1.2, 0, 1.2].map((o, i) => {
        const lx = cx + o * linkW * 0.85 - linkW / 2;
        const ly = cy - linkH / 2 + (i === 1 ? -linkH * 0.15 : linkH * 0.15);
        const col = i === 1 ? accent : fg;
        return `<rect x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" width="${linkW.toFixed(1)}" height="${linkH.toFixed(1)}" rx="${(linkH / 2).toFixed(1)}" fill="none" stroke="${col}" stroke-width="${Math.max(6, w * 0.01)}"/>`;
      }).join("");
      return `
        ${links}
        <circle cx="${(cx - s * 0.28).toFixed(1)}" cy="${(cy + s * 0.18).toFixed(1)}" r="${(s * 0.09).toFixed(1)}" fill="none" stroke="${fg}" stroke-width="${Math.max(6, w * 0.01)}" opacity="0.5"/>
        <circle cx="${(cx + s * 0.28).toFixed(1)}" cy="${(cy - s * 0.18).toFixed(1)}" r="${(s * 0.09).toFixed(1)}" fill="none" stroke="${fg}" stroke-width="${Math.max(6, w * 0.01)}" opacity="0.5"/>`;
    }
    case "logo": {
      const s = Math.min(w, h);
      return `
        <circle cx="${cx}" cy="${(cy - s * 0.06).toFixed(1)}" r="${(s * 0.28).toFixed(1)}" fill="none" stroke="${fg}" stroke-width="${Math.max(10, s * 0.035)}"/>
        <circle cx="${cx}" cy="${(cy - s * 0.06).toFixed(1)}" r="${(s * 0.06).toFixed(1)}" fill="${accent}"/>
        <line x1="${cx}" y1="${(cy - s * 0.34).toFixed(1)}" x2="${cx}" y2="${(cy + s * 0.22).toFixed(1)}" stroke="${fg}" stroke-width="${Math.max(6, s * 0.02)}" stroke-linecap="round"/>
        <line x1="${(cx - s * 0.28).toFixed(1)}" y1="${(cy - s * 0.06).toFixed(1)}" x2="${(cx + s * 0.28).toFixed(1)}" y2="${(cy - s * 0.06).toFixed(1)}" stroke="${fg}" stroke-width="${Math.max(6, s * 0.02)}" stroke-linecap="round"/>
        <text x="${cx}" y="${(cy + s * 0.42).toFixed(1)}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="${(s * 0.11).toFixed(1)}" font-weight="700" fill="${fg}">${esc(label || "BO")}</text>`;
    }
    default: {
      const s = Math.min(w, h) * 0.2;
      return `<circle cx="${cx}" cy="${cy}" r="${s.toFixed(1)}" fill="${accent}"/>`;
    }
  }
}

export function renderSvg(spec, width, height) {
  const [bg, fg, accent] = spec.palette;
  const motif = motifShapes(spec.motif, width, height, fg, accent, spec.label);
  const label = spec.motif !== "logo" && spec.label
    ? `<text x="${(width / 2).toFixed(1)}" y="${(height * 0.84).toFixed(1)}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="${(Math.min(width, height) * 0.075).toFixed(1)}" fill="${fg}" opacity="0.85">${esc(spec.label)}</text>`
    : "";
  // Decorative background shapes, deterministic.
  const deco = `
    <circle cx="${(width * 0.15).toFixed(1)}" cy="${(height * 0.2).toFixed(1)}" r="${(Math.min(width, height) * 0.12).toFixed(1)}" fill="${accent}" opacity="0.10"/>
    <circle cx="${(width * 0.85).toFixed(1)}" cy="${(height * 0.78).toFixed(1)}" r="${(Math.min(width, height) * 0.16).toFixed(1)}" fill="${accent}" opacity="0.10"/>
    <rect x="${(width * 0.78).toFixed(1)}" y="${(height * 0.1).toFixed(1)}" width="${(Math.min(width, height) * 0.1).toFixed(1)}" height="${(Math.min(width, height) * 0.1).toFixed(1)}" rx="18" fill="${fg}" opacity="0.05"/>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(spec.alt || "")}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${bg}"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0.25"/>
    </linearGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="${bg}"/>
  <rect width="${width}" height="${height}" fill="url(#bg)"/>
  ${deco}
  ${motif}
  ${label}
</svg>`;
}

export async function renderImage(spec) {
  const isLogo = spec.motif === "logo";
  const width = isLogo ? 512 : 1600;
  const height = isLogo ? 512 : 900;
  const svg = renderSvg(spec, width, height);
  return sharp(Buffer.from(svg)).png().toBuffer();
}

// --- HTTP helpers -----------------------------------------------------------

function basicAuthHeader() {
  const user = process.env.SITE_ACCESS_USER || "";
  const pass = process.env.SITE_ACCESS_PASSWORD || "";
  const userSet = user !== "";
  const passSet = pass !== "";
  if (userSet !== passSet) {
    throw usageError(
      "SITE_ACCESS_USER y SITE_ACCESS_PASSWORD deben definirse juntos",
    );
  }
  if (!userSet) return null;
  return "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");
}

function getPanelPassword() {
  const pw = process.env.SEED_PANEL_PASSWORD || process.env.FLEET_PASSWORD_BLCLIENTE || "";
  if (!pw) {
    throw usageError(
      "falta la contraseña del panel (SEED_PANEL_PASSWORD o FLEET_PASSWORD_BLCLIENTE)",
    );
  }
  if (pw.length < 8) {
    throw usageError("la contraseña del panel debe tener al menos 8 caracteres");
  }
  return pw;
}

function redactedUrlError(err) {
  // Never leak credentials that might appear in a URL or error cause.
  const msg = err instanceof Error ? err.message : String(err);
  return msg.replace(/\/\/[^@\s/]+@/g, "//<redacted>@");
}

async function apiRequest(baseUrl, method, path, { token, body, formData, basic, extraHeaders } = {}) {
  const url = baseUrl + path;
  const headers = { ...(extraHeaders || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  else if (basic) headers.Authorization = basic;

  let payload;
  if (formData) {
    payload = formData;
    // Let fetch set multipart boundary.
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(url, { method, headers, body: payload });
  } catch (err) {
    throw new Error(`${method} ${path} → error de red: ${redactedUrlError(err)}`);
  }

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const errField =
      data && typeof data.error === "string" ? data.error : "(sin campo error)";
    throw new Error(`${method} ${path} → HTTP ${res.status} — ${errField}`);
  }
  return data;
}

// --- content helpers --------------------------------------------------------

function buildImageSpecs(demo) {
  return [...demo.images, ...demo.postImages];
}

function imageSizeFor(spec) {
  return spec.motif === "logo" ? { width: 512, height: 512 } : { width: 1600, height: 900 };
}

async function uploadPngAsWebp(baseUrl, token, basic, pngBuffer) {
  const image_base64 = pngBuffer.toString("base64");
  const data = await apiRequest(baseUrl, "POST", "/api/site/upload-image", {
    token,
    basic,
    body: { image_base64 },
  });
  if (!data?.url) throw new Error("POST /api/site/upload-image → respuesta sin url");
  return data.url;
}

async function uploadLogo(baseUrl, token, basic, pngBuffer) {
  const form = new FormData();
  form.append("logo", new Blob([pngBuffer], { type: "image/png" }), "logo.png");
  const data = await apiRequest(baseUrl, "POST", "/api/site/logo", {
    token,
    basic,
    formData: form,
  });
  if (!data?.path) throw new Error("POST /api/site/logo → respuesta sin path");
  return data.path;
}

function resolveDemoTexts(demo, uploadedUrls) {
  const texts = { ...demo.texts };
  for (const spec of demo.images) {
    if (spec.key === "logo") continue;
    const url = uploadedUrls.get(spec.key);
    if (!url) throw new Error(`falta la URL subida para ${spec.key}`);
    texts[spec.key] = url;
    texts[`${spec.key}_alt`] = spec.alt;
  }
  return texts;
}

function absolutizeUrl(url, baseUrl) {
  if (!url) return url;
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith("/")) return baseUrl.replace(/\/+$/, "") + url;
  return url;
}

function resolveDemoPosts(demo, uploadedUrls, baseUrl) {
  const postImageByKey = new Map(demo.postImages.map((s) => [s.key, s]));
  return demo.posts.map((p) => {
    const imgSpec = postImageByKey.get(p.imageKey);
    const image_url = uploadedUrls.get(p.imageKey) || null;
    const image_alt = imgSpec ? imgSpec.alt : null;
    const out = {
      title: p.title,
      content: p.content,
      excerpt: p.excerpt,
      status: p.status || "published",
      image_url,
      image_alt,
      badges: p.badges ?? null,
      // The API validates cta_url with new URL(), which rejects relative paths.
      // Resolve "/contacto" (as specified in content) against the target base URL.
      cta_url: p.cta_url ? absolutizeUrl(p.cta_url, baseUrl) : null,
      cta_label: p.cta_label ?? null,
    };
    return out;
  });
}

function namesOf(arr) {
  return arr.map((x) => (typeof x === "string" ? x : x.key || x.title || "?"));
}

// --- main -------------------------------------------------------------------

async function main(argv) {
  const args = parseArgs(argv);
  const demo = DEMO[args.lang];
  if (!demo) throw usageError(`idioma no soportado: ${args.lang}`);

  const panelPassword = getPanelPassword();
  const basic = basicAuthHeader();
  const automationKey = process.env.SEED_AUTOMATION_KEY || "";

  const lines = [];
  const log = (s) => {
    lines.push(s);
    console.log(s);
  };

  // 1. (args parsed above)
  // 2. Setup
  const status = await apiRequest(args.baseUrl, "GET", "/api/setup/status", { basic });
  const configured = status?.configured === true;
  const currentCompany = status?.company_name || "";

  let needsSetup = false;
  if (!configured) {
    needsSetup = true;
    log(`setup: ${args.write ? "completar" : "crearía"} como "${demo.setup.companyName}"`);
  } else if (currentCompany !== demo.setup.companyName) {
    log(
      `AVISO: company_name actual es "${currentCompany}" (distinto de "${demo.setup.companyName}"). ` +
        "company_name/sector solo se pueden cambiar desde el reset del panel (borra config y posts). " +
        "El script NO lo hará; continúa.",
    );
    log("setup: ya hecho");
  } else {
    log("setup: ya hecho");
  }

  if (!configured && !args.write) {
    // Dry run on unconfigured instance: login impossible. Print full plan.
    const imageSpecs = buildImageSpecs(demo);
    log(`imágenes: crearía/subiría ${imageSpecs.filter((s) => s.key !== "logo").length} de página/blog + 1 logo`);
    const textKeys = Object.keys(resolveDemoTexts(demo, new Map(demo.images.filter((s) => s.key !== "logo").map((s) => [s.key, "<pendiente>"]))));
    log(`textos: escribiría ${textKeys.length} claves (instancia sin configurar, valores actuales desconocidos)`);
    for (const p of demo.posts) {
      log(`blog: crearía "${p.title}"`);
    }
    log("backup: se crearía antes de la primera escritura (--write)");
    log("resumen: created " + (1 + imageSpecs.length + demo.posts.length) + " (aprox), updated 0, unchanged 0, left alone 0");
    return;
  }

  if (needsSetup && args.write) {
    await apiRequest(args.baseUrl, "POST", "/api/setup/complete", {
      basic,
      body: {
        companyName: demo.setup.companyName,
        sector: demo.setup.sector,
        panelPassword,
      },
    });
  }

  // 3. Login once
  const loginHeaders = {};
  if (automationKey) loginHeaders["X-Automation-Key"] = automationKey;
  const login = await apiRequest(args.baseUrl, "POST", "/api/auth/login", {
    basic,
    body: { password: panelPassword },
    extraHeaders: loginHeaders,
  });
  const token = login?.token;
  if (!token) throw new Error("POST /api/auth/login → respuesta sin token");

  // 4. Backup before any write
  const [currentConfig, currentPostsRes] = await Promise.all([
    apiRequest(args.baseUrl, "GET", "/api/site/config", { basic }),
    apiRequest(args.baseUrl, "GET", "/api/blog/posts", { token }),
  ]);
  const currentPosts = Array.isArray(currentPostsRes?.posts) ? currentPostsRes.posts : [];

  if (args.write) {
    const backupDir = process.env.SEED_BACKUP_DIR || join(ROOT, ".seed-backups");
    await mkdir(backupDir, { recursive: true });
    const file = join(backupDir, backupFileName(args.baseUrl, new Date()));
    const payload = {
      taken_at: new Date().toISOString(),
      base_url: args.baseUrl,
      config: currentConfig,
      posts: currentPosts,
    };
    await writeFile(file, JSON.stringify(payload, null, 2) + "\n", { mode: 0o600 });
    log(`backup: ${file}`);
  } else {
    log("backup: se omite en dry-run");
  }

  // 5. Images
  const imageSpecs = buildImageSpecs(demo);
  const uploadedUrls = new Map();
  let imagesUploaded = 0;

  // Page/blog images (upload-image -> webp, content-addressed idempotent).
  for (const spec of demo.images) {
    if (spec.key === "logo") continue;
    if (args.write) {
      const png = await renderImage(spec);
      const url = await uploadPngAsWebp(args.baseUrl, token, basic, png);
      uploadedUrls.set(spec.key, url);
      imagesUploaded++;
    } else {
      uploadedUrls.set(spec.key, `<dry-run:${spec.key}>`);
    }
  }
  for (const spec of demo.postImages) {
    if (args.write) {
      const png = await renderImage(spec);
      const url = await uploadPngAsWebp(args.baseUrl, token, basic, png);
      uploadedUrls.set(spec.key, url);
      imagesUploaded++;
    } else {
      uploadedUrls.set(spec.key, `<dry-run:${spec.key}>`);
    }
  }

  // Logo
  const logoSpec = demo.images.find((s) => s.key === "logo");
  const currentLogoExt = currentConfig?.logo_ext ?? null;
  let logoAction = "kept";
  if (!logoSpec) {
    logoAction = "skipped (no logo spec)";
  } else if (currentLogoExt === null) {
    if (args.write) {
      const png = await renderImage(logoSpec);
      await uploadLogo(args.baseUrl, token, basic, png);
      logoAction = "uploaded";
    } else {
      logoAction = "would upload";
    }
  } else {
    logoAction = "kept";
  }
  log(`logo: ${logoAction}`);
  log(`imágenes: ${args.write ? `subidas ${imagesUploaded}` : `subiría ${imageSpecs.length - 1}`} (página/blog)`);

  // 6. Texts
  const targetTexts = resolveDemoTexts(demo, uploadedUrls);
  const { changed, unchanged } = diffTexts(currentConfig || {}, targetTexts);
  const changedKeys = Object.keys(changed);
  if (changedKeys.length === 0) {
    log(`textos: sin cambios (${unchanged.length} claves ya iguales)`);
  } else if (args.write) {
    await apiRequest(args.baseUrl, "POST", "/api/site/texts", {
      token,
      body: changed,
    });
    log(`textos: actualizadas ${changedKeys.length} claves; ${unchanged.length} sin cambios`);
    log(`textos cambiados: ${changedKeys.join(", ")}`);
  } else {
    log(`textos: cambiaría ${changedKeys.length} claves; ${unchanged.length} sin cambios`);
    log(`textos cambiados: ${changedKeys.join(", ")}`);
  }

  // 7. Blog
  const demoPosts = resolveDemoPosts(demo, uploadedUrls, args.baseUrl);
  const plan = planPosts(currentPosts, demoPosts);

  let created = 0;
  let updated = 0;
  const unchangedCount = plan.unchanged.length;
  const leftAloneCount = plan.leftAlone.length;

  for (const post of plan.create) {
    if (args.write) {
      await apiRequest(args.baseUrl, "POST", "/api/blog/posts", { token, body: post });
      created++;
      log(`blog: creado "${post.title}"`);
    } else {
      log(`blog: crearía "${post.title}"`);
    }
  }
  for (const { id, post } of plan.update) {
    if (args.write) {
      await apiRequest(args.baseUrl, "PUT", `/api/blog/posts/${id}`, { token, body: post });
      updated++;
      log(`blog: actualizado "${post.title}" (id ${id})`);
    } else {
      log(`blog: actualizaría "${post.title}" (id ${id})`);
    }
  }
  for (const post of plan.unchanged) {
    log(`blog: sin cambios "${post.title}"`);
  }
  for (const post of plan.leftAlone) {
    log(`blog: se deja tal cual "${post.title}"`);
  }

  if (!args.write) {
    // Dry run: report planned numbers.
    log(
      `resumen: created ${plan.create.length}, updated ${plan.update.length}, unchanged ${unchangedCount}, left alone ${leftAloneCount}`,
    );
  } else {
    log(
      `resumen: created ${created}, updated ${updated}, unchanged ${unchangedCount}, left alone ${leftAloneCount}`,
    );
  }
}

function printUsage() {
  console.error(
    "Uso: node scripts/seed-demo.mjs <base-url> [--write] [--lang es]",
  );
  console.error(
    "  Contraseña por env: SEED_PANEL_PASSWORD (o FLEET_PASSWORD_BLCLIENTE)",
  );
}

const isMain =
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  main(process.argv.slice(2)).catch((err) => {
    if (err?.code === "USAGE") {
      console.error(`Error: ${err.message}`);
      printUsage();
      process.exit(2);
    }
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
