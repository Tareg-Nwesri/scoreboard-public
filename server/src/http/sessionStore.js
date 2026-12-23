// A small express-session store on the sessions table (works on SQLite and PostgreSQL through Knex).
import session from 'express-session';

export class KnexSessionStore extends session.Store {
  constructor(getKnex) {
    super();
    this.getKnex = getKnex;
    this.timer = setInterval(() => this.prune().catch(() => {}), 15 * 60 * 1000);
    this.timer.unref();
  }
  prune() {
    return this.getKnex()('sessions').where('expired', '<', Date.now()).del();
  }
  get(sid, cb) {
    this.getKnex()('sessions').where({ sid }).first()
      .then((row) => cb(null, row && Number(row.expired) > Date.now() ? JSON.parse(row.sess) : null))
      .catch(cb);
  }
  set(sid, sess, cb) {
    const expired = sess.cookie?.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + 12 * 3600e3;
    this.getKnex()('sessions')
      .insert({ sid, sess: JSON.stringify(sess), expired })
      .onConflict('sid').merge()
      .then(() => cb?.(null))
      .catch((e) => cb?.(e));
  }
  destroy(sid, cb) {
    this.getKnex()('sessions').where({ sid }).del().then(() => cb?.(null)).catch((e) => cb?.(e));
  }
  touch(sid, sess, cb) {
    this.set(sid, sess, cb);
  }
}
