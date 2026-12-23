import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { startServer, adminAgent, adminCookie, seedEvent, connect, call } from '../helpers.js';
import { seatOrder, seats, roundLabel } from '../../src/services/bracket.js';

let srv, agent;
beforeAll(async () => {
  srv = await startServer();
  agent = await adminAgent(srv.app);
});
afterAll(() => srv.close());

describe('bracket maths', () => {
  it('keeps the top seeds apart and gives byes to them', () => {
    expect(seatOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
    expect(seats(8, [11, 12, 13, 14, 15])).toEqual([11, null, 14, 15, 12, null, 13, null]);
    expect(roundLabel(8, 3)).toBe('النهائي');
    expect(roundLabel(8, 3, 1)).toBe('المركز الثالث');
    expect(roundLabel(16, 1, 0, 'en')).toBe('Round of 16');
  });
});

describe('finals bracket', () => {
  it('advances winners, handles byes and the 3rd-place fight, stays off the daily leaderboard', async () => {
    const s = await seedEvent(agent, { scorerMode: 'shared', referees: 0 });
    const more = [];
    for (const n of ['C', 'D', 'E']) more.push((await agent.post(`/api/events/${s.ev.id}/teams`).send({ name: 'Team ' + n, shortName: n, color: '#22aa55' }).expect(201)).body);
    const ids = [s.a.id, s.b.id, ...more.map((t) => t.id)]; // seeds 1..5
    const sock = await connect(srv.url, { cookie: await adminCookie(srv.url), auth: { as: 'admin' } });
    const crit = s.criteria[0].id;
    const pause = () => new Promise((r) => setTimeout(r, 120)); // stay under the 20 actions/s limit
    const fight = async (matchId, winnerId) => {
      for (const [a, x] of [['match:show', {}], ['timer:start', {}], ['score:add', { teamId: winnerId, criterionId: crit, delta: 3 }], ['match:end', {}], ['match:finish', {}]]) {
        await pause();
        const r = await call(sock, a, { matchId, ...x });
        expect(r.ok, `${a}: ${JSON.stringify(r.error)}`).toBe(true);
      }
    };
    const view = async () => (await agent.get(`/api/events/${s.ev.id}/brackets/latest`).expect(200)).body.bracket;
    const slot = (b, r, i) => b.rounds[r - 1].slots[i];

    let b = (await agent.post(`/api/events/${s.ev.id}/brackets`).send({ teamIds: ids, thirdPlace: true }).expect(201)).body.bracket;
    expect(b.size).toBe(8);
    expect(b.rounds.map((r) => r.label)).toEqual(['ربع النهائي', 'نصف النهائي', 'النهائي']);
    // Seed 4 vs 5 is the only first-round fight; seeds 2 and 3 meet in a semi straight away.
    expect(slot(b, 1, 1).match).toBeTruthy();
    expect(slot(b, 1, 0).bye).toBe(true);
    expect(slot(b, 2, 1).match).toBeTruthy();
    expect([slot(b, 2, 1).teamA.id, slot(b, 2, 1).teamB.id]).toEqual([ids[1], ids[2]]);
    expect(slot(b, 2, 0).match).toBeNull();

    // Seeding can still change before any fight starts.
    await agent.put(`/api/events/${s.ev.id}/brackets/${b.id}`).send({ teamIds: ids, thirdPlace: true }).expect(200);

    await fight(slot(b, 1, 1).match.id, ids[4]); // seed 5 wins
    b = await view();
    expect(slot(b, 2, 0).teamB.id).toBe(ids[4]);
    await expect(agent.put(`/api/events/${s.ev.id}/brackets/${b.id}`).send({ teamIds: ids }).expect(409));

    await fight(slot(b, 2, 0).match.id, ids[0]);
    await fight((await view()).rounds[1].slots[1].match.id, ids[2]);
    b = await view();
    expect([b.rounds[2].slots[0].teamA.id, b.rounds[2].slots[0].teamB.id]).toEqual([ids[0], ids[2]]);
    expect([b.third.teamA.id, b.third.teamB.id]).toEqual([ids[4], ids[1]]);

    // Reopening a semi withdraws the scheduled final; finishing it again brings it back.
    const semi = slot(b, 2, 1).match.id;
    expect((await call(sock, 'match:reopen', { matchId: semi })).ok).toBe(true);
    b = await view();
    expect(b.rounds[2].slots[0].match).toBeNull();
    expect((await call(sock, 'match:finish', { matchId: semi })).ok).toBe(true);
    b = await view();
    expect(b.rounds[2].slots[0].match.status).toBe('scheduled');

    // Once the final has started, the semi can't be reopened.
    const fin = b.rounds[2].slots[0].match.id;
    expect((await call(sock, 'match:show', { matchId: fin })).ok).toBe(true);
    const refused = await call(sock, 'match:reopen', { matchId: semi });
    expect(refused.ok).toBe(false);
    expect(refused.error.code).toBe('BRACKET_NEXT_STARTED');

    for (const [a, x] of [['timer:start', {}], ['score:add', { teamId: ids[2], criterionId: crit, delta: 3 }], ['match:end', {}], ['match:finish', {}]]) {
      { await pause(); const r = await call(sock, a, { matchId: fin, ...x }); expect(r.ok, a + JSON.stringify(r.error)).toBe(true); }
    }
    await fight(b.third.match.id, ids[1]);
    b = await view();
    expect(b.champion.id).toBe(ids[2]);
    expect(b.thirdWinner.id).toBe(ids[1]);

    const pub = (await request(srv.app).get(`/api/live/${s.ev.slug}/bracket`).expect(200)).body;
    expect(pub.bracket.champion.id).toBe(ids[2]);
    // Finals fights don't count toward the daily leaderboard.
    const board = (await agent.get(`/api/events/${s.ev.id}/leaderboard`)).body;
    expect(board.rows.every((r) => r.wins === 0)).toBe(true);
    sock.close();
  });
});
