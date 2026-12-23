import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startServer, adminAgent, adminCookie, seedEvent, connect, call } from '../helpers.js';

let srv, agent;
beforeAll(async () => {
  srv = await startServer();
  agent = await adminAgent(srv.app);
});
afterAll(() => srv.close());

describe('reopen a finished fight', () => {
  it('undoes the result, keeps scores, puts it back on screen, can be decided again', async () => {
    const s = await seedEvent(agent, { scorerMode: 'shared', referees: 1 });
    const a = await connect(srv.url, { cookie: await adminCookie(srv.url), auth: { as: 'admin' } });
    const m = s.match.id;
    let x = await call(a, 'match:show', { matchId: m });
    x = await call(a, 'timer:start', { matchId: m });
    x = await call(a, 'score:add', { matchId: m, teamId: s.a.id, criterionId: s.criteria[0].id, delta: 4 });
    x = await call(a, 'match:end', { matchId: m });
    x = await call(a, 'match:finish', { matchId: m });
    expect(x.match.winnerTeamId).toBe(s.a.id);
    let board = (await agent.get(`/api/events/${s.ev.id}/leaderboard`)).body;
    expect(board.rows.find((r) => r.teamId === s.a.id).wins).toBe(1);

    x = await call(a, 'match:reopen', { matchId: m });
    expect(x.ok).toBe(true);
    expect(x.match.status).toBe('judging');
    expect(x.match.winnerTeamId).toBeNull();
    expect(x.match.totals[0].total).toBe(4);
    board = (await agent.get(`/api/events/${s.ev.id}/leaderboard`)).body;
    expect(board.rows.find((r) => r.teamId === s.a.id).wins).toBe(0);

    // decide again: give B more points, finish -> B wins
    x = await call(a, 'score:correct', { matchId: m, teamId: s.b.id, criterionId: s.criteria[0].id, card: 'shared', points: 9, reason: 'review' });
    expect(x.ok).toBe(true);
    x = await call(a, 'match:finish', { matchId: m });
    expect(x.match.winnerTeamId).toBe(s.b.id);
    a.close();
  });
});
