import { createHash, timingSafeEqual } from "node:crypto";
import path from "node:path";
import { clientIp } from "./client-ip.js";

export const SITE_ACCESS_MAX_FAILURES = 10;
export const SITE_ACCESS_WINDOW_MS = 15 * 60 * 1000;

// Hash both sides so timingSafeEqual always compares same-length buffers
// and the actual length of the secret never leaks through timing.
function safeEqual(a, b) {
  const da = createHash("sha256").update(String(a)).digest();
  const db = createHash("sha256").update(String(b)).digest();
  return timingSafeEqual(da, db);
}

function isExempt(req) {
  let decoded;
  try {
    decoded = decodeURIComponent(req.path);
  } catch {
    // A malformed percent-encoding is not a known-good path: gate it.
    return false;
  }
  const p = path.posix.normalize(decoded);

  // /api/* keeps its own auth and is used by agents, fleet-check, the
  // site's own fetches and the MONEI callback. Normalising matters:
  // express.static normalises "..", so a raw /api/../index.html (or the
  // encoded form) must be GATED, not exempt.
  // One exception: the first-run wizard's POST /api/setup/complete is public
  // until a deploy is configured, and whoever calls it first sets the panel
  // password. On a gated deploy only someone past the gate may do that. The
  // wizard page (/setup) is gated too, so the browser already holds the
  // credentials and sends them with its fetch.
  // Compared the way Express routes it (case-insensitive, trailing slash
  // optional), or /api/setup/COMPLETE and /api/setup/complete/ would be exempt
  // here and still reach the handler.
  if (p.toLowerCase().replace(/\/+$/, "") === "/api/setup/complete") return false;
  if (p === "/api" || p.startsWith("/api/")) return true;

  // The panel and its own assets carry their own login. Exact matches
  // only (so /panel.js.map and /panelx stay gated) and case-sensitive.
  if (p === "/panel" || p === "/panel.js" || p === "/style-panel.css") return true;
  if (p.startsWith("/fonts/")) return true;

  return false;
}

function send401(res) {
  res.status(401);
  res.setHeader("WWW-Authenticate", 'Basic realm="Acceso restringido", charset="UTF-8"');
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.send("Acceso restringido.");
}

function send429(res, retryAfterSeconds) {
  res.status(429);
  res.setHeader("Retry-After", String(retryAfterSeconds));
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.send("Demasiados intentos. Vuelve a intentarlo más tarde.");
}

function parseBasic(authHeader) {
  // Scheme is case-insensitive per RFC 7617; the value follows after one space.
  const match = /^Basic\s+(.+)$/i.exec(authHeader);
  if (!match) return null;
  let decoded;
  try {
    decoded = Buffer.from(match[1], "base64").toString("utf8");
  } catch {
    return null;
  }
  const colon = decoded.indexOf(":");
  if (colon === -1) return null;
  return { user: decoded.slice(0, colon), password: decoded.slice(colon + 1) };
}

export function siteAccess(env = process.env) {
  const user = env.SITE_ACCESS_USER;
  const pass = env.SITE_ACCESS_PASSWORD;
  const userSet = user !== undefined && user !== "";
  const passSet = pass !== undefined && pass !== "";

  if (!userSet && !passSet) return null;
  if (userSet !== passSet) {
    throw new Error("SITE_ACCESS_USER y SITE_ACCESS_PASSWORD van juntas: falta una de las dos.");
  }

  // Per-middleware-instance bucket map so tests are isolated.
  const buckets = new Map(); // key -> { count, resetAt }

  return (req, res, next) => {
    if (isExempt(req)) return next();

    const now = Date.now();
    const key = clientIp(req);

    // Locked: refuse every non-exempt request from this key, even with
    // correct credentials. Do not increment. Only a failure creates a
    // bucket, so ordinary visitors never grow the map.
    const bucket = buckets.get(key);
    if (bucket && now < bucket.resetAt && bucket.count >= SITE_ACCESS_MAX_FAILURES) {
      const retryAfter = Math.ceil((bucket.resetAt - now) / 1000);
      return send429(res, retryAfter);
    }

    const fail = () => {
      let b = buckets.get(key);
      if (!b || now >= b.resetAt) {
        b = { count: 0, resetAt: now + SITE_ACCESS_WINDOW_MS };
        buckets.set(key, b);
      }
      b.count += 1;
      // Opportunistic cleanup so the map can't grow unbounded across many IPs.
      if (buckets.size > 5000) {
        for (const [k, v] of buckets) if (now >= v.resetAt) buckets.delete(k);
      }
      return send401(res);
    };

    const authHeader = req.headers.authorization;
    if (typeof authHeader !== "string" || !/^Basic\s/i.test(authHeader)) {
      // A browser's first request carries no credentials: challenge it but
      // do not count it as a failed attempt.
      return send401(res);
    }

    const parsed = parseBasic(authHeader);
    if (!parsed) return fail();

    // Evaluate BOTH comparisons before deciding (no short-circuit) so
    // a wrong user does not skip the password comparison.
    const userOk = safeEqual(parsed.user, user);
    const passOk = safeEqual(parsed.password, pass);
    if (userOk && passOk) {
      // Prevent a shared cache (e.g. Cloudflare) from storing a gated
      // page and serving it to a visitor without credentials.
      res.setHeader("Cache-Control", "private, no-store");
      return next();
    }

    return fail();
  };
}

export function mountSiteAccess(app, env = process.env) {
  const gate = siteAccess(env);
  if (gate) app.use(gate);
}
