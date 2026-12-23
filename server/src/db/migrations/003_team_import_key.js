// Teams imported from a CSV keep the source system's slug, so a later import of the same
// file updates them instead of adding them twice.
export async function up(knex) {
  await knex.schema.alterTable('teams', (t) => {
    t.string('import_key', 80);
  });
  await knex.schema.alterTable('teams', (t) => {
    t.unique(['event_id', 'import_key'], { indexName: 'teams_event_import_key_unique' });
  });
}

export async function down(knex) {
  await knex.schema.alterTable('teams', (t) => {
    t.dropUnique(['event_id', 'import_key'], 'teams_event_import_key_unique');
    t.dropColumn('import_key');
  });
}
