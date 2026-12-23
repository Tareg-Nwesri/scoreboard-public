// Start-up: migrate, make sure an admin exists, start Express + Socket.IO, re-arm timers.
import http from 'node:http';
import { config } from './config.js';
import { getKnex } from './db/knex.js';
import { ensureAdmin } from './db/seed.js';
import { createApp } from './app.js';
import { createRealtime } from './realtime/index.js';
import { restoreTimers } from './services/timer.js';
import { startMirror, stopMirror } from './services/mirror.js';
import { startPublicMirror } from './services/publicMirror.js';

const knex = getKnex();
await knex.migrate.latest();
const admin = await ensureAdmin(knex, { username: config.ADMIN_USERNAME, password: config.ADMIN_PASSWORD });
if (admin?.generatedPassword) {
  console.log(`First admin created: ${admin.username} / ${admin.generatedPassword}  (change it in Settings)`);
}

const { app, sessionMiddleware } = createApp();
const server = http.createServer(app);
createRealtime(server, sessionMiddleware);
const armed = await restoreTimers();
startMirror();
startPublicMirror();

server.listen(config.PORT, config.HOST, () => {
  console.log(`Scoreboard listening on http://${config.HOST}:${config.PORT} (${config.DB_CLIENT}); ${armed} running timer(s) restored`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close();
    stopMirror().catch(() => {});
    knex.destroy().finally(() => process.exit(0));
  });
}
