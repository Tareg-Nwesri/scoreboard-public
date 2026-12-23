// The Highlights panel: a small page served on this PC only (127.0.0.1), meant to be added to OBS
// as a Custom Browser Dock. Live updates over Server-Sent Events; actions are plain POSTs.
import http from 'node:http';

export function startPanel({ port, getState, actions, log }) {
  const listeners = new Set();
  const push = () => {
    const msg = `data: ${JSON.stringify(getState())}\n\n`;
    for (const res of listeners) res.write(msg);
  };

  const readJson = (req) =>
    new Promise((resolve) => {
      let b = '';
      req.on('data', (c) => (b += c));
      req.on('end', () => {
        try {
          resolve(b ? JSON.parse(b) : {});
        } catch {
          resolve({});
        }
      });
    });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    try {
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(PAGE);
      }
      if (req.method === 'GET' && url.pathname === '/api/state') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify(getState()));
      }
      if (req.method === 'GET' && url.pathname === '/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write(`data: ${JSON.stringify(getState())}\n\n`);
        listeners.add(res);
        const ping = setInterval(() => res.write(': ping\n\n'), 15000);
        req.on('close', () => {
          clearInterval(ping);
          listeners.delete(res);
        });
        return undefined;
      }
      if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
        const body = await readJson(req);
        const name = url.pathname.slice(5);
        const fn = actions[name];
        if (!fn) {
          res.writeHead(404);
          return res.end();
        }
        const out = await fn(body);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, ...(out ?? {}) }));
        push();
        return undefined;
      }
      res.writeHead(404);
      res.end();
    } catch (e) {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: e.message }));
    }
  });
  server.listen(port, '127.0.0.1', () => log(`Highlights panel: http://127.0.0.1:${port}  (add it in OBS: Docks > Custom Browser Docks)`));
  server.on('error', (e) => log(`panel could not start on port ${port}: ${e.message}`));
  return { push, close: () => server.close() };
}

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Highlights</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  :root{color-scheme:dark;--bg:#1e1f22;--card:#2b2d31;--ink:#f2f3f5;--mut:#a5a8ad;--red:#e53935;--grn:#2e7d32;--line:#3a3c42}
  *{box-sizing:border-box}body{margin:0;font:14px/1.35 "Segoe UI",system-ui,sans-serif;background:var(--bg);color:var(--ink);padding:10px}
  button{font:inherit;color:inherit;background:var(--card);border:1px solid var(--line);border-radius:6px;padding:6px 10px;cursor:pointer}
  button:disabled{opacity:.45;cursor:default}
  #cap{width:100%;padding:18px;font-size:22px;font-weight:700;letter-spacing:.04em;background:var(--red);border-color:var(--red);color:#fff;border-radius:10px}
  #cap.busy{background:#7a1f1d}
  .row{display:flex;gap:8px;align-items:center}.grow{flex:1;min-width:0}
  .muted{color:var(--mut)}.small{font-size:12px}
  .status{display:flex;gap:10px;flex-wrap:wrap;margin:8px 0}
  .dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-inline-end:4px;background:var(--red)}.dot.on{background:#43a047}
  h2{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--mut);margin:14px 0 6px}
  ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
  li{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:8px;display:flex;gap:8px;align-items:center}
  li.off{opacity:.5}li.now{outline:2px solid #fdd835}
  .tag{font-size:11px;padding:1px 6px;border-radius:4px;background:#3d4047}
  input[type=checkbox]{width:20px;height:20px}
  .bar{display:flex;gap:8px;margin-top:10px}.bar button{flex:1;padding:10px}
  #play{background:var(--grn);border-color:var(--grn);color:#fff;font-weight:700}
  #err{color:#ff8a80;min-height:1em;margin-top:6px}
</style></head><body>
<button id="cap" type="button">● CAPTURE</button>
<div class="status small" id="st"></div>
<div class="small" id="match"></div>
<h2>Clips this match <span id="count" class="muted"></span></h2>
<ul id="list"></ul>
<div id="empty" class="muted small">No clips yet. Press CAPTURE (or F7) right after a good moment.</div>
<h2>Options</h2>
<label class="row small"><input type="checkbox" id="autoEnd"> Capture the last seconds automatically when the fight ends</label>
<label class="row small" style="margin-top:6px"><input type="checkbox" id="slow"> Slow-motion pass after each clip</label>
<div class="bar"><button id="play" type="button">▶ Play reel now</button><button id="clear" type="button">Clear clips</button></div>
<div id="err"></div>
<script>
const $ = (id) => document.getElementById(id);
let S = null;
const post = async (path, body) => {
  $('err').textContent = '';
  try {
    const r = await fetch('/api/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
    const j = await r.json();
    if (!j.ok) $('err').textContent = j.error || 'Failed';
  } catch (e) { $('err').textContent = 'Bridge not reachable'; }
};
$('cap').onclick = () => post('capture');
$('play').onclick = () => post('play');
let armed = 0;
$('clear').onclick = () => {
  if (Date.now() - armed < 3000) { armed = 0; $('clear').textContent = 'Clear clips'; post('clear'); return; }
  armed = Date.now(); $('clear').textContent = 'Tap again to clear';
  setTimeout(() => { if (armed && Date.now() - armed >= 3000) { armed = 0; $('clear').textContent = 'Clear clips'; } }, 3100);
};
$('autoEnd').onchange = (e) => post('settings', { autoEnd: e.target.checked });
$('slow').onchange = (e) => post('settings', { slow: e.target.checked });
document.addEventListener('keydown', (e) => { if (e.key === ' ' && e.target === document.body) { e.preventDefault(); post('capture'); } });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function render(s) {
  S = s;
  $('st').innerHTML =
    '<span><span class="dot ' + (s.obs ? 'on' : '') + '"></span>OBS</span>' +
    '<span><span class="dot ' + (s.scoreboard ? 'on' : '') + '"></span>Scoreboard</span>' +
    '<span><span class="dot ' + (s.buffer ? 'on' : '') + '"></span>Replay buffer</span>' +
    '<span><span class="dot ' + (s.auto ? 'on' : '') + '"></span>Auto director</span>';
  $('match').textContent = s.matchLabel ? s.matchLabel + (s.status ? ' · ' + s.status : '') : 'No match on screen';
  $('cap').disabled = !s.obs || !s.buffer;
  $('cap').classList.toggle('busy', !!s.capturing);
  $('cap').textContent = s.capturing ? 'Saving…' : '● CAPTURE';
  $('autoEnd').checked = !!s.settings.autoEnd;
  $('slow').checked = !!s.settings.slow;
  $('count').textContent = s.clips.length ? '(' + s.clips.filter((c) => c.ticked).length + ' of ' + s.clips.length + ' in reel)' : '';
  $('empty').style.display = s.clips.length ? 'none' : '';
  $('play').disabled = !s.obs || !s.clips.some((c) => c.ticked) || s.reel.playing;
  $('play').textContent = s.reel.playing ? 'Playing ' + (s.reel.index + 1) + '/' + s.reel.total + (s.reel.pass === 'slow' ? ' (slow)' : '') : '▶ Play reel now';
  $('list').innerHTML = s.clips.map((c, i) =>
    '<li class="' + (c.ticked ? '' : 'off') + (s.reel.playing && s.reel.fileNow === c.file ? ' now' : '') + '">' +
    '<input type="checkbox" data-t="' + c.id + '" ' + (c.ticked ? 'checked' : '') + ' aria-label="In reel">' +
    '<div class="grow"><b>Clip ' + c.n + '</b> <span class="tag">' + (c.kind === 'end' ? 'end of fight' : 'capture') + '</span>' +
    '<div class="small muted">' + (c.into ? c.into + ' into the fight · ' : '') + esc(c.time) + '</div></div>' +
    '<button data-u="' + c.id + '" ' + (i === 0 ? 'disabled' : '') + ' aria-label="Move up">▲</button>' +
    '<button data-d="' + c.id + '" ' + (i === s.clips.length - 1 ? 'disabled' : '') + ' aria-label="Move down">▼</button></li>').join('');
  if (s.error) $('err').textContent = s.error;
}
$('list').onclick = (e) => {
  const t = e.target;
  if (t.dataset.u) post('move', { id: +t.dataset.u, dir: 'up' });
  if (t.dataset.d) post('move', { id: +t.dataset.d, dir: 'down' });
};
$('list').onchange = (e) => { if (e.target.dataset.t) post('tick', { id: +e.target.dataset.t, ticked: e.target.checked }); };
const es = new EventSource('/events');
es.onmessage = (e) => render(JSON.parse(e.data));
es.onerror = () => { $('st').innerHTML = '<span><span class="dot"></span>Bridge not running</span>'; };
</script></body></html>`;
