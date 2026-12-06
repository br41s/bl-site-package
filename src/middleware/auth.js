import jwt from "jsonwebtoken";
import { getConfig } from "../db/database.js";

export function extractRequestToken(req) {
  const authHeader = req.headers["authorization"];
  if (authHeader?.startsWith("Bearer ")) {
    return authHeader.slice(7);
  }

  const panelToken = req.headers["x-panel-token"];
  return typeof panelToken === "string" ? panelToken : null;
}

function getJwtSecret() {
  return process.env.JWT_SECRET || getConfig("jwt_secret");
}

// Validates JWT token from Authorization Bearer or x-panel-token
export function requireAuth(req, res, next) {
  const token = extractRequestToken(req);
  if (!token) return res.status(401).json({ error: "No autorizado" });
  const secret = getJwtSecret();
  if (!secret)
    return res.status(503).json({ error: "Servidor no configurado" });
  try {
    req.user = jwt.verify(token, secret);
    next();
  } catch {
    res.status(401).json({ error: "Token inválido o expirado" });
  }
}

// Decodes a request's panel token without answering. The public contact form
// and the checkout use it to recognise the maintenance agent's test mode: the
// caller must hold a real panel session, but the route still has to behave as
// the public one. Null when there is no token, no secret, or it does not verify.
export function verifyRequestToken(req) {
  const token = extractRequestToken(req);
  if (!token) return null;
  const secret = getJwtSecret();
  if (!secret) return null;
  try {
    return jwt.verify(token, secret);
  } catch {
    return null;
  }
}

// Backward-compatible alias used across API routes
export const verifyJWT = requireAuth;
