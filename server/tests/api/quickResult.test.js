import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startServer, adminAgent, adminCookie, seedEvent, connect, call } from '../helpers.js';

let srv, agent;
beforeAll(async () => {
  srv = await startServer();
  agent = await adminAgent(srv.app);
});
afterAll(() => srv.close());

describe('finals: result typed in directly', () => {
  it('saves points + winner, moves the winner on, and can be corrected', async () => {
    const s = await seedEvent(agent, { scorerMode: 'separate', referees: 2 });
    const more = [];
    for (const n of ['C', 'D']) more.push((await agent.post(`/api/events/${s.ev.id}/teams`).send({ name: 'Team ' + n, shortName: n, color: '#22aa55' }).expect(201)).body);
    const ids = [s.a.id, s.b.id, ...more.map((t) => t.id)];
    const sock = await connect(srv.url, { cookie: await adminCookie(srv.url), auth: { as: 'admin' } });
    const view = async () => (await agent.get(`/api/events/${s.ev.id}/brackets/latest`).expect(200)).body.bracket;
    let b = (await agent.post(`/api/events/${s.ev.id}/brackets`).send({ teamIds: ids }).expect(201)).body.bracket;
    const semi1 = b.rounds[0].slots[0];
    // seeds 1 v 4: type 12-15, team 4 wins on points
    let r = await call(sock, 'match:quickResult', { matchId: semi1.match.id, pointsA: 12, pointsB: 15, winnerTeamId: semi1.teamB.id });
    expect(r.ok, JSON.stringify(r.error)).toBe(true);
    expect(r.match.status).toBe('finished');
    expect(r.match.totals.map((x) => x.total)).toEqual([12, 15]);
    // a draw is refused in the finals
    r = await call(sock, 'match:quickResult', { matchId: b.rounds[0].slots[1].match.id, pointsA: 5, pointsB: 5, winnerTeamId: null });
    expect(r.ok).toBe(false);
    r = await call(sock, 'match:quickResult', { matchId: b.rounds[0].slots[1].match.id, pointsA: 5, pointsB: 5, winnerTeamId: b.rounds[0].slots[1].teamA.id });
    expect(r.ok).toBe(true);
    b = await view();
    expect(b.rounds[1].slots[0].teamA.id).toBe(semi1.teamB.id);
    expect(b.rounds[1].slots[0].match.status).toBe('scheduled');
    // correct the first semi: now seed 1 wins; the final's pairing follows
    r = await call(sock, 'match:quickResult', { matchId: semi1.match.id, pointsA: 20, pointsB: 15, winnerTeamId: semi1.teamA.id });
    expect(r.ok).toBe(true);
    b = await view();
    expect(b.rounds[1].slots[0].teamA.id).toBe(semi1.teamA.id);
    expect(b.rounds[0].slots[0].match.totals).toEqual([20, 15]);
    // type the final; champion set
    const fin = b.rounds[1].slots[0];
    r = await call(sock, 'match:quickResult', { matchId: fin.match.id, pointsA: 3, pointsB: 9, winnerTeamId: fin.teamB.id });
    expect(r.ok).toBe(true);
    expect((await view()).champion.id).toBe(fin.teamB.id);
    // a semi can't change any more once the final is decided? (final finished, not started: allowed only via reopen of the final first)
    sock.close();
  });
});
