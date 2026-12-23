import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { startServer, adminAgent, seedEvent, connect, callRaw, staffLogin } from '../helpers.js';

let srv, agent;
beforeAll(async () => {
  srv = await startServer();
  agent = await adminAgent(srv.app);
});
afterAll(() => srv.close());

async function finish(s, match, ptsA, ptsB) {
  const k = srv.knex;
  const t = Date.now();
  const [c] = s.criteria;
  await k('score_cells').insert([
    { match_id: match.id, team_id: match.teamAId, criterion_id: c.id, card: 'shared', points: ptsA, touched: true, created_at: t, updated_at: t },
    { match_id: match.id, team_id: match.teamBId, criterion_id: c.id, card: 'shared', points: ptsB, touched: true, created_at: t, updated_at: t },
  ]);
  const winner = ptsA === ptsB ? null : ptsA > ptsB ? match.teamAId : match.teamBId;
  await k('matches').where({ id: match.id }).update({ status: 'finished', winner_team_id: winner, win_method: winner ? 'points' : null, finished_at: t, updated_at: t });
}
const board = async (s, q = '') => (await request(srv.app).get(`/api/leaderboard/${s.ev.slug}${q}`).expect(200)).body;
const pts = (b) => Object.fromEntries(b.rows.map((r) => [r.teamId, [r.points, r.manual, r.rank]]));

describe('manual leaderboard points', () => {
  it('add to fight points, can set a total, can be undone, and stay with their day', async () => {
    const s = await seedEvent(agent, { referees: 1 });
    await finish(s, s.match, 10, 4); // A 10, B 4
    const url = `/api/events/${s.ev.id}/leaderboard/adjustments`;

    // B gets 9 points without a fight: B 13 overtakes A 10.
    const r = await agent.post(url).send({ teamId: s.b.id, points: 9, note: 'bonus' }).expect(201);
    expect(r.body.adjustment).toMatchObject({ teamId: s.b.id, points: 9, note: 'bonus' });
    expect(pts(await board(s))).toEqual({ [s.b.id]: [13, 9, 1], [s.a.id]: [10, 0, 2] });

    // Set A's total to 20: stored as +10 on top of the 10 fight points.
    const set = await agent.post(url).send({ teamId: s.a.id, setTotal: 20 }).expect(201);
    expect(set.body.adjustment.points).toBe(10);
    expect(pts(await board(s))[s.a.id]).toEqual([20, 10, 1]);
    // Setting the same total again changes nothing.
    expect((await agent.post(url).send({ teamId: s.a.id, setTotal: 20 }).expect(200)).body.adjustment).toBeNull();

    // Negative points take away; the played/won counts are untouched.
    await agent.post(url).send({ teamId: s.a.id, points: -2.5 }).expect(201);
    const b1 = await board(s);
    expect(b1.rows.find((x) => x.teamId === s.a.id)).toMatchObject({ points: 17.5, manual: 7.5, played: 1, wins: 1 });

    const list = (await agent.get(url).expect(200)).body;
    expect(list.map((a) => a.points)).toEqual([-2.5, 10, 9]);
    await agent.delete(`${url}/${list[0].id}`).expect(204);
    expect(pts(await board(s))[s.a.id]).toEqual([20, 10, 1]);

    // Reset: the saved day keeps the manual points, the new day starts from zero.
    const day1 = b1.day.id;
    await agent.post(`/api/events/${s.ev.id}/leaderboard/reset`).send({ dayId: day1 }).expect(200);
    expect((await board(s)).rows.every((x) => x.points === 0 && x.manual === 0)).toBe(true);
    expect(pts(await board(s, `?day=${day1}`))).toEqual({ [s.a.id]: [20, 10, 1], [s.b.id]: [13, 9, 2] });
    // Entries of a saved day can no longer be undone.
    const old = (await agent.get(`${url}?day=${day1}`).expect(200)).body;
    expect((await agent.delete(`${url}/${old[0].id}`).expect(409)).body.error.code).toBe('DAY_CLOSED');
  });

  it('refuses bad input, other events\' teams, and anonymous callers; tells screens', async () => {
    const s = await seedEvent(agent, { referees: 1 });
    const other = await seedEvent(agent, { referees: 1 });
    const url = `/api/events/${s.ev.id}/leaderboard/adjustments`;
    await agent.post(url).send({ teamId: s.a.id }).expect(400);
    await agent.post(url).send({ teamId: s.a.id, points: 1, setTotal: 3 }).expect(400);
    await agent.post(url).send({ teamId: other.a.id, points: 1 }).expect(404);
    await request(srv.app).post(url).send({ teamId: s.a.id, points: 1 }).expect(401);

    const viewer = await connect(srv.url);
    expect((await callRaw(viewer, 'join', { room: `event:${s.ev.id}:public`, client: 'overlay' })).ok).toBe(true);
    const got = new Promise((resolve) => viewer.on('leaderboard:changed', resolve));
    await agent.post(url).send({ teamId: s.a.id, points: 3 }).expect(201);
    expect((await got).eventId).toBe(s.ev.id);
    viewer.close();
  });

  it('the operator of the event can add points; a referee cannot', async () => {
    const s = await seedEvent(agent, { referees: 1 });
    const url = `/api/events/${s.ev.id}/leaderboard/adjustments`;
    const op = await staffLogin(srv.url, s.op.link);
    await request(srv.app).post(url).set('cookie', op.cookie).set('x-staff-id', String(op.staff.id)).send({ teamId: s.a.id, points: 4 }).expect(201);
    const ref = await staffLogin(srv.url, s.refs[0].link);
    await request(srv.app).post(url).set('cookie', ref.cookie).set('x-staff-id', String(ref.staff.id)).send({ teamId: s.a.id, points: 4 }).expect(403);
    const list = (await agent.get(url).expect(200)).body;
    expect(list).toHaveLength(1);
    expect(list[0].createdBy).toBe('Operator');
  });
});
