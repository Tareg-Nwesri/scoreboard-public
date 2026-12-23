// After a fight's result changes: if it belongs to a finals bracket, update the next fights.
import { getKnex } from '../db/knex.js';
import { lockedBracket, sync } from './bracket.js';

export async function syncForMatch(matchId) {
  const knex = getKnex();
  const m = await knex('matches').where({ id: matchId }).first('bracket_id', 'event_id');
  if (!m?.bracket_id) return false;
  await lockedBracket(knex, m.event_id, (trx) => sync(trx, m.bracket_id));
  return true;
}
