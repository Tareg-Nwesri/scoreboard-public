// Public, read-only mirror of the scoreboard on Cloudflare.
// The Node app (the only source of truth) pushes snapshots and live events here; viewers load the
// same public pages (built with VITE_MIRROR=1 into ./public) and get updates over /ws.
//
//   POST /api/push            Bearer PUSH_SECRET   { items?: [{key, value}], broadcast?: [{room, event, payload}] }
//   POST /api/push/upload     Bearer PUSH_SECRET   ?name=<file>  body = image bytes
//   GET  /api/live/:slug      latest live snapshot      (same shape as the Node app)
//   GET  /api/leaderboard/:slug[?day=<id>]
//   GET  /uploads/:name       team / event logos
//   GET  /ws                  WebSocket: receives { room, event, payload }; "ping" -> "pong"
import { DurableObject } from 'cloudflare:workers';

export interface Env {
  DASHBOARD_HUB: DurableObjectNamespace<DashboardHub>;
  ASSETS: Fetcher;
  PUSH_SECRET: string;
}

type Item = { key: string; value: unknown };
type Broadcast = { room: string; event: string; payload: unknown };

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

// Constant-time compare for the push secret.
function sameSecret(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

export class DashboardHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Keep-alive pings are answered without waking the object.
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      return new Response(null, { status: 101, webSocket: client });
    }

    if (path === '/api/push' && request.method === 'POST') {
      const body = (await request.json()) as { items?: Item[]; broadcast?: Broadcast[] };
      for (const it of body.items ?? []) await this.store(it.key, it.value);
      for (const b of body.broadcast ?? []) await this.relay(b);
      return json({ ok: true, clients: this.ctx.getWebSockets().length });
    }

    if (path === '/api/push/upload' && request.method === 'POST') {
      const name = url.searchParams.get('name') ?? '';
      if (!/^[\w.-]{1,100}$/.test(name)) return json({ error: 'bad name' }, 400);
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength > 1_500_000) return json({ error: 'too big' }, 413);
      await this.ctx.storage.put(`upload:${name}`, bytes);
      return json({ ok: true });
    }

    let m = path.match(/^\/api\/live\/([\w-]+)$/);
    if (m) {
      const live = (await this.ctx.storage.get(`live:${m[1]}`)) as Record<string, any> | undefined;
      if (!live) return json({ error: { code: 'NOT_FOUND' } }, 404);
      // Clients work out the clock offset from serverNow: stamp it now, not when it was pushed.
      const now = Date.now();
      live.serverNow = now;
      if (live.onScreen?.timer) live.onScreen.timer.serverNow = now;
      return json(live);
    }

    m = path.match(/^\/api\/leaderboard\/([\w-]+)$/);
    if (m) {
      const day = url.searchParams.get('day');
      const key = day && /^\d+$/.test(day) ? `board:${m[1]}:${day}` : `board:${m[1]}`;
      const board = await this.ctx.storage.get(key);
      return board ? json(board) : json({ error: { code: 'NOT_FOUND' } }, 404);
    }

    m = path.match(/^\/uploads\/([\w.-]+)$/);
    if (m) {
      const bytes = (await this.ctx.storage.get(`upload:${m[1]}`)) as ArrayBuffer | undefined;
      if (!bytes) return new Response('Not found', { status: 404 });
      const type = m[1].endsWith('.png') ? 'image/png' : m[1].endsWith('.webp') ? 'image/webp' : 'image/jpeg';
      return new Response(bytes, { headers: { 'content-type': type, 'cache-control': 'public, max-age=604800, immutable' } });
    }

    if (path === '/api/health') {
      return json({ ok: true, mirror: true, viewers: this.ctx.getWebSockets().length });
    }
    return json({ error: { code: 'NOT_FOUND' } }, 404);
  }

  private async store(key: string, value: unknown) {
    if (!/^(live|board):[\w-]+(:\d+)?$/.test(key)) return;
    await this.ctx.storage.put(key, value);
    // Remember which room belongs to which slug, to keep the live snapshot's scores current.
    const ev = (value as any)?.event;
    if (key.startsWith('live:') && ev?.id) await this.ctx.storage.put(`room:event:${ev.id}:public`, key.slice(5));
  }

  private async relay(b: Broadcast) {
    // Fold the newest match state into the stored snapshot, so a viewer who joins mid-match
    // sees the current score straight away.
    if (b.event === 'match:state') {
      const slug = (await this.ctx.storage.get(`room:${b.room}`)) as string | undefined;
      if (slug) {
        const live = (await this.ctx.storage.get(`live:${slug}`)) as Record<string, any> | undefined;
        const p = b.payload as Record<string, any>;
        if (live?.onScreen && p?.matchId === live.onScreen.matchId && (p.version ?? 0) >= (live.onScreen.version ?? 0)) {
          live.onScreen = p;
          await this.ctx.storage.put(`live:${slug}`, live);
        }
      }
    }
    const msg = JSON.stringify(b);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(msg);
      } catch {
        /* closed */
      }
    }
  }

  // Viewers never send anything but "ping" (answered automatically).
  async webSocketMessage(_ws: WebSocket, _message: string | ArrayBuffer) {}

  async webSocketClose(ws: WebSocket, code: number, reason: string) {
    try {
      ws.close(code, reason);
    } catch {
      /* already closed */
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const hub = () => env.DASHBOARD_HUB.get(env.DASHBOARD_HUB.idFromName('main'));

    if (path.startsWith('/api/push')) {
      const auth = request.headers.get('authorization') ?? '';
      if (!env.PUSH_SECRET || !sameSecret(auth, `Bearer ${env.PUSH_SECRET}`)) return json({ error: 'unauthorized' }, 401);
      if (request.method !== 'POST') return json({ error: 'method' }, 405);
      return hub().fetch(request);
    }
    if (path === '/ws' || path.startsWith('/api/') || path.startsWith('/uploads/')) {
      // Read-only: everything else under /api (admin, auth, ...) does not exist here.
      if (request.method !== 'GET') return json({ error: { code: 'NOT_FOUND' } }, 404);
      return hub().fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
