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

async function setup(opts) {
  const s = await seedEvent(agent, opts);
  const admin = await connect(srv.url, { cookie, auth: { as: 'admin' } });
  const refs = [];
  for (const r of s.refs) {
    const login = await staffLogin(srv.url, r.link);
    refs.push(await connect(srv.url, { cookie: login.cookie, auth: { staffId: login.staff.id } }));
  }
  const opLogin = await staffLogin(srv.url, s.op.link);
  const op = await connect(srv.url, { cookie: opLogin.cookie, auth: { staffId: opLogin.staff.id } });
  const pub = await connect(srv.url);
  return { ...s, admin, refs, op, pub, close: () => [admin, op, pub, ...refs].forEach((x) => x.close()) };
}

describe('live actions', () => {
  it('full match: show, timer, score, KO reject, end, finish', async () => {
    const t = await setup({ scorerMode: 'shared' });
    const mid = t.match.id;
    const joined = await callRaw(t.pub, 'join', { room: `event:${t.ev.id}:public`, client: 'viewer', viewerId: 'v1' });
    expect(joined.ok).toBe(true);
    const pubStates = [];
    t.pub.on('match:state', (s) => pubStates.push(s));

    // Scoring is closed before the match runs.
    let r = await call(t.refs[0], 'score:set', { matchId: mid, teamId: t.a.id, criterionId: t.criteria[0].id, points: 3 });
    expect(r.error.code).toBe('SCORING_CLOSED');

    // Referees cannot show matches.
    r = await call(t.refs[0], 'match:show', { matchId: mid });
    expect(r.error.code).toBe('FORBIDDEN');

    r = await call(t.op, 'match:show', { matchId: mid });
    expect(r.ok).toBe(true);
    expect(r.match.status).toBe('on_screen');
    expect(r.match.cells).toHaveLength(4); // 2 teams x 1 shared card x 2 criteria

    r = await call(t.op, 'timer:start', { matchId: mid });
    expect(r.match.status).toBe('running');

    r = await call(t.refs[1], 'score:set', { matchId: mid, teamId: t.a.id, criterionId: t.criteria[1].id, points: 9 });
    expect(r.error.code).toBe('POINTS_OUT_OF_RANGE');
    expect(r.error.details).toEqual({ min: 0, max: 5 });

    r = await call(t.refs[1], 'score:add', { matchId: mid, teamId: t.a.id, criterionId: t.criteria[0].id, delta: 2 });
    expect(r.ok).toBe(true);
    expect(r.match.totals[0].total).toBe(2);

    // Same actionId twice: answered as a repeat, applied once.
    const actionId = crypto.randomUUID();
    const p = { actionId, matchId: mid, teamId: t.b.id, criterionId: t.criteria[0].id, delta: 1 };
    expect((await callRaw(t.refs[2], 'score:add', p)).ok).toBe(true);
    expect(await callRaw(t.refs[2], 'score:add', p)).toEqual({ ok: true, repeated: true });

    // Undo own last action.
    r = await call(t.refs[2], 'score:undo', { matchId: mid });
    expect(r.ok).toBe(true);
    expect(r.match.totals[1].total).toBe(0);
    r = await call(t.refs[2], 'score:undo', { matchId: mid });
    expect(r.error.code).toBe('NOTHING_TO_UNDO');

    // KO call pauses the timer; a second call is refused; admin rejects.
    r = await call(t.refs[0], 'ko:call', { matchId: mid, teamId: t.a.id });
    expect(r.match.status).toBe('ko_pending');
    expect(r.match.timer.startedAt).toBeNull();
    r = await call(t.refs[1], 'ko:call', { matchId: mid, teamId: t.b.id });
    expect(r.error.code).toBe('KO_ALREADY_PENDING');
    r = await call(t.op, 'ko:confirm', { matchId: mid });
    expect(r.error.code).toBe('FORBIDDEN');
    r = await call(t.admin, 'ko:reject', { matchId: mid });
    expect(r.match.status).toBe('paused');

    r = await call(t.op, 'match:end', { matchId: mid });
    expect(r.match.status).toBe('judging');
    r = await call(t.op, 'match:finish', { matchId: mid });
    expect(r.match.status).toBe('finished');
    expect(r.match.winnerTeamId).toBe(t.a.id);
    expect(r.match.winMethod).toBe('points');

    // A finished match can be taken off the screen; its result stays.
    r = await call(t.op, 'match:clear', { matchId: mid });
    expect(r.ok).toBe(true);
    expect(r.match.status).toBe('finished');
    expect(r.match.winnerTeamId).toBe(t.a.id);
    r = await call(t.op, 'match:clear', { matchId: mid });
    expect(r.ok).toBe(true);

    await new Promise((res) => setTimeout(res, 100));
    const versions = pubStates.map((s) => s.version);
    expect(versions.length).toBeGreaterThan(5);
    expect([...versions].sort((x, y) => x - y)).toEqual(versions);
    expect(new Set(versions).size).toBe(versions.length);
    expect(JSON.stringify(pubStates)).not.toContain('Ref 1');
    t.close();
  });

  it('separate mode: own card only, finish needs complete cards (admin can force), tie needs decision', async () => {
    const t = await setup({ scorerMode: 'separate', referees: 2 });
    const mid = t.match.id;
    await call(t.admin, 'match:show', { matchId: mid });
    await call(t.admin, 'timer:start', { matchId: mid });
    // score:add is not for separate mode.
    let r = await call(t.refs[0], 'score:add', { matchId: mid, teamId: t.a.id, criterionId: t.criteria[0].id, delta: 1 });
    expect(r.error.code).toBe('NOT_YOUR_CARD');
    // A card the client asks for is ignored: the server chooses the referee's own card.
    r = await call(t.refs[0], 'score:set', { matchId: mid, teamId: t.a.id, criterionId: t.criteria[0].id, points: 4, card: `staff:${t.refs.length}` });
    expect(r.ok).toBe(true);
    const mine = r.match.cells.find((c) => c.points === 4);
    expect(mine.card).toBe(`staff:${t.refs[0] && r.match.cards[0].staffId}`);

    r = await call(t.admin, 'match:end', { matchId: mid });
    r = await call(t.op, 'match:finish', { matchId: mid });
    expect(r.error.code).toBe('CARDS_INCOMPLETE');
    r = await call(t.admin, 'match:finish', { matchId: mid, force: true });
    expect(r.match.status).toBe('finished');
    t.close();

    const u = await setup({ scorerMode: 'shared', referees: 1 });
    await call(u.admin, 'match:show', { matchId: u.match.id });
    await call(u.admin, 'timer:start', { matchId: u.match.id });
    await call(u.admin, 'match:end', { matchId: u.match.id });
    r = await call(u.admin, 'match:finish', { matchId: u.match.id });
    expect(r.error.code).toBe('TIE_NEEDS_DECISION');
    r = await call(u.admin, 'match:pickWinner', { matchId: u.match.id, teamId: u.b.id });
    expect(r.match.winnerTeamId).toBe(u.b.id);
    expect(r.match.winMethod).toBe('tie_decision');
    u.close();
  });

  it('single mode: only the head referee scores', async () => {
    const t = await setup({ scorerMode: 'single', referees: 2 });
    const mid = t.match.id;
    await call(t.op, 'match:show', { matchId: mid });
    await call(t.op, 'timer:start', { matchId: mid });
    let r = await call(t.refs[1], 'score:set', { matchId: mid, teamId: t.a.id, criterionId: t.criteria[0].id, points: 1 });
    expect(r.error.code).toBe('NOT_YOUR_CARD');
    r = await call(t.refs[0], 'score:set', { matchId: mid, teamId: t.a.id, criterionId: t.criteria[0].id, points: 1 });
    expect(r.ok).toBe(true);
    t.close();
  });

  it('time runs out on the server and the match goes to judging', async () => {
    const t = await setup({ scorerMode: 'shared', referees: 1 });
    const mid = t.match.id;
    await agent.put(`/api/events/${t.ev.id}/matches/${mid}`).send({ timerLengthMs: 10_000 }).expect(200);
    await call(t.op, 'match:show', { matchId: mid });
    await call(t.op, 'timer:start', { matchId: mid });
    const r = await call(t.op, 'timer:adjust', { matchId: mid, deltaMs: -9_700 });
    expect(r.match.timer.remainingMs).toBeLessThanOrEqual(300);
    await new Promise((res) => setTimeout(res, 700));
    const m = await srv.knex('matches').where({ id: mid }).first();
    expect(m.status).toBe('judging');
    expect(m.timer_remaining_ms).toBe(0);
    t.close();
  });

  it('another match cannot be shown while one is live; public cannot act or join staff rooms', async () => {
    const t = await setup({ scorerMode: 'shared', referees: 1 });
    const m2 = (await agent.post(`/api/events/${t.ev.id}/matches`).send({ teamAId: t.b.id, teamBId: t.a.id }).expect(201)).body;
    await call(t.op, 'match:show', { matchId: t.match.id });
    await call(t.op, 'timer:start', { matchId: t.match.id });
    let r = await call(t.op, 'match:show', { matchId: m2.id });
    expect(r.error.code).toBe('ANOTHER_MATCH_LIVE');
    r = await call(t.pub, 'timer:pause', { matchId: t.match.id });
    expect(r.error.code).toBe('UNAUTHENTICATED');
    r = await callRaw(t.pub, 'join', { room: `match:${t.match.id}` });
    expect(r.error.code).toBe('FORBIDDEN');
    t.close();
  });
});
