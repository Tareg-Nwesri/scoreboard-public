import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startServer, adminAgent, seedEvent } from '../helpers.js';
import { getKnex } from '../../src/db/knex.js';
import { loadMatchState } from '../../src/services/matchState.js';

let srv, agent;
beforeAll(async () => {
  srv = await startServer();
  agent = await adminAgent(srv.app);
});
afterAll(() => srv.close());

describe('criterion quick-add buttons', () => {
  it('saves, keeps on a plain update, shows in match state, rejects 0', async () => {
    const s = await seedEvent(agent, { scorerMode: 'shared', referees: 1 });
    const c = s.criteria[0];
    const base = { name: c.name, minPoints: c.minPoints ?? 0, maxPoints: c.maxPoints ?? 10, sortOrder: 0 };
    const q = [{ label: 'ضربة قوية', points: 5 }, { label: 'ضربة عادية', points: 3 }];
    let r = await agent.put(`/api/events/${s.ev.id}/criteria/${c.id}`).send({ ...base, quickAdds: q }).expect(200);
    expect(r.body.quickAdds).toEqual(q);
    r = await agent.put(`/api/events/${s.ev.id}/criteria/${c.id}`).send({ ...base, name: base.name + 'x' }).expect(200);
    expect(r.body.quickAdds).toEqual(q);
    await agent.put(`/api/events/${s.ev.id}/criteria/${c.id}`).send({ ...base, quickAdds: [{ label: 'x', points: 0 }] }).expect(400);
    const m = (await agent.post(`/api/events/${s.ev.id}/matches`).send({ teamAId: s.a.id, teamBId: s.b.id }).expect(201)).body;
    const st = await loadMatchState(getKnex(), m.id);
    expect(st.criteria.find((x) => x.id === c.id).quickAdds).toEqual(q);
  });
});
