// Server-side time-up: a timeout per running match fires match:timeUp through withMatchLock().
import crypto from 'node:crypto';
import { getKnex } from '../db/knex.js';
import { withMatchLock, AlreadyApplied } from '../db/tx.js';
import { timeUp, NotDue } from './matches.js';
import { remainingAt } from './timerMath.js';
import { broadcastMatch } from '../realtime/bus.js';

const timers = new Map();
const SYSTEM = { role: 'system', id: null };

export function reschedule(state) {
  if (!state) return;
  clearTimeout(timers.get(state.id));
  timers.delete(state.id);
  if (state.status !== 'running' || state.timer.startedAt == null) return;
  const due = state.timer.startedAt + state.timer.remainingMs - Date.now();
  timers.set(state.id, setTimeout(() => fire(state.id), Math.max(0, due) + 20));
}

async function fire(matchId, attempt = 0) {
  timers.delete(matchId);
  try {
    const { match } = await withMatchLock(matchId, crypto.randomUUID(), SYSTEM, (trx, m) => timeUp(trx, m, SYSTEM));
    await broadcastMatch(match);
  } catch (err) {
    if (err instanceof NotDue || err instanceof AlreadyApplied) {
      // Paused, adjusted or already ended in the meantime: look again at the real state.
      const m = await getKnex()('matches').where({ id: matchId }).first();
      if (m?.status === 'running' && m.timer_started_at != null) {
        const left = remainingAt(m);
        timers.set(matchId, setTimeout(() => fire(matchId), left + 20));
      }
      return;
    }
    console.error('time-up failed', err);
    if (attempt < 5) timers.set(matchId, setTimeout(() => fire(matchId, attempt + 1), 500));
  }
}

// On start-up: re-arm every running match; fire at once for those already past their time.
export async function restoreTimers() {
  const running = await getKnex()('matches').where({ status: 'running' }).whereNotNull('timer_started_at');
  for (const m of running) {
    const left = remainingAt(m);
    timers.set(m.id, setTimeout(() => fire(m.id), left + 20));
  }
  return running.length;
}

export function stopAllTimers() {
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
}
