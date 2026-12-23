// withMatchLock(): every live action on a match runs inside this helper.
// Works like Laravel's DB::transaction() + lockForUpdate(): all or nothing,
// and two actions on the same match never run at the same time.
import { getKnex } from './knex.js';
import { AppError } from '../http/errors.js';
import { loadMatchState } from '../services/matchState.js';

export class AlreadyApplied extends Error {
  constructor(event) {
    super('ALREADY_APPLIED');
    this.event = event;
  }
}

export async function withMatchLock(matchId, actionId, actor, work) {
  const knex = getKnex();
  return knex.transaction(async (trx) => {
    // 1. Take the lock: the first write in the transaction.
    //    SQLite: takes the database write lock at once (same as BEGIN IMMEDIATE).
    //    PostgreSQL: locks the match row until commit.
    const updated = await trx('matches').where({ id: matchId }).increment('version', 1);
    if (updated === 0) throw new AppError('MATCH_NOT_FOUND');

    // 2. Repeat check: the same tap sent twice is answered, not applied.
    const seen = await trx('score_events').where({ action_id: actionId }).first();
    if (seen) throw new AlreadyApplied(seen);

    // 3. Read the match as it is now, under the lock.
    const match = await trx('matches').where({ id: matchId }).first();

    // 4. Do the work: state machine, rules, writes.
    const result = await work(trx, match);

    // 5. Log it in the same transaction.
    const [ev] = await trx('score_events')
      .insert({
        action_id: actionId,
        match_id: matchId,
        match_version: match.version,
        actor_role: actor.role === 'runner' ? 'referee' : actor.role,
        actor_id: actor.id ?? null,
        kind: result.kind,
        payload: JSON.stringify(result.payload ?? {}),
        reverses_event_id: result.reversesEventId ?? null,
        created_at: Date.now(),
      })
      .returning('id');
    const state = await loadMatchState(trx, matchId);
    return { match: state, event: { ...result, id: ev?.id ?? ev } };
  });
}
