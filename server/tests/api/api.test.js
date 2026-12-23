import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { startServer, adminAgent, seedEvent } from '../helpers.js';

let srv, agent;
beforeAll(async () => {
  srv = await startServer();
  agent = await adminAgent(srv.app);
});
afterAll(() => srv.close());

describe('REST', () => {
  it('health', async () => {
    const r = await request(srv.app).get('/api/health').expect(200);
    expect(r.body.ok).toBe(true);
  });

  it('login fails with the same error for wrong name and wrong password', async () => {
    const a = await request(srv.app).post('/api/auth/login').send({ username: 'nobody', password: 'x' }).expect(401);
    const b = await request(srv.app).post('/api/auth/login').send({ username: 'admin', password: 'wrong' }).expect(401);
    expect(a.body.error.code).toBe('LOGIN_FAILED');
    expect(b.body.error.code).toBe('LOGIN_FAILED');
  });

  it('setup routes need the admin', async () => {
    const r = await request(srv.app).get('/api/events').expect(401);
    expect(r.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('validation errors list fields', async () => {
    const r = await agent.post('/api/events').send({ name: '', slug: 'BAD SLUG' }).expect(400);
    expect(r.body.error.code).toBe('VALIDATION');
    expect(r.body.error.details.fields).toContain('slug');
  });

  it('creates an event with teams, criteria, staff and a match; slug is unique', async () => {
    const s = await seedEvent(agent);
    expect(s.refs[0].link).toMatch(/\/r\/[A-Za-z0-9_-]{43}$/);
    expect(s.op.link).toMatch(/\/op\//);
    const dup = await agent.post('/api/events').send({ name: 'x', slug: s.ev.slug }).expect(409);
    expect(dup.body.error.code).toBe('SLUG_TAKEN');
    const full = await agent.get(`/api/events/${s.ev.id}`).expect(200);
    expect(full.body.teams).toHaveLength(2);
    expect(JSON.stringify(full.body)).not.toContain('token');
    // A team in a match cannot be deleted.
    const del = await agent.delete(`/api/events/${s.ev.id}/teams/${s.a.id}`).expect(409);
    expect(del.body.error.code).toBe('IN_USE');
    // Same team twice is refused.
    await agent.post(`/api/events/${s.ev.id}/matches`).send({ teamAId: s.a.id, teamBId: s.a.id }).expect(400);
  });

  it('referee link logs in, wrong link is refused, new link stops the old one', async () => {
    const s = await seedEvent(agent, { referees: 1 });
    const secret = s.refs[0].link.split('/').pop();
    const ok = await request(srv.app).post('/api/auth/link').send({ secret }).expect(200);
    expect(ok.body.staff.name).toBe('Ref 1');
    expect(ok.body.event.slug).toBe(s.ev.slug);
    await request(srv.app).post('/api/auth/link').send({ secret: 'x'.repeat(43) }).expect(401);
    await agent.post(`/api/events/${s.ev.id}/staff/${s.refs[0].id}/new-link`).expect(200);
    const old = await request(srv.app).post('/api/auth/link').send({ secret }).expect(401);
    expect(old.body.error.code).toBe('LINK_INACTIVE');
  });

  it('public live state', async () => {
    const s = await seedEvent(agent);
    const r = await request(srv.app).get(`/api/live/${s.ev.slug}`).expect(200);
    expect(r.body.event.name).toBe('بطولة');
    expect(r.body.onScreen).toBeNull();
    expect(r.body.upcoming).toHaveLength(1);
    await request(srv.app).get('/api/live/nope').expect(404);
  });

  it('logo upload re-encodes to PNG and refuses non-images', async () => {
    const png = await sharp({ create: { width: 400, height: 300, channels: 3, background: '#ff0000' } }).jpeg().toBuffer();
    const r = await agent.post('/api/uploads/logo').attach('file', png, 'x.jpg').expect(201);
    expect(r.body.path).toMatch(/^[0-9a-f]{24}\.png$/);
    const img = await request(srv.app).get(r.body.url).expect(200);
    expect(img.headers['content-type']).toContain('image/png');
    const bad = await agent.post('/api/uploads/logo').attach('file', Buffer.from('<svg></svg>'), 'x.png').expect(422);
    expect(bad.body.error.code).toBe('UPLOAD_INVALID');
  });

  it('CSV export starts with a BOM', async () => {
    const s = await seedEvent(agent);
    const r = await agent.get(`/api/events/${s.ev.id}/results.csv`).buffer(true).parse((res, cb) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect([...r.body.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  });
});
