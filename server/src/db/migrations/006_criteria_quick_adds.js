// Quick-add buttons per criterion, e.g. "strong hit +5", "normal hit +3".
// Stored as a JSON array of { label, points } (text, so SQLite and PostgreSQL read it the same).
export async function up(knex) {
  await knex.schema.alterTable('criteria', (t) => {
    t.text('quick_adds').nullable();
  });
}

export async function down(knex) {
  await knex.schema.alterTable('criteria', (t) => {
    t.dropColumn('quick_adds');
  });
}
