import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { startServer, adminAgent, seedEvent } from '../helpers.js';

let srv, agent;
beforeAll(async () => {
  srv = await startServer();
  agent = await adminAgent(srv.app);
});
afterAll(() => srv.close());

describe('on-air event ("current" links and the OBS bridge)', () => {
  it('falls back to the newest event, then follows the chosen one', async () => {
    const first = await seedEvent(agent, { referees: 0 });
    const second = await seedEvent(agent, { referees: 0 });
    let cur = (await request(srv.app).get('/api/live-current').expect(200)).body;
    expect(cur).toMatchObject({ id: second.ev.id, slug: second.ev.slug, chosen: false });

    const put = (await agent.put('/api/settings/on-air').send({ eventId: first.ev.id }).expect(200)).body;
    expect(put).toMatchObject({ chosenId: first.ev.id, chosen: true, event: { slug: first.ev.slug } });
    cur = (await request(srv.app).get('/api/live-current').expect(200)).body;
    expect(cur).toMatchObject({ slug: first.ev.slug, chosen: true });

    const live = (await request(srv.app).get('/api/live/current').expect(200)).body;
    expect(live.event.slug).toBe(first.ev.slug);
    expect((await request(srv.app).get('/api/live/current/draw').expect(200)).body.event.id).toBe(first.ev.id);
    expect((await request(srv.app).get('/api/leaderboard/current').expect(200)).body.event.id).toBe(first.ev.id);

    // Clearing the choice goes back to the newest event.
    await agent.put('/api/settings/on-air').send({ eventId: null }).expect(200);
    cur = (await request(srv.app).get('/api/live-current').expect(200)).body;
    expect(cur.id).toBe(second.ev.id);
  });

  it('is admin only, and "current" cannot be used as an event link name', async () => {
    await request(srv.app).put('/api/settings/on-air').send({ eventId: 1 }).expect(401);
    await agent.put('/api/settings/on-air').send({ eventId: 999999 }).expect(404);
    await agent.post('/api/events').send({ name: 'x', slug: 'current' }).expect(400);
  });
});
