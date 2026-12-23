import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { startServer, adminAgent, seedEvent } from '../helpers.js';

let srv, agent;
beforeAll(async () => {
  srv = await startServer();
  agent = await adminAgent(srv.app);
});
afterAll(() => srv.close());

describe('spin-wheel draw', () => {
  it('draws every team once, pairs them in order, saves the pairs as fights', async () => {
    const s = await seedEvent(agent, { referees: 1 });
    const ids = [s.a.id, s.b.id];
    for (const n of ['ج', 'د', 'هـ']) ids.push((await agent.post(`/api/events/${s.ev.id}/teams`).send({ name: n, shortName: n, color: '#333333' }).expect(201)).body.id);
    let v = (await agent.put(`/api/events/${s.ev.id}/draw`).send({ teamIds: ids }).expect(200)).body;
    expect(v.pool).toHaveLength(5);
    const seen = [];
    for (let i = 0; i < 5; i++) {
      v = (await agent.post(`/api/events/${s.ev.id}/draw/spin`).expect(200)).body;
      expect(v.spin.poolBefore).toContain(v.spin.teamId);
      expect(v.pool).not.toContain(v.spin.teamId);
      seen.push(v.spin.teamId);
    }
    expect(new Set(seen).size).toBe(5);
    expect(v.pairs).toEqual([[seen[0], seen[1]], [seen[2], seen[3]], [seen[4], null]]);
    await agent.post(`/api/events/${s.ev.id}/draw/spin`).expect(409); // wheel empty
    // undo puts the last one back
    v = (await agent.post(`/api/events/${s.ev.id}/draw/undo`).expect(200)).body;
    expect(v.pool).toEqual([seen[4]]);
    // public read works without login
    const pub = (await request(srv.app).get(`/api/live/${s.ev.slug}/draw`).expect(200)).body;
    expect(pub.draw.drawn).toEqual(seen.slice(0, 4));
    // save: two fights, red = first drawn
    const before = (await agent.get(`/api/events/${s.ev.id}/matches`)).body.length;
    const r = (await agent.post(`/api/events/${s.ev.id}/draw/matches`).send({ roundLabel: 'الدور الأول' }).expect(201)).body;
    expect(r.created).toBe(2);
    const ms = (await agent.get(`/api/events/${s.ev.id}/matches`)).body;
    expect(ms).toHaveLength(before + 2);
    const last2 = ms.slice(-2);
    expect([last2[0].teamAId, last2[0].teamBId, last2[1].teamAId, last2[1].teamBId]).toEqual(seen.slice(0, 4));
    expect(r.draw.drawn).toEqual([]);
    expect(r.draw.pool).toEqual([seen[4]]);
  });

  it('a plain referee cannot spin', async () => {
    const s = await seedEvent(agent, { referees: 1 });
    await agent.put(`/api/events/${s.ev.id}/draw`).send({ teamIds: [s.a.id, s.b.id] }).expect(200);
    await request(srv.app).post(`/api/events/${s.ev.id}/draw/spin`).expect(401);
  });
});
