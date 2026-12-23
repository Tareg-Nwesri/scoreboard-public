import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { getKnex } from '../../db/knex.js';
import { bool } from '../../db/dialect.js';
import { AppError } from '../errors.js';
import { Login, LinkAuth, PasswordChange } from '../schemas.js';
import { actorFromReq, hashSecret, limiter } from '../auth.js';
import { eventView } from '../../services/matchState.js';

const router = Router();
const loginLimit = limiter({ n: 5, windowMs: 60_000 });
const linkLimit = limiter({ n: 30, windowMs: 60_000 });
// Compared against when the user does not exist, so both cases take the same time.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

router.post('/login', async (req, res) => {
  if (!loginLimit(req.ip)) throw new AppError('RATE_LIMITED');
  const { username, password } = Login.parse(req.body);
  const user = await getKnex()('admin_users').where({ username }).first();
  const ok = user ? await bcrypt.compare(password, user.password_hash) : await bcrypt.compare(password, DUMMY_HASH);
  if (!user || !ok) throw new AppError('LOGIN_FAILED');
  const staffIds = req.session.staffIds ?? [];
  await new Promise((resolve, reject) => req.session.regenerate((e) => (e ? reject(e) : resolve())));
  req.session.adminId = user.id;
  req.session.staffIds = staffIds;
  req.session.locale = user.locale;
  await getKnex()('admin_users').where({ id: user.id }).update({ last_login_at: Date.now() });
  res.status(204).end();
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.status(204).end());
});

router.post('/password', async (req, res) => {
  if (!req.session.adminId) throw new AppError('UNAUTHENTICATED');
  const { current, next } = PasswordChange.parse(req.body);
  const user = await getKnex()('admin_users').where({ id: req.session.adminId }).first();
  if (!(await bcrypt.compare(current, user.password_hash))) throw new AppError('LOGIN_FAILED');
  await getKnex()('admin_users').where({ id: user.id }).update({ password_hash: await bcrypt.hash(next, 12), updated_at: Date.now() });
  res.status(204).end();
});

// A referee or operator opens their secret link.
router.post('/link', async (req, res) => {
  if (!linkLimit(req.ip)) throw new AppError('RATE_LIMITED');
  const { secret } = LinkAuth.parse(req.body);
  const knex = getKnex();
  const s = await knex('staff').where({ token_hash: hashSecret(secret) }).first();
  if (!s || !bool(s.is_active)) throw new AppError('LINK_INACTIVE');
  const e = await knex('events').where({ id: s.event_id }).first();
  const ids = new Set(req.session.staffIds ?? []);
  ids.add(s.id);
  req.session.staffIds = [...ids];
  await knex('staff').where({ id: s.id }).update({ last_seen_at: Date.now() });
  const current = await knex('matches')
    .where({ event_id: s.event_id })
    .whereIn('status', ['on_screen', 'running', 'paused', 'ko_pending', 'judging'])
    .orderBy('updated_at', 'desc')
    .first();
  res.json({
    staff: { id: s.id, name: s.name, role: s.role, isHead: bool(s.is_head), canRun: s.role === 'referee' && bool(s.can_run), locale: s.locale },
    event: eventView(e),
    currentMatchId: e.on_screen_match_id ?? current?.id ?? null,
  });
});

router.get('/me', async (req, res) => {
  const actor = await actorFromReq(req);
  if (!actor) throw new AppError('UNAUTHENTICATED');
  res.json({ role: actor.role, id: actor.id, name: actor.name, locale: actor.locale ?? 'ar', eventId: actor.eventId ?? null });
});

export default router;
