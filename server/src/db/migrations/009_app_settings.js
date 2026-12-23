// App-wide settings (not tied to one event). First key: live_event_id, the "on-air" event that
// /overlay/current, /live/current, /board/current and the OBS bridge follow.
export async function up(knex) {
  await knex.schema.createTable('app_settings', (t) => {
    t.string('key', 64).primary();
    t.text('value').nullable();
    t.bigInteger('updated_at').notNullable();
  });
}

export async function down(knex) {
  await knex.schema.dropTable('app_settings');
}
