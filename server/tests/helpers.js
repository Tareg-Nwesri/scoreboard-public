// Starts a real server on a free port with a fresh SQLite file, and gives logged-in clients.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import request from 'supertest';
import { io as ioClient } from 'socket.io-client';
import { makeKnex, setKnex } from '../src/db/knex.js';
import { ensureAdmin } from '../src/db/seed.js';
import { createApp } from '../src/app.js';
import { createRealtime } from '../src/realtime/index.js';
import { stopAllTimers } from '../src/services/timer.js';

export async function startServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-'));
  const knex = makeKnex({ client: 'better-sqlite3', file: path.join(dir, 'test.db') });
  setKnex(knex);
  await knex.migrate.latest();
  await ensureAdmin(knex, { username: 'admin', password: 'admin-pass-123' });
  const { app, sessionMiddleware } = createApp();
  const server = http.createServer(app);
  const io = createRealtime(server, sessionMiddleware);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    knex, app, server, io, url, dir,
    async close() {
      stopAllTimers();
      io.close();
      await new Promise((r) => server.close(r));
      await knex.destroy();
    },
  };
}

export async function adminAgent(app) {
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ username: 'admin', password: 'admin-pass-123' }).expect(204);
  return agent;
}

function cookieFrom(res) {
  return (res.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
}

export async function adminCookie(url) {
  const res = await fetch(`${url}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'admin-pass-123' }) });
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

export async function staffLogin(url, link) {
  const secret = link.split('/').pop();
  const res = await fetch(`${url}/api/auth/link`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ secret }) });
  const body = await res.json();
  return { cookie: res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; '), ...body };
}

export function connect(url, { cookie, auth } = {}) {
  return new Promise((resolve, reject) => {
    const s = ioClient(url, { path: '/socket.io', transports: ['websocket'], extraHeaders: cookie ? { cookie } : {}, auth: auth ?? {}, forceNew: true, reconnection: false });
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });
}

export const call = (socket, event, payload) =>
  new Promise((resolve) => socket.emit(event, { actionId: crypto.randomUUID(), ...payload }, resolve));
export const callRaw = (socket, event, payload) => new Promise((resolve) => socket.emit(event, payload, resolve));

// Builds an event with teams, criteria, referees, an operator and one match. Returns ids and links.
export async function seedEvent(agent, { scorerMode = 'shared', pointsMode = 'criteria', referees = 4, combineMethod = 'sum', timerMs = 180000 } = {}) {
  const slug = 'ev-' + crypto.randomBytes(3).toString('hex');
  const ev = (await agent.post('/api/events').send({ name: 'بطولة', slug, scorerMode, pointsMode, combineMethod, timerDefaultMs: timerMs }).expect(201)).body;
  const a = (await agent.post(`/api/events/${ev.id}/teams`).send({ name: 'الفك الحديدي', shortName: 'IJ', color: '#d7263d' }).expect(201)).body;
  const b = (await agent.post(`/api/events/${ev.id}/teams`).send({ name: 'مطرقة الفولت', shortName: 'VH', color: '#1b6fe0' }).expect(201)).body;
  const criteria = [];
  if (pointsMode === 'criteria') {
    criteria.push((await agent.post(`/api/events/${ev.id}/criteria`).send({ name: 'الضرر', minPoints: 0, maxPoints: 1000 }).expect(201)).body);
    criteria.push((await agent.post(`/api/events/${ev.id}/criteria`).send({ name: 'السيطرة', minPoints: 0, maxPoints: 5 }).expect(201)).body);
  }
  const refs = [];
  for (let i = 0; i < referees; i++) {
    refs.push((await agent.post(`/api/events/${ev.id}/staff`).send({ name: `Ref ${i + 1}`, role: 'referee', isHead: i === 0 }).expect(201)).body);
  }
  const op = (await agent.post(`/api/events/${ev.id}/staff`).send({ name: 'Operator', role: 'operator' }).expect(201)).body;
  const match = (await agent.post(`/api/events/${ev.id}/matches`).send({ teamAId: a.id, teamBId: b.id, roundLabel: 'R1' }).expect(201)).body;
  return { ev, a, b, criteria, refs, op, match };
}
export { cookieFrom };
