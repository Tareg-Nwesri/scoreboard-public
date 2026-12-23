import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startServer, adminAgent } from '../helpers.js';
import { shortNameFor } from '../../src/services/teamImport.js';

let srv, agent, ev;
beforeAll(async () => {
  srv = await startServer();
  agent = await adminAgent(srv.app);
  ev = (await agent.post('/api/events').send({ name: 'Import', slug: 'imp-test' }).expect(201)).body;
});
afterAll(() => srv.close());

// Same rows as the sample export (name, slug, status, ...).
const rows = [
  { line: 2, name: 'Desert Bots', slug: 'desert-bots', status: 'active', tier: 'المنافسات' },
  { line: 3, name: 'f', slug: 'f', status: 'active' },
  { line: 4, name: 'Falcons Robotics', slug: 'falcons', status: 'active' },
  { line: 5, name: 'ثعالب الصحراء', slug: 'thaaalb-alshraaa', status: 'active' },
  { line: 6, name: 'Old Team', slug: 'old', status: 'inactive' },
  { line: 7, name: '', slug: 'empty', status: 'active' },
];
const url = () => `/api/events/${ev.id}/teams/import`;

describe('team CSV import', () => {
  it('short names', () => {
    expect(shortNameFor('Desert Bots', 'desert-bots')).toBe('DB');
    expect(shortNameFor('Falcons Robotics', 'falcons')).toBe('FAL');
    expect(shortNameFor('ثعالب الصحراء', null)).toBe('ثا');
  });

  it('previews without writing, then imports, then a second import changes nothing', async () => {
    const pre = (await agent.post(url()).send({ rows, dryRun: true }).expect(200)).body;
    expect(pre.summary).toEqual({ add: 4, update: 0, same: 0, skip: 1, error: 1 });
    expect(pre.rows.find((r) => r.line === 7)).toMatchObject({ action: 'error', reason: 'NAME_MISSING' });
    expect((await agent.get(`/api/events/${ev.id}/teams`).expect(200)).body).toHaveLength(0);

    const done = (await agent.post(url()).send({ rows, dryRun: false }).expect(200)).body;
    expect(done.summary.add).toBe(4);
    const teams = (await agent.get(`/api/events/${ev.id}/teams`).expect(200)).body;
    expect(teams.map((t) => [t.name, t.shortName])).toEqual([['Desert Bots', 'DB'], ['f', 'F'], ['Falcons Robotics', 'FAL'], ['ثعالب الصحراء', 'TA']]);
    expect(new Set(teams.map((t) => t.color)).size).toBe(4);

    const again = (await agent.post(url()).send({ rows, dryRun: false }).expect(200)).body;
    expect(again.summary).toMatchObject({ add: 0, update: 0, same: 4 });
    expect((await agent.get(`/api/events/${ev.id}/teams`).expect(200)).body).toHaveLength(4);
  });

  it('a renamed team (same slug) is updated, keeping its colour and short name', async () => {
    const before = (await agent.get(`/api/events/${ev.id}/teams`)).body.find((t) => t.name === 'Falcons Robotics');
    const r = (await agent.post(url()).send({ rows: [{ name: 'صقور طرابلس', slug: 'falcons', status: 'active' }], dryRun: false }).expect(200)).body;
    expect(r.rows[0]).toMatchObject({ action: 'update', oldName: 'Falcons Robotics' });
    const after = (await agent.get(`/api/events/${ev.id}/teams`)).body.find((t) => t.id === before.id);
    expect(after).toMatchObject({ name: 'صقور طرابلس', color: before.color, shortName: before.shortName });
  });

  it('flags duplicates in the file and names used by another team; inactive rows can be included', async () => {
    const r = (await agent.post(url()).send({ dryRun: true, includeInactive: true, rows: [
      { name: 'New A', slug: 'dup' }, { name: 'New B', slug: 'dup' }, { name: 'Desert Bots', slug: 'other-slug' }, { name: 'Old Team', slug: 'old', status: 'inactive' },
    ] }).expect(200)).body;
    expect(r.rows.map((x) => x.action)).toEqual(['add', 'error', 'error', 'add']);
    expect(r.rows[1].reason).toBe('DUPLICATE_IN_FILE');
    expect(r.rows[2].reason).toBe('NAME_TAKEN');
  });

  it('entries-list format: no slug column, Arabic status, matches teams from the other export by name', async () => {
    const rows = [
      { line: 2, name: 'كاتانا روبوتكس', slug: 'كاتانا-روبوتكس', status: 'مقبول', keyFromName: true },
      { line: 3, name: 'IST', slug: 'ist', status: 'مقبول', keyFromName: true },
      { line: 4, name: 'Desert Bots', slug: 'desert-bots', status: 'مقبول', keyFromName: true }, // imported before with slug desert-bots
      { line: 5, name: 'صقور طرابلس', slug: 'صقور-طرابلس', status: 'مقبول', keyFromName: true }, // came from slug "falcons"
      { line: 6, name: 'فريق الانتظار', slug: 'فريق-الانتظار', status: 'قائمة الانتظار', keyFromName: true },
    ];
    const r = (await agent.post(url()).send({ rows, dryRun: false }).expect(200)).body;
    expect(r.rows.map((x) => x.action)).toEqual(['add', 'add', 'same', 'same', 'skip']);
    const teams = (await agent.get(`/api/events/${ev.id}/teams`)).body;
    expect(teams.find((t) => t.name === 'IST').shortName).toBe('IST');
    expect(teams.find((t) => t.name === 'كاتانا روبوتكس').shortName).toBe('كر');
    // The platform export still matches the falcons team by its original slug.
    const again = (await agent.post(url()).send({ rows: [{ name: 'صقور طرابلس', slug: 'falcons', status: 'active' }], dryRun: true }).expect(200)).body;
    expect(again.rows[0].action).toBe('same');
    // And importing the entries list twice adds nothing.
    const twice = (await agent.post(url()).send({ rows, dryRun: true }).expect(200)).body;
    expect(twice.summary).toMatchObject({ add: 0, update: 0, error: 0 });
  });

  it('only the admin may import', async () => {
    const request = (await import('supertest')).default;
    await request(srv.app).post(url()).send({ rows, dryRun: true }).expect(401);
  });
});
