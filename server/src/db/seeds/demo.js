// Demo event: 10 teams, 3 criteria, 4 referees and 1 operator, 5 matches. Prints the staff links.
// Usage: demo.js [slug] [ar|en]   (default: demo ar)
import { getKnex } from '../knex.js';
import { config } from '../../config.js';
import { ensureAdmin } from '../seed.js';
import { hashSecret, newSecret } from '../../http/auth.js';

const knex = getKnex();
await knex.migrate.latest();
const admin = await ensureAdmin(knex, { username: config.ADMIN_USERNAME, password: config.ADMIN_PASSWORD });
if (admin?.generatedPassword) console.log(`Admin: ${admin.username} / ${admin.generatedPassword}`);

const slug = process.argv[2] ?? 'demo';
const lang = process.argv[3] ?? 'ar';
const TEXT = {
  ar: {
    event: 'بطولة قتال الروبوتات', round: 'الجولة 1', operator: 'المشغّل',
    teams: ['الفك الحديدي', 'مطرقة الفولت', 'السرعوف الفولاذي', 'صندوق النار', 'ساحق البايت', 'نوفا الدوّارة', 'العاصفة', 'الصقر', 'المدمّر', 'البرق'],
    criteria: ['الضرر', 'الهجوم', 'السيطرة'], referees: ['سارة', 'عمر', 'لينا', 'خالد'],
  },
  en: {
    event: 'Robot Fight Demo', round: 'Round 1', operator: 'Operator',
    teams: ['Iron Jaw', 'Volt Hammer', 'Steel Mantis', 'Fire Box', 'Byte Crusher', 'Spin Nova', 'Storm', 'Falcon', 'Destroyer', 'Bolt'],
    criteria: ['Damage', 'Aggression', 'Control'], referees: ['Sara', 'Omar', 'Lina', 'Khaled'],
  },
};
if (!TEXT[lang]) {
  console.error(`Unknown language "${lang}". Use ar or en.`);
  process.exit(1);
}
const text = TEXT[lang];
if (await knex('events').where({ slug }).first()) {
  console.log(`Event "${slug}" already exists; nothing to do.`);
  process.exit(0);
}
const t = Date.now();
const stamp = { created_at: t, updated_at: t };
const [ev] = await knex('events').insert({
  name: text.event, slug, language: lang, digits: 'latin', points_mode: 'criteria',
  scorer_mode: 'separate', combine_method: 'sum', timer_default_ms: 180000, ...stamp,
}).returning('id');
const eventId = ev.id ?? ev;

const looks = [
  ['IJ', '#d7263d'], ['VH', '#1b6fe0'], ['SM', '#2a9d5b'], ['FB', '#e07b1b'], ['BC', '#7a3fd1'],
  ['NV', '#0f9aa8'], ['STM', '#c2185b'], ['FAL', '#5d6d7e'], ['DST', '#8d6e1f'], ['BLT', '#1565c0'],
];
const teamIds = [];
for (const [i, [short, color]] of looks.entries()) {
  const [r] = await knex('teams').insert({ event_id: eventId, name: text.teams[i], short_name: short, color, sort_order: i, ...stamp }).returning('id');
  teamIds.push(r.id ?? r);
}
for (const [i, [name, max]] of text.criteria.map((c, n) => [c, [5, 3, 3][n]]).entries()) {
  await knex('criteria').insert({ event_id: eventId, name, min_points: 0, max_points: max, sort_order: i, ...stamp });
}
const base = config.PUBLIC_URL.replace(/\/$/, '');
const links = [];
for (const [i, name] of text.referees.entries()) {
  const secret = newSecret();
  await knex('staff').insert({ event_id: eventId, name, role: 'referee', is_head: i === 0, locale: lang, token_hash: hashSecret(secret), ...stamp });
  links.push(`${name}: ${base}/r/${secret}`);
}
const opSecret = newSecret();
await knex('staff').insert({ event_id: eventId, name: text.operator, role: 'operator', locale: lang, token_hash: hashSecret(opSecret), ...stamp });
links.push(`Operator: ${base}/op/${opSecret}`);
for (let i = 0; i < 5; i++) {
  await knex('matches').insert({
    event_id: eventId, order_no: i + 1, round_label: text.round, team_a_id: teamIds[i * 2], team_b_id: teamIds[i * 2 + 1],
    status: 'scheduled', scorer_mode: 'separate', combine_method: 'sum', timer_length_ms: 180000, timer_remaining_ms: 180000,
    version: 0, ...stamp,
  });
}
console.log(`Demo event "${slug}" created (id ${eventId}).`);
console.log(links.join('\n'));
console.log(`Public: ${base}/live/${slug}\nOverlay: ${base}/overlay/${slug}`);
await knex.destroy();
