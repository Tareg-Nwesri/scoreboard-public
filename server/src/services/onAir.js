// The "on-air" event: the one OBS and the public "current" links follow. Chosen in Admin > Settings.
// If none was chosen (or it was deleted/archived), the newest open event is used.
import { AppError } from '../http/errors.js';

export const CURRENT_SLUG = 'current';
const KEY = 'live_event_id';

export async function chosenOnAirId(knex) {
  const row = await knex('app_settings').where({ key: KEY }).first();
  const id = row?.value ? Number(row.value) : null;
  return Number.isInteger(id) ? id : null;
}

export async function onAirEvent(knex) {
  const id = await chosenOnAirId(knex);
  if (id) {
    const e = await knex('events').where({ id }).whereNull('archived_at').first();
    if (e) return { event: e, chosen: true };
  }
  const e = await knex('events').whereNull('archived_at').orderBy('id', 'desc').first();
  return { event: e ?? null, chosen: false };
}

export async function setOnAir(knex, eventId) {
  if (eventId != null) {
    const e = await knex('events').where({ id: eventId }).first();
    if (!e) throw new AppError('NOT_FOUND');
  }
  const value = eventId == null ? null : String(eventId);
  const t = Date.now();
  await knex('app_settings').insert({ key: KEY, value, updated_at: t }).onConflict('key').merge({ value, updated_at: t });
}

// An event row by slug; the slug "current" means the on-air event.
export async function eventBySlug(knex, slug) {
  const e = slug === CURRENT_SLUG ? (await onAirEvent(knex)).event : await knex('events').where({ slug }).first();
  if (!e) throw new AppError('NOT_FOUND');
  return e;
}
