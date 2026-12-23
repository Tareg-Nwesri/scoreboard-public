import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { startServer, adminAgent, seedEvent, staffLogin, connect, call } from '../helpers.js';

let srv, agent;
beforeAll(async () => {
  srv = await startServer();
  agent = await adminAgent(srv.app);
});
afterAll(() => srv.close());

describe('referee who runs fights (canRun)', () => {
  it('only with the permission: create a fight, show it, run the timer, score, finish', async () => {
    const s = await seedEvent(agent, { scorerMode: 'shared', referees: 2 });
    const [runner, plain] = s.refs;
    await agent.put(`/api/events/${s.ev.id}/staff/${runner.id}`).send({ canRun: true }).expect(200);
    const staff = (await agent.get(`/api/events/${s.ev.id}`).expect(200)).body.staff;
    expect(staff.find((x) => x.id === runner.id).canRun).toBe(true);

    const rl = await staffLogin(srv.url, runner.link);
    const pl = await staffLogin(srv.url, plain.link);
    expect(rl.staff.canRun).toBe(true);
    expect(pl.staff.canRun).toBe(false);
    const hdr = (l) => ({ cookie: l.cookie, 'x-staff-id': String(l.staff.id) });

    // REST: a plain referee may not create fights; the runner may.
    await request(srv.app).post(`/api/events/${s.ev.id}/matches`).set(hdr(pl)).send({ teamAId: s.a.id, teamBId: s.b.id }).expect(403);
    const m = (await request(srv.app).post(`/api/events/${s.ev.id}/matches`).set(hdr(rl)).send({ teamAId: s.b.id, teamBId: s.a.id }).expect(201)).body;
    await request(srv.app).get(`/api/events/${s.ev.id}`).set(hdr(rl)).expect(200);

    const r = await connect(srv.url, { cookie: rl.cookie, auth: { staffId: rl.staff.id } });
    const p = await connect(srv.url, { cookie: pl.cookie, auth: { staffId: pl.staff.id } });
    let x = await call(p, 'match:show', { matchId: m.id });
    expect(x.error.code).toBe('FORBIDDEN');
    x = await call(r, 'match:show', { matchId: m.id });
    expect(x.match.status).toBe('on_screen');
    x = await call(r, 'timer:start', { matchId: m.id });
    expect(x.match.status).toBe('running');
    x = await call(p, 'timer:pause', { matchId: m.id });
    expect(x.error.code).toBe('FORBIDDEN');
    x = await call(r, 'score:add', { matchId: m.id, teamId: s.b.id, criterionId: s.criteria[0].id, delta: 3 });
    expect(x.ok).toBe(true);
    x = await call(r, 'match:end', { matchId: m.id });
    expect(x.match.status).toBe('judging');
    // Corrections: the runner may, a plain referee may not.
    const fix = { matchId: m.id, teamId: s.a.id, criterionId: s.criteria[0].id, card: 'shared', points: 1, reason: 'missed hit' };
    x = await call(p, 'score:correct', fix);
    expect(x.error.code).toBe('FORBIDDEN');
    x = await call(r, 'score:correct', fix);
    expect(x.ok).toBe(true);
    x = await call(r, 'match:finish', { matchId: m.id });
    expect(x.match.status).toBe('finished');
    expect(x.match.winnerTeamId).toBe(s.b.id);

    // Taking the permission away takes effect on the next action.
    await agent.put(`/api/events/${s.ev.id}/staff/${runner.id}`).send({ canRun: false }).expect(200);
    x = await call(r, 'match:clear', { matchId: m.id });
    expect(x.error.code).toBe('FORBIDDEN');
    await request(srv.app).post(`/api/events/${s.ev.id}/matches`).set(hdr(rl)).send({ teamAId: s.b.id, teamBId: s.a.id }).expect(403);
    r.close();
    p.close();
  });

  it('chooses what the overlay shows, like the admin; a plain referee cannot', async () => {
    const s = await seedEvent(agent, { referees: 2 });
    const [runner, plain] = s.refs;
    await agent.put(`/api/events/${s.ev.id}/staff/${runner.id}`).send({ canRun: true }).expect(200);
    const rl = await staffLogin(srv.url, runner.link);
    const pl = await staffLogin(srv.url, plain.link);
    const hdr = (l) => ({ cookie: l.cookie, 'x-staff-id': String(l.staff.id) });
    await request(srv.app).put(`/api/events/${s.ev.id}/full-view`).set(hdr(rl)).send({ fullView: 'leaderboard' }).expect(204);
    await request(srv.app).put(`/api/events/${s.ev.id}/overlay`).set(hdr(rl)).send({ overlayLayout: 'bar' }).expect(204);
    const live = (await request(srv.app).get(`/api/live/${s.ev.slug}`).expect(200)).body.event;
    expect([live.fullView, live.overlayLayout]).toEqual(['leaderboard', 'bar']);
    await request(srv.app).put(`/api/events/${s.ev.id}/full-view`).set(hdr(pl)).send({ fullView: 'off' }).expect(403);
    await request(srv.app).put(`/api/events/${s.ev.id}/overlay`).set(hdr(pl)).send({ overlayLayout: 'full' }).expect(403);
  });
});
