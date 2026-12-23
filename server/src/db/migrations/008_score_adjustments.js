// Manual leaderboard points: the operator adds (or takes away) points from a team without a fight.
// Each row is a signed amount; it counts on the leaderboard day it was made in, like a finished match,
// and is added to the team's fight points. "Set the total" is stored as the difference needed.
export async function up(knex) {
  await knex.schema.createTable('score_adjustments', (t) => {
    t.increments('id');
    t.integer('event_id').notNullable().references('events.id').onDelete('RESTRICT');
    t.integer('team_id').notNullable().references('teams.id').onDelete('RESTRICT');
    t.float('points').notNullable();
    t.string('note', 80);
    t.string('created_by', 80);
    t.bigInteger('created_at').notNullable();
    t.bigInteger('updated_at').notNullable();
    t.index(['event_id', 'created_at']);
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('score_adjustments');
}
