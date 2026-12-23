// Daily leaderboard. A "day" is a time window per event. The open day (closed_at null)
// is ranked live from the matches finished inside it; resetting closes it, freezes its
// standings into `snapshot` (JSON) and opens the next day.
export async function up(knex) {
  await knex.schema.createTable('leaderboard_days', (t) => {
    t.increments('id');
    t.integer('event_id').notNullable().references('events.id').onDelete('RESTRICT');
    t.string('label', 60);
    t.bigInteger('started_at').notNullable();
    t.bigInteger('closed_at');
    t.text('snapshot');
    t.bigInteger('created_at').notNullable();
    t.bigInteger('updated_at').notNullable();
    t.index(['event_id', 'started_at']);
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('leaderboard_days');
}
