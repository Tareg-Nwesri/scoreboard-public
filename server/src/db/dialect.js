// Everything that only works on one database lives here.
export function poolConfig(client) {
  if (client === 'better-sqlite3') {
    return {
      min: 1,
      max: 1, // one writer; Knex queues transactions one after another
      afterCreate(conn, done) {
        conn.pragma('journal_mode = WAL');
        conn.pragma('synchronous = NORMAL');
        conn.pragma('foreign_keys = ON');
        conn.pragma('busy_timeout = 5000');
        done(null, conn);
      },
    };
  }
  return {
    min: 2,
    max: 10,
    afterCreate(conn, done) {
      conn.query("SET lock_timeout = '5s'", (err) => done(err, conn));
    },
  };
}

export function isSqlite(knex) {
  return knex.client.config.client === 'better-sqlite3';
}

// SQLite returns 0/1 for booleans; PostgreSQL returns true/false.
export const bool = (v) => v === true || v === 1 || v === '1';
// SQLite returns json columns as text.
export const json = (v) => (v == null ? null : typeof v === 'string' ? JSON.parse(v) : v);
// A criterion's quick-add buttons ([{ label, points }]); a missing or broken value means none.
export const quickAdds = (c) => {
  try {
    const v = json(c.quick_adds);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
