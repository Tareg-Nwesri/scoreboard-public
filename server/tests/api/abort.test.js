import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startServer, adminAgent, adminCookie, seedEvent, connect, call } from '../helpers.js';

let srv, agent;
beforeAll(async () => {
  srv = await startServer();
  agent = await adminAgent(srv.app);
});
afterAll(() => srv.close());

describe('abort a fight', () => {
  it("clears scores and clock, takes it off screen, back in the queue, doesn't count", async () => {
    const s = await seedEvent(agent, { scorerMode: 'shared', referees: 0 });
    const a = await connect(srv.url, { cookie: await adminCookie(srv.url), auth: { as: 'admin' } });
    const m = s.match.id;
    const step = async (n, x = {}) => {
      await new Promise((r) => setTimeout(r, 80));
      const r = await call(a, n, { matchId: m, ...x });
      expect(r.ok, `${n} ${JSON.stringify(r.error)}`).toBe(true);
      return r;
    };
    await step('match:show');
    await step('timer:start');
    await step('score:add', { teamId: s.a.id, criterionId: s.criteria[0].id, delta: 5 });
    await step('match:end');
    const x = await step('match:abort');
    expect(x.match.status).toBe('scheduled');
    expect(x.match.totals[0].total).toBe(0);
    expect(x.match.timer.remainingMs).toBe(x.match.timer.lengthMs ?? 180000);
    const ev = (await agent.get(`/api/events/${s.ev.id}`)).body;
    expect(ev.onScreenMatchId ?? null).toBeNull();
    const board = (await agent.get(`/api/events/${s.ev.id}/leaderboard`)).body;
    expect(board.rows.every((r) => r.played === 0 && r.points === 0)).toBe(true);
    // Fought again from the start; undo can't bring back the aborted run's points.
    await step('match:show');
    await step('timer:start');
    const u = await call(a, 'score:undo', { matchId: m });
    expect(u.ok).toBe(false);
    a.close();
  });
});
