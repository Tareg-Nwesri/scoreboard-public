// A referee who may also run fights from the referee pad: pick the teams, put the fight on,
// start/stop the timer and finish it (the "runner" permission).
export async function up(knex) {
  await knex.schema.alterTable('staff', (t) => {
    t.boolean('can_run').notNullable().defaultTo(false);
  });
}

export async function down(knex) {
  await knex.schema.alterTable('staff', (t) => {
    t.dropColumn('can_run');
  });
}
