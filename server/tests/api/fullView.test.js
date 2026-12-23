import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { startServer, adminAgent, seedEvent, connect, callRaw } from '../helpers.js';

let srv, agent;
beforeAll(async () => {
  srv = await startServer();
  agent = await adminAgent(srv.app);
});
afterAll(() => srv.close());

describe('full-screen view switch (auto / match / leaderboard)', () => {
  it('defaults to auto and is in the public live payload', async () => {
    const s = await seedEvent(agent);
    const live = await request(srv.app).get(`/api/live/${s.ev.slug}`).expect(200);
    expect(live.body.event.fullView).toBe('auto');
  });

  it('operator/admin can switch it; bad values are refused; screens are told', async () => {
    const s = await seedEvent(agent);
    const viewer = await connect(srv.url);
    expect((await callRaw(viewer, 'join', { room: `event:${s.ev.id}:public`, client: 'overlay' })).ok).toBe(true);
    const got = new Promise((resolve) => viewer.on('event:state', (p) => resolve(p)));
    await agent.put(`/api/events/${s.ev.id}/full-view`).send({ fullView: 'leaderboard' }).expect(204);
    expect((await got).event.fullView).toBe('leaderboard');
    const live = await request(srv.app).get(`/api/live/${s.ev.slug}`).expect(200);
    expect(live.body.event.fullView).toBe('leaderboard');
    await agent.put(`/api/events/${s.ev.id}/full-view`).send({ fullView: 'off' }).expect(204);
    await agent.put(`/api/events/${s.ev.id}/full-view`).send({ fullView: 'sideways' }).expect(400);
    await agent.put(`/api/events/${s.ev.id}/full-view`).send({}).expect(400);
    viewer.close();
  });

  it('needs a staff or admin login', async () => {
    const s = await seedEvent(agent);
    await request(srv.app).put(`/api/events/${s.ev.id}/full-view`).send({ fullView: 'match' }).expect(401);
  });
});
