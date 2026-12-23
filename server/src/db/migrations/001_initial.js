// All tables of version 1, as specified in the LLD (Table specifications).
// Times are UTC milliseconds stored as bigint.

function stamps(t) {
  t.bigInteger('created_at').notNullable();
  t.bigInteger('updated_at').notNullable();
}

export async function up(knex) {
  await knex.schema.createTable('admin_users', (t) => {
    t.increments('id');
    t.string('username', 40).notNullable().unique();
    t.string('password_hash', 100).notNullable();
    t.string('locale', 2).notNullable().defaultTo('ar');
    t.bigInteger('last_login_at');
    stamps(t);
  });

  await knex.schema.createTable('events', (t) => {
    t.increments('id');
    t.string('name', 120).notNullable();
    t.string('slug', 40).notNullable().unique();
    t.string('logo_path', 200);
    t.string('language', 2).notNullable().defaultTo('ar');
    t.string('digits', 6).notNullable().defaultTo('latin');
    t.string('points_mode', 10).notNullable().defaultTo('criteria');
    t.string('scorer_mode', 10).notNullable().defaultTo('single');
    t.string('combine_method', 10).notNullable().defaultTo('sum');
    t.boolean('show_live_scores').notNullable().defaultTo(true);
    t.boolean('show_viewer_count').notNullable().defaultTo(false);
    t.integer('peak_viewers').notNullable().defaultTo(0);
    t.bigInteger('peak_viewers_at');
    t.integer('timer_default_ms').notNullable().defaultTo(180000);
    t.text('theme');
    // Addition to the LLD: what the overlay shows when OBS uses /overlay/:slug
    // without ?layout=. Lets the operator switch full / bar / hidden live.
    t.string('overlay_layout', 6).notNullable().defaultTo('full');
    t.integer('on_screen_match_id'); // FK added after matches exists (SQLite: kept as a plain column)
    t.bigInteger('archived_at');
    stamps(t);
    t.check("language in ('ar','en')", [], 'events_language_chk');
    t.check("digits in ('latin','arabic')", [], 'events_digits_chk');
    t.check("points_mode in ('criteria','counter')", [], 'events_points_mode_chk');
    t.check("scorer_mode in ('single','shared','separate')", [], 'events_scorer_mode_chk');
    t.check("combine_method in ('sum','average','none')", [], 'events_combine_chk');
    t.check("overlay_layout in ('full','bar','hidden')", [], 'events_overlay_layout_chk');
  });

  await knex.schema.createTable('teams', (t) => {
    t.increments('id');
    t.integer('event_id').notNullable().references('events.id').onDelete('RESTRICT');
    t.string('name', 60).notNullable();
    t.string('short_name', 6).notNullable();
    t.string('color', 7).notNullable();
    t.string('logo_path', 200);
    t.integer('sort_order').notNullable().defaultTo(0);
    stamps(t);
    t.unique(['event_id', 'name']);
  });

  await knex.schema.createTable('criteria', (t) => {
    t.increments('id');
    t.integer('event_id').notNullable().references('events.id').onDelete('RESTRICT');
    t.string('name', 40).notNullable();
    t.integer('min_points').notNullable().defaultTo(0);
    t.integer('max_points').notNullable();
    t.integer('sort_order').notNullable().defaultTo(0);
    stamps(t);
    t.unique(['event_id', 'name']);
    t.check('min_points < max_points', [], 'criteria_range_chk');
  });

  await knex.schema.createTable('staff', (t) => {
    t.increments('id');
    t.integer('event_id').notNullable().references('events.id').onDelete('RESTRICT');
    t.string('name', 60).notNullable();
    t.string('role', 10).notNullable().defaultTo('referee');
    t.string('token_hash', 64).notNullable().unique();
    t.boolean('is_head').notNullable().defaultTo(false);
    t.boolean('is_active').notNullable().defaultTo(true);
    t.string('locale', 2).notNullable().defaultTo('ar');
    t.bigInteger('last_seen_at');
    stamps(t);
    t.check("role in ('referee','operator')", [], 'staff_role_chk');
  });

  await knex.schema.createTable('matches', (t) => {
    t.increments('id');
    t.integer('event_id').notNullable().references('events.id').onDelete('RESTRICT');
    t.integer('order_no').notNullable();
    t.string('round_label', 40);
    t.integer('team_a_id').notNullable().references('teams.id').onDelete('RESTRICT');
    t.integer('team_b_id').notNullable().references('teams.id').onDelete('RESTRICT');
    t.string('status', 12).notNullable().defaultTo('scheduled');
    t.string('status_before_ko', 12);
    t.string('scorer_mode', 10).notNullable();
    t.string('combine_method', 10).notNullable();
    t.integer('head_referee_id').references('staff.id').onDelete('SET NULL');
    t.integer('timer_length_ms').notNullable();
    t.bigInteger('timer_started_at');
    t.integer('timer_remaining_ms').notNullable();
    t.integer('ko_pending_team_id').references('teams.id').onDelete('RESTRICT');
    t.integer('winner_team_id').references('teams.id').onDelete('RESTRICT');
    t.string('win_method', 14);
    t.integer('version').notNullable().defaultTo(0);
    t.bigInteger('started_at');
    t.bigInteger('finished_at');
    stamps(t);
    t.index(['event_id', 'order_no']);
    t.check('team_a_id <> team_b_id', [], 'matches_teams_chk');
    t.check(
      "status in ('scheduled','on_screen','running','paused','ko_pending','judging','finished','cancelled')",
      [], 'matches_status_chk');
    t.check("win_method is null or win_method in ('points','ko','tie_decision')", [], 'matches_win_method_chk');
  });

  await knex.schema.createTable('score_cells', (t) => {
    t.increments('id');
    t.integer('match_id').notNullable().references('matches.id').onDelete('RESTRICT');
    t.integer('team_id').notNullable().references('teams.id').onDelete('RESTRICT');
    t.integer('criterion_id').references('criteria.id').onDelete('RESTRICT');
    t.string('card', 20).notNullable();
    t.integer('staff_id').references('staff.id').onDelete('RESTRICT');
    t.integer('points').notNullable().defaultTo(0);
    // Addition to the LLD: true once anyone saved this cell. Needed for CARDS_INCOMPLETE,
    // because a 0 that was never touched and a 0 that was chosen look the same.
    t.boolean('touched').notNullable().defaultTo(false);
    stamps(t);
    t.check("(card = 'shared' and staff_id is null) or (card <> 'shared' and staff_id is not null)", [], 'score_cells_card_chk');
  });
  await knex.raw(
    'create unique index score_cells_unique on score_cells (match_id, team_id, card, coalesce(criterion_id, 0))');

  await knex.schema.createTable('score_events', (t) => {
    t.increments('id');
    t.string('action_id', 36).notNullable().unique();
    t.integer('match_id').notNullable().references('matches.id').onDelete('RESTRICT');
    t.integer('match_version').notNullable();
    t.string('actor_role', 10).notNullable();
    t.integer('actor_id');
    t.string('kind', 14).notNullable();
    t.text('payload').notNullable();
    t.integer('reverses_event_id').references('score_events.id');
    t.bigInteger('created_at').notNullable();
    t.index(['match_id', 'id']);
    t.check("actor_role in ('admin','operator','referee','system')", [], 'score_events_role_chk');
    t.check(
      "kind in ('set','add','undo','correct','ko_call','ko_confirm','ko_reject','timer_start','timer_pause'," +
        "'timer_reset','timer_adjust','show','hide','end','time_up','finish','pick_winner','cancel')",
      [], 'score_events_kind_chk');
  });

  await knex.schema.createTable('sessions', (t) => {
    t.string('sid', 255).primary();
    t.text('sess').notNullable();
    t.bigInteger('expired').notNullable().index();
  });
}

export async function down(knex) {
  for (const name of ['sessions', 'score_events', 'score_cells', 'matches', 'staff', 'criteria', 'teams', 'events', 'admin_users']) {
    await knex.schema.dropTableIfExists(name);
  }
}
