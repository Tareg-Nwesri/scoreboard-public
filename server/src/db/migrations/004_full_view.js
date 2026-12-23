// What the full-screen overlay shows: 'auto' runs the end-of-match sequence (referee check, final
// points, winner, then the leaderboard); 'match' and 'leaderboard' let the operator force one view.
export async function up(knex) {
  await knex.schema.alterTable('events', (t) => {
    t.string('full_view', 12).notNullable().defaultTo('auto');
  });
}

export async function down(knex) {
  await knex.schema.alterTable('events', (t) => {
    t.dropColumn('full_view');
  });
}
