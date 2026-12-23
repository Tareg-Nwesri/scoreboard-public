// The many-referees-at-once test (LLD, Test design): proves the locking.
// 4 referees press +1 at the same moment, 20 rounds: total must be exactly 80, no save lost or doubled.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import { startServer, adminAgent, seedEvent, staffLogin, adminCookie, connect, call, callRaw } from '../helpers.js';

let srv, agent, cookie;
beforeAll(async () => {
  srv = await startServer();
  agent = await adminAgent(srv.app);
  cookie = await adminCookie(srv.url);
});
afterAll(() => srv.close());

async function prepare(scorerMode) {
  const s = await seedEvent(agent, { scorerMode, referees: 4 });
  const admin = await connect(srv.url, { cookie, auth: { as: 'admin' } });
  const refs = [];
  for (const r of s.refs) {
    const login = await staffLogin(srv.url, r.link);
    refs.push(await connect(srv.url, { cookie: login.cookie, auth: { staffId: login.staff.id } }));
  }
  const pub = await connect(srv.url);
  await callRaw(pub, 'join', { room: `event:${s.ev.id}:public`, client: 'viewer', viewerId: 'p' });
  const seen = [];
  pub.on('match:state', (st) => seen.push(st.version));
  await call(admin, 'match:show', { matchId: s.match.id });
  await call(admin, 'timer:start', { matchId: s.match.id });
  const before = (await srv.knex('matches').where({ id: s.match.id }).first()).version;
  return { ...s, admin, refs, pub, seen, before, close: () => [admin, pub, ...refs].forEach((x) => x.close()) };
}

describe('many referees at once', () => {
  it('shared mode: 4 x +1, 20 rounds = exactly 80; repeats are answered, not applied', async () => {
    const t = await prepare('shared');
    const crit = t.criteria[0].id;
    const sent = [];
    for (let round = 0; round < 20; round++) {
      const msgs = t.refs.map(() => ({ actionId: crypto.randomUUID(), matchId: t.match.id, teamId: t.a.id, criterionId: crit, delta: 1 }));
      sent.push(...msgs);
      const acks = await Promise.all(t.refs.map((s, i) => callRaw(s, 'score:add', msgs[i])));
      for (const a of acks) expect(a.ok, JSON.stringify(a)).toBe(true);
    }
    await new Promise((r) => setTimeout(r, 1100)); // stay under the 20 actions/second limit
    const repeats = await Promise.all(sent.slice(0, 10).map((m, i) => callRaw(t.refs[i % 4], 'score:add', m)));
    expect(repeats.every((r) => r.ok && r.repeated)).toBe(true);

    const cells = await srv.knex('score_cells').where({ match_id: t.match.id, team_id: t.a.id, criterion_id: crit });
    expect(cells).toHaveLength(1);
    expect(cells[0].points).toBe(80);
    const adds = await srv.knex('score_events').where({ match_id: t.match.id, kind: 'add' }).count({ n: '*' }).first();
    expect(Number(adds.n)).toBe(80);
    const after = (await srv.knex('matches').where({ id: t.match.id }).first()).version;
    expect(after - t.before).toBe(80);

    await new Promise((r) => setTimeout(r, 200));
    expect(new Set(t.seen).size).toBe(t.seen.length);
    expect([...t.seen].sort((a, b) => a - b)).toEqual(t.seen);
    t.close();
  });

  it('separate mode: each referee on their own card with score:set, totals exact', async () => {
    const t = await prepare('separate');
    for (let round = 1; round <= 20; round++) {
      const acks = await Promise.all(
        t.refs.map((s) => call(s, 'score:set', { matchId: t.match.id, teamId: t.a.id, criterionId: t.criteria[0].id, points: round })),
      );
      for (const a of acks) expect(a.ok, JSON.stringify(a)).toBe(true);
    }
    const state = await call(t.admin, 'timer:pause', { matchId: t.match.id });
    expect(state.match.totals[0].perCard).toEqual([20, 20, 20, 20]);
    expect(state.match.totals[0].total).toBe(80);
    const sets = await srv.knex('score_events').where({ match_id: t.match.id, kind: 'set' }).count({ n: '*' }).first();
    expect(Number(sets.n)).toBe(80);
    t.close();
  });
});
