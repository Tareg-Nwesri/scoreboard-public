// The spin-wheel draw of an event: which teams are still on the wheel and the order they came out.
// JSON text: { pool: [teamId], drawn: [teamId], seq, spin: { seq, teamId, poolBefore, at } | null }.
export async function up(knex) {
  await knex.schema.alterTable('events', (t) => {
    t.text('draw_state').nullable();
  });
}

export async function down(knex) {
  await knex.schema.alterTable('events', (t) => {
    t.dropColumn('draw_state');
  });
}
