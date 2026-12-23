// Who is calling: the admin (login) or a staff member (secret link). One browser can hold
// several staff links (handy for testing); each tab says which one it is with X-Staff-Id.
import crypto from 'node:crypto';
import { AppError } from './errors.js';
import { getKnex } from '../db/knex.js';
import { bool } from '../db/dialect.js';

export const hashSecret = (secret) => crypto.createHash('sha256').update(secret).digest('hex');
export const newSecret = () => crypto.randomBytes(32).toString('base64url');

export async function staffActor(session, staffId) {
  const ids = session?.staffIds ?? [];
  if (!staffId || !ids.includes(Number(staffId))) return null;
  const s = await getKnex()('staff').where({ id: Number(staffId) }).first();
  if (!s || !bool(s.is_active)) throw new AppError('LINK_INACTIVE');
  return { role: s.role, id: s.id, eventId: s.event_id, name: s.name, locale: s.locale, canRun: s.role === 'referee' && bool(s.can_run) };
}

export async function actorFromReq(req) {
  const staffId = req.get('x-staff-id');
  if (staffId) {
    const a = await staffActor(req.session, staffId);
    if (a) return a;
  }
  if (req.session?.adminId) return { role: 'admin', id: req.session.adminId, name: 'admin', locale: req.session.locale ?? 'ar' };
  return null;
}

export function requireRole(...roles) {
  return async (req, _res, next) => {
    const actor = await actorFromReq(req);
    if (!actor) throw new AppError('UNAUTHENTICATED');
    // 'runner' = a referee allowed to run fights from the pad.
    if (!roles.includes(actor.role) && !(actor.canRun && roles.includes('runner'))) throw new AppError('FORBIDDEN');
    req.actor = actor;
    next();
  };
}

// Writes must come from our own pages (second wall after SameSite cookies).
export function originCheck(publicUrl) {
  const allowed = new Set([safeOrigin(publicUrl)]);
  return (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin');
    if (!origin) return next(); // not a browser (curl, tests)
    if (allowed.has(origin) || safeOrigin(origin)?.endsWith('//' + req.get('host'))) return next();
    next(new AppError('FORBIDDEN'));
  };
}

function safeOrigin(u) {
  try {
    return new URL(u).origin;
  } catch {
    return null;
  }
}

// Small in-memory rate limiter: n hits per windowMs per key.
export function limiter({ n, windowMs }) {
  const hits = new Map();
  return (key) => {
    const t = Date.now();
    const list = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
    list.push(t);
    hits.set(key, list);
    if (hits.size > 10_000) hits.clear();
    return list.length <= n;
  };
}
