// Knockout finals: a bracket per event (seeded teams, byes for missing seats, optional 3rd-place
// fight). Its fights are ordinary matches tagged with bracket_id / bracket_round / bracket_index.
export async function up(knex) {
  await knex.schema.createTable('brackets', (t) => {
    t.increments('id');
    t.integer('event_id').notNullable().references('events.id').onDelete('CASCADE');
    t.string('name', 80);
    t.integer('size').notNullable(); // seats: 2, 4, 8, 16 or 32
    t.boolean('third_place').notNullable().defaultTo(false);
    t.text('seeds').notNullable(); // JSON [teamId] best seed first; fewer than size = byes
    t.bigInteger('created_at').notNullable();
    t.bigInteger('updated_at').notNullable();
  });
  await knex.schema.alterTable('matches', (t) => {
    // Plain columns (no foreign key): adding one would make SQLite rebuild the whole matches table.
    t.integer('bracket_id').nullable().index();
    t.integer('bracket_round').nullable(); // 1 = first round ... last = final
    t.integer('bracket_index').nullable(); // position in the round; in the last round 1 = 3rd place
  });
}

export async function down(knex) {
  await knex.schema.alterTable('matches', (t) => {
    t.dropColumn('bracket_index');
    t.dropColumn('bracket_round');
    t.dropColumn('bracket_id');
  });
  await knex.schema.dropTable('brackets');
}
