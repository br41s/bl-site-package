import { timingSafeEqual } from 'node:crypto';

// First-party rental automation (BigLobster's own agents, see hermes-sandbox
// tools/bl_site_publish_tool.py) sends RENTAL_AUTOMATION_KEY in the
// X-Automation-Key header. Unset on the server means no request ever matches,
// an empty header included.
export function isAutomationRequest(req) {
  const expected = process.env.RENTAL_AUTOMATION_KEY || '';
  if (!expected) return false;
  const provided = req.get('X-Automation-Key') || '';
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
