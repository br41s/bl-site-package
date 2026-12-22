import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { getConfig, setConfig } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import {
  getTurnstileSettings,
  isTurnstileConfigured,
  verifyTurnstileToken,
} from '../turnstile.js';
import { asyncHandler } from '../middleware/async-handler.js';
import { isAutomationRequest } from '../middleware/automation-key.js';

const router = Router();

// Brute-force cap: the panel has a single shared password, so throttle guesses.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Demasiados intentos de acceso. Espera unos minutos.',
});

// First-party rental automation authenticates with the panel password like
// anyone else, but can never solve a Turnstile challenge. Its key
// (src/middleware/automation-key.js) lets it skip that check specifically: it
// does NOT bypass the password check below, so a leaked key alone still can't
// log in on its own.

// Unauthenticated by necessity: the login screen needs the Turnstile site key
// before there's a token to authenticate with. Only the public site key is
// exposed here, same PUBLIC_CONFIG_KEYS split as src/api/site.js.
router.get('/config', (req, res) => {
  res.json({ turnstile_site_key: getTurnstileSettings().siteKey });
});

router.post('/login', loginLimiter, asyncHandler(async (req, res) => {
  const { password } = req.body;
  if (!password) return res.status(400).json({ error: 'Contraseña requerida' });

  // Turnstile is opt-in (src/turnstile.js): an instance with no keys
  // configured skips this block, so login keeps working exactly as before.
  if (isTurnstileConfigured() && !isAutomationRequest(req)) {
    const turnstileToken =
      typeof req.body.turnstile_token === 'string' ? req.body.turnstile_token : '';
    const verified = await verifyTurnstileToken(turnstileToken);
    if (!verified) {
      return res
        .status(400)
        .json({ error: 'No se pudo verificar que no eres un robot. Inténtalo de nuevo.' });
    }
  }

  const panelPassword = process.env.PANEL_PASSWORD || getConfig('panel_password');
  if (!panelPassword) {
    return res.status(503).json({ error: 'Panel no configurado. Ve a /setup' });
  }

  if (password !== panelPassword) {
    return res.status(401).json({ error: 'Contraseña incorrecta' });
  }

  const secret = process.env.JWT_SECRET || getConfig('jwt_secret');
  const token = jwt.sign({ role: 'admin' }, secret, { expiresIn: '24h' });

  const companyName = process.env.CLIENT_COMPANY_NAME || getConfig('company_name') || '';

  res.json({ token, companyName });
}));

// The panel has one shared password, which BigLobster's agents also sign in with. Only a caller
// already signed in can replace it: Hermes' password page (/conectar/contrasena, reached from the
// welcome e-mail) signs in with the current one, saves the new one here and then in the agents'
// profile, so the site and the agents never disagree. The panel offers no field for it, on
// purpose: a customer changing it there would lock the agents out. A deploy whose password comes
// from PANEL_PASSWORD cannot change it here (the environment would win at the next login).
// Existing panel sessions stay valid until their token expires (24 h).
export const PANEL_PASSWORD_MIN = 8; // the same floor as /api/setup
export const PANEL_PASSWORD_MAX = 200;

router.post('/password', requireAuth, (req, res) => {
  if (process.env.PANEL_PASSWORD) {
    return res.status(409).json({ error: 'password_from_env' });
  }
  const { password } = req.body || {};
  if (typeof password !== 'string' || password.length > PANEL_PASSWORD_MAX
      || password.length < PANEL_PASSWORD_MIN || !password.trim()) {
    return res.status(400).json({
      error: `La contraseña debe tener entre ${PANEL_PASSWORD_MIN} y ${PANEL_PASSWORD_MAX} caracteres`,
    });
  }
  setConfig('panel_password', password, { rebuild: false }); // no page reads it
  res.json({ success: true });
});

export default router;
