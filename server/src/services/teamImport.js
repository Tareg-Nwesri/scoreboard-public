// Team import from a CSV export (name, slug, status, ...). The browser parses the file and
// sends the rows; this plans what happens to each row and applies it in one transaction.
import { getKnex } from '../db/knex.js';
import { AppError } from '../http/errors.js';

// Statuses that mean the team takes part: the team platform says "active", the entries list "مقبول".
const ACTIVE = new Set(['active', 'accepted', 'approved', 'confirmed', 'مقبول', 'مقبولة', 'نشط', 'نشطة', 'مؤكد']);
export const isActiveStatus = (s) => !s || ACTIVE.has(s);

const COLORS = ['#d7263d', '#1b6fe0', '#dd6b10', '#1f7a43', '#6f42c1', '#c2367a', '#0f8b8d', '#4b5260', '#8d6e1f', '#111318'];

// "desert-bots" -> "DB", "falcons" -> "FAL", "ثعالب الصحراء" -> "ثص". At most 6 characters.
export function shortNameFor(name, slug) {
  const words = (slug ? slug.split(/[-_\s]+/) : name.split(/\s+/)).filter(Boolean);
  if (words.length === 1 && /^[A-Za-z0-9]{2,6}$/.test(name.trim())) return name.trim().toUpperCase(); // "IST" stays "IST"
  let s = words.length >= 2 ? words.slice(0, 3).map((w) => w[0]).join('') : (words[0] ?? name).slice(0, 3);
  s = s.toUpperCase().slice(0, 6);
  return s || name.slice(0, 2);
}

// Returns one entry per row: { line, name, slug, status, action, reason?, teamId? }.
// action: add | update | same | skip | error
export async function planImport(db, eventId, rows, { includeInactive = false } = {}) {
  const teams = await db('teams').where({ event_id: eventId });
  const byKey = new Map(teams.filter((t) => t.import_key).map((t) => [t.import_key, t]));
  const byName = new Map(teams.map((t) => [t.name, t]));
  const seenKeys = new Set();
  const seenNames = new Set();
  return rows.map((r, i) => {
    const line = r.line ?? i + 2;
    const name = String(r.name ?? '').trim().replace(/\s+/g, ' ');
    const slug = String(r.slug ?? '').trim().toLowerCase().slice(0, 80) || null;
    const status = String(r.status ?? '').trim().toLowerCase() || null;
    const fromName = r.keyFromName === true; // the file had no slug: the key was made from the name
    const out = { line, name, slug, status };
    if (!name) return { ...out, action: 'error', reason: 'NAME_MISSING' };
    if (name.length > 60) return { ...out, action: 'error', reason: 'NAME_TOO_LONG' };
    if (!isActiveStatus(status) && !includeInactive) return { ...out, action: 'skip', reason: 'INACTIVE' };
    if (slug && seenKeys.has(slug)) return { ...out, action: 'error', reason: 'DUPLICATE_IN_FILE' };
    if (seenNames.has(name)) return { ...out, action: 'error', reason: 'DUPLICATE_IN_FILE' };
    if (slug) seenKeys.add(slug);
    seenNames.add(name);
    // Match by slug first; else by exact name, unless that team came from a different slug.
    const named = byName.get(name);
    let existing = slug ? byKey.get(slug) : null;
    if (!existing && named && (fromName || !named.import_key || named.import_key === slug)) existing = named;
    if (existing) {
      if (existing.name === name && (!slug || fromName || existing.import_key === slug)) return { ...out, action: 'same', teamId: existing.id, keep: fromName && !!existing.import_key };
      if (named && named.id !== existing.id) return { ...out, action: 'error', reason: 'NAME_TAKEN' };
      return { ...out, action: existing.name === name ? 'same' : 'update', teamId: existing.id, oldName: existing.name };
    }
    if (named) return { ...out, action: 'error', reason: 'NAME_TAKEN' };
    return { ...out, action: 'add' };
  });
}

export function summarize(plan) {
  const c = { add: 0, update: 0, same: 0, skip: 0, error: 0 };
  for (const p of plan) c[p.action] += 1;
  return c;
}

// Plans again under the lock (the list may have changed since the preview) and writes.
export async function applyImport(eventId, rows, opts = {}) {
  return getKnex().transaction(async (trx) => {
    const n = await trx('events').where({ id: eventId }).update({ updated_at: Date.now() }); // lock first
    if (!n) throw new AppError('NOT_FOUND');
    const plan = await planImport(trx, eventId, rows, opts);
    const count = Number((await trx('teams').where({ event_id: eventId }).count({ n: '*' }).first()).n);
    const t = Date.now();
    let added = 0;
    for (const p of plan) {
      if (p.action === 'add') {
        await trx('teams').insert({
          event_id: eventId, name: p.name, short_name: shortNameFor(p.name, p.slug), color: COLORS[(count + added) % COLORS.length],
          logo_path: null, sort_order: count + added, import_key: p.slug, created_at: t, updated_at: t,
        });
        added += 1;
      } else if (p.action === 'update') {
        await trx('teams').where({ id: p.teamId }).update({ name: p.name, import_key: p.slug ?? undefined, updated_at: t });
      } else if (p.action === 'same' && p.slug && !p.keep) {
        await trx('teams').where({ id: p.teamId }).whereNull('import_key').update({ import_key: p.slug });
      }
    }
    return plan;
  });
}
