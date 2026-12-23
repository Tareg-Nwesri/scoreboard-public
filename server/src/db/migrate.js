import { getKnex } from './knex.js';

const knex = getKnex();
const [batch, list] = await knex.migrate.latest();
console.log(list.length ? `Migrated batch ${batch}: ${list.join(', ')}` : 'Already up to date');
await knex.destroy();
