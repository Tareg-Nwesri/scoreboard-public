import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { startServer, adminAgent, seedEvent } from '../helpers.js';

let srv, agent;
beforeAll(async () => {
  srv = await startServer();
  agent = await adminAgent(srv.app);
});
afterAll(() => srv.close());

// Finish a match straight in the database with the given shared-counter totals.
async function finish(s, match, ptsA, ptsB, { ko = false } = {}) {
  const k = srv.knex;
  const t = Date.now();
  const [c] = s.criteria;
  await k('score_cells').insert([
    { match_id: match.id, team_id: match.teamAId, criterion_id: c.id, card: 'shared', points: ptsA, touched: true, created_at: t, updated_at: t },
    { match_id: match.id, team_id: match.teamBId, criterion_id: c.id, card: 'shared', points: ptsB, touched: true, created_at: t, updated_at: t },
  ]);
  const winner = ptsA === ptsB ? null : ko ? match.teamBId : ptsA > ptsB ? match.teamAId : match.teamBId;
  await k('matches').where({ id: match.id }).update({ status: 'finished', winner_team_id: winner, win_method: winner ? (ko ? 'ko' : 'points') : null, finished_at: t, updated_at: t });
}
const newMatch = async (s, a, b) => (await agent.post(`/api/events/${s.ev.id}/matches`).send({ teamAId: a.id, teamBId: b.id }).expect(201)).body;

describe('daily leaderboard', () => {
  it('ranks by points, saves the day on reset, starts the next day from zero', async () => {
    const s = await seedEvent(agent, { referees: 1 });
    const c = (await agent.post(`/api/events/${s.ev.id}/teams`).send({ name: 'صندوق النار', shortName: 'FB', color: '#dd6b10' }).expect(201)).body;
    await finish(s, s.match, 12, 7); // A beats B
    await finish(s, await newMatch(s, c, s.b), 4, 9, { ko: true }); // B beats C by KO

    const pub = await request(srv.app).get(`/api/leaderboard/${s.ev.slug}`).expect(200);
    expect(pub.body.rows.map((r) => [r.name, r.points, r.rank])).toEqual([
      ['مطرقة الفولت', 16, 1], ['الفك الحديدي', 12, 2], ['صندوق النار', 4, 3],
    ]);
    const vh = pub.body.rows[0];
    expect([vh.played, vh.wins, vh.losses, vh.koWins]).toEqual([2, 1, 1, 1]);
    const day1 = pub.body.day.id;
    expect(pub.body.day.closedAt).toBeNull();

    // Reset closes day 1 and opens day 2.
    const r = await agent.post(`/api/events/${s.ev.id}/leaderboard/reset`).send({ dayId: day1, label: 'اليوم الأول' }).expect(200);
    expect(r.body.closedDayId).toBe(day1);
    expect(r.body.day.id).not.toBe(day1);
    expect(r.body.rows.every((x) => x.points === 0 && x.played === 0)).toBe(true);
    expect(r.body.days).toHaveLength(2);

    // Pressing reset again with the old day id does nothing.
    const again = await agent.post(`/api/events/${s.ev.id}/leaderboard/reset`).send({ dayId: day1 }).expect(409);
    expect(again.body.error.code).toBe('DAY_ALREADY_RESET');

    // A match on day 2 counts only on day 2; day 1 stays as saved.
    await new Promise((res) => setTimeout(res, 5));
    await finish(s, await newMatch(s, c, s.a), 20, 1);
    const today = await request(srv.app).get(`/api/leaderboard/${s.ev.slug}`).expect(200);
    expect(today.body.rows[0]).toMatchObject({ name: 'صندوق النار', points: 20, wins: 1 });
    const saved = await request(srv.app).get(`/api/leaderboard/${s.ev.slug}?day=${day1}`).expect(200);
    expect(saved.body.day.label).toBe('اليوم الأول');
    expect(saved.body.rows.map((x) => x.points)).toEqual([16, 12, 4]);

    // Only the admin may reset.
    await request(srv.app).post(`/api/events/${s.ev.id}/leaderboard/reset`).send({}).expect(401);
  });

  it('two resets at the same moment close the day only once', async () => {
    const s = await seedEvent(agent, { referees: 1 });
    const { day } = (await request(srv.app).get(`/api/leaderboard/${s.ev.slug}`).expect(200)).body;
    const results = await Promise.all([1, 2, 3].map(() => agent.post(`/api/events/${s.ev.id}/leaderboard/reset`).send({ dayId: day.id })));
    expect(results.map((x) => x.status).sort()).toEqual([200, 409, 409]);
    const after = (await request(srv.app).get(`/api/leaderboard/${s.ev.slug}`).expect(200)).body;
    expect(after.days).toHaveLength(2);
  });
});
