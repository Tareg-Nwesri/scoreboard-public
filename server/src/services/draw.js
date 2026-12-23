// Spin-wheel draw: teams come off the wheel one at a time; every two make a fight (first = red,
// second = blue). The server picks (crypto random) so every screen shows the same, fair result.
// Every change runs in a transaction whose first write takes the lock (same idea as withMatchLock).
import crypto from 'node:crypto';
import { getKnex } from '../db/knex.js';
import { json } from '../db/dialect.js';
import { AppError } from '../http/errors.js';
import { teamView } from './matchState.js';

const EMPTY = { pool: [], drawn: [], seq: 0, spin: null };

function read(e) {
  let s;
  try {
    s = json(e.draw_state);
  } catch {
    s = null;
  }
  return { ...EMPTY, ...(s ?? {}) };
}

// Teams deleted since: drop them so nothing points at a missing team.
function clean(s, teamIds) {
  const ok = (id) => teamIds.has(id);
  return { ...s, pool: s.pool.filter(ok), drawn: s.drawn.filter(ok) };
}

export function pairsOf(drawn) {
  const out = [];
  for (let i = 0; i < drawn.length; i += 2) out.push([drawn[i], drawn[i + 1] ?? null]);
  return out;
}

// What screens get: team cards plus the state (pairs worked out for them).
export async function drawView(eventId, db = getKnex()) {
  const e = await db('events').where({ id: eventId }).first();
  if (!e) throw new AppError('NOT_FOUND');
  const teams = await db('teams').where({ event_id: eventId }).orderBy(['sort_order', 'id']);
  const s = clean(read(e), new Set(teams.map((t) => t.id)));
  return {
    eventId,
    teams: Object.fromEntries(teams.map((t) => [t.id, teamView(t)])),
    pool: s.pool,
    drawn: s.drawn,
    pairs: pairsOf(s.drawn),
    seq: s.seq,
    spin: s.spin,
    serverNow: Date.now(),
  };
}

async function change(eventId, fn) {
  return getKnex().transaction(async (trx) => {
    // The lock: first write of the transaction (SQLite write lock / PostgreSQL row lock).
    const n = await trx('events').where({ id: eventId }).update({ updated_at: Date.now() });
    if (!n) throw new AppError('NOT_FOUND');
    const e = await trx('events').where({ id: eventId }).first();
    const teams = await trx('teams').where({ event_id: eventId }).select('id');
    const ids = new Set(teams.map((t) => t.id));
    const next = fn(clean(read(e), ids), ids);
    next.seq = (next.seq ?? 0) + 1;
    await trx('events').where({ id: eventId }).update({ draw_state: JSON.stringify(next) });
    return drawView(eventId, trx);
  });
}

// Put these teams on the wheel and start a new draw.
export function setPool(eventId, teamIds) {
  return change(eventId, (s, ids) => {
    const pool = [...new Set(teamIds)].filter((id) => ids.has(id));
    if (pool.length < 2) throw new AppError('VALIDATION', { fields: 'teamIds' });
    return { ...s, pool, drawn: [], spin: null };
  });
}

export function spin(eventId) {
  return change(eventId, (s) => {
    if (s.pool.length === 0) throw new AppError('DRAW_EMPTY');
    const i = crypto.randomInt(s.pool.length);
    const teamId = s.pool[i];
    return {
      ...s,
      pool: s.pool.filter((_, j) => j !== i),
      drawn: [...s.drawn, teamId],
      spin: { seq: (s.seq ?? 0) + 1, teamId, poolBefore: s.pool, at: Date.now() },
    };
  });
}

// Put the last team drawn back on the wheel.
export function undo(eventId) {
  return change(eventId, (s) => {
    if (s.drawn.length === 0) throw new AppError('DRAW_EMPTY');
    const teamId = s.drawn[s.drawn.length - 1];
    return { ...s, pool: [...s.pool, teamId], drawn: s.drawn.slice(0, -1), spin: null };
  });
}

// Turn every complete pair into a scheduled fight, in draw order. A team left alone stays drawn.
export async function saveAsMatches(eventId, roundLabel) {
  return getKnex().transaction(async (trx) => {
    const n = await trx('events').where({ id: eventId }).update({ updated_at: Date.now() });
    if (!n) throw new AppError('NOT_FOUND');
    const e = await trx('events').where({ id: eventId }).first();
    const teams = await trx('teams').where({ event_id: eventId }).select('id');
    const s = clean(read(e), new Set(teams.map((t) => t.id)));
    const pairs = pairsOf(s.drawn).filter((p) => p[1] != null);
    if (pairs.length === 0) throw new AppError('DRAW_EMPTY');
    const last = await trx('matches').where({ event_id: eventId }).max({ n: 'order_no' }).first();
    let order = Number(last?.n ?? 0);
    const t = Date.now();
    for (const [a, b] of pairs) {
      order += 1;
      await trx('matches').insert({
        event_id: eventId, order_no: order, round_label: roundLabel || null,
        team_a_id: a, team_b_id: b, status: 'scheduled',
        scorer_mode: e.scorer_mode, combine_method: e.combine_method,
        head_referee_id: null, timer_length_ms: e.timer_default_ms, timer_remaining_ms: e.timer_default_ms,
        version: 0, created_at: t, updated_at: t,
      });
    }
    const left = s.drawn.length % 2 ? [s.drawn[s.drawn.length - 1]] : [];
    const next = { ...s, drawn: left, spin: null, seq: (s.seq ?? 0) + 1 };
    await trx('events').where({ id: eventId }).update({ draw_state: JSON.stringify(next) });
    return { created: pairs.length, view: await drawView(eventId, trx) };
  });
}
