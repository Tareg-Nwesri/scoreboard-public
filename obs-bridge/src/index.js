// OBS bridge: watches the scoreboard's public live feed and drives OBS through obs-websocket.
//
//   Fight start (on_screen -> running) : clear the clip list, switch to the fight scene.
//   During the fight                   : CAPTURE (panel button / F7 script) saves a highlight clip.
//   Fight end (-> judging / ko_pending): optionally capture the last seconds, then cue the replay
//                                        scene in Preview if any clip is ticked. You take it or not.
//   Replay scene on air                : play the ticked clips as a reel, then go to the face-off scene.
//   Result confirmed (-> finished)     : if still on a fight scene (reel skipped), go to the face-off scene.
//
// It never sends anything to the scoreboard. Turn automation off by hiding "AUTO DIRECTOR" in the
// "_Control" scene. Capturing and the reel still work when AUTO is off.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import OBSWebSocket from 'obs-websocket-js/json';
import { io } from 'socket.io-client';
import { decide, isNewer, allowed, START, END, FINISH } from './decide.js';
import { ClipStore, mmss } from './clips.js';
import { playReel, fillClip } from './reel.js';
import { startPanel } from './panel.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const cfgPath = path.resolve(here, '..', 'config.json');
if (!fs.existsSync(cfgPath)) {
  console.error(`Missing ${cfgPath}. Copy config.example.json to config.json and fill it in.`);
  process.exit(1);
}
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
const R = {
  scene: '07 Replay', clipInput: 'Replay Clip', faceoffScene: '08 Face-off', captureDelayMs: 1500,
  slowPct: 50, slowLastSec: 3, slowBadge: { scene: '07 Replay', item: 'Replay Slow Badge' }, cueOnEnd: true,
  ...cfg.replay,
};

const log = (...a) => console.log(new Date().toLocaleTimeString('en-GB'), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clips = new ClipStore(path.resolve(here, '..', 'clips.json'), { autoEnd: true, slow: true });

// ------------------------------------------------------------------ shared state for the panel
const st = { obs: false, scoreboard: false, buffer: false, auto: true, capturing: false, status: '', error: '' };
const reel = { playing: false, index: 0, total: 0, pass: '', fileNow: '' };
let panel = { push: () => {} };
const refresh = () => panel.push();
function setError(msg) {
  st.error = msg;
  if (msg) log(msg);
  refresh();
}

// ------------------------------------------------------------------ OBS side
const obs = new OBSWebSocket();
let busy = false; // one automatic scene action at a time
let waitingSave = []; // resolvers waiting for the next ReplayBufferSaved
let pendingKind = []; // kinds for saves the bridge asked for ('capture' | 'end')
let reelSignal = null;

async function connectObs() {
  for (;;) {
    try {
      await obs.connect(cfg.obs.url, cfg.obs.password || undefined);
      st.obs = true;
      log('OBS connected');
      await ensureBuffer();
      await hideBadge();
      try {
        await fillClip(obs, R.scene, R.clipInput);
      } catch (e) {
        log(`could not size "${R.clipInput}" in "${R.scene}": ${e.message}`);
      }
      st.auto = await autoOn();
      refresh();
      return;
    } catch (e) {
      log(`OBS not reachable (${e.message}); retrying in 3 s`);
      await sleep(3000);
    }
  }
}
obs.on('ConnectionClosed', () => {
  if (!st.obs) return;
  st.obs = false;
  st.buffer = false;
  refresh();
  log('OBS connection closed; reconnecting');
  connectObs();
});

// Every saved replay becomes a clip of the current match: from the panel, the F7 script, or OBS's own hotkey.
obs.on('ReplayBufferSaved', ({ savedReplayPath }) => {
  const kind = pendingKind.shift() ?? 'capture';
  if (clips.data.matchId == null) log('clip saved but no match is on screen; kept in the list anyway');
  const c = clips.add(savedReplayPath, kind);
  log(`clip ${clips.data.clips.length} saved (${kind}): ${path.basename(savedReplayPath)}`);
  const w = waitingSave.shift();
  if (w) w(c);
  st.capturing = false;
  refresh();
});
obs.on('ReplayBufferStateChanged', ({ outputActive }) => {
  st.buffer = outputActive;
  refresh();
  if (!outputActive) log('Replay Buffer stopped: captures will not work until it runs again');
});
obs.on('CurrentProgramSceneChanged', ({ sceneName }) => {
  if (sceneName === R.scene) startReel();
  else if (reelSignal) reelSignal.aborted = true;
});
obs.on('SceneItemEnableStateChanged', ({ sceneName, sceneItemEnabled }) => {
  if (sceneName !== cfg.control.scene) return;
  st.auto = sceneItemEnabled;
  log(`AUTO DIRECTOR ${sceneItemEnabled ? 'ON' : 'OFF'}`);
  refresh();
});

// The slow-motion badge is only shown by the reel; start hidden.
async function hideBadge() {
  try {
    const { sceneItemId } = await obs.call('GetSceneItemId', { sceneName: R.slowBadge.scene, sourceName: R.slowBadge.item });
    await obs.call('SetSceneItemEnabled', { sceneName: R.slowBadge.scene, sceneItemId, sceneItemEnabled: false });
  } catch {
    /* badge is optional */
  }
}

async function ensureBuffer() {
  try {
    const { outputActive } = await obs.call('GetReplayBufferStatus');
    if (!outputActive) {
      await obs.call('StartReplayBuffer');
      log('Replay Buffer was off: started it');
    }
    st.buffer = true;
  } catch (e) {
    st.buffer = false;
    setError(`Replay Buffer unavailable (${e.message}). Enable it in Settings > Output > Replay Buffer.`);
  }
}

async function programScene() {
  const r = await obs.call('GetCurrentProgramScene');
  return r.sceneName ?? r.currentProgramSceneName;
}

let warnedNoControl = false;
async function autoOn() {
  try {
    const { sceneItemId } = await obs.call('GetSceneItemId', { sceneName: cfg.control.scene, sourceName: cfg.control.item });
    const { sceneItemEnabled } = await obs.call('GetSceneItemEnabled', { sceneName: cfg.control.scene, sceneItemId });
    return sceneItemEnabled;
  } catch {
    if (!warnedNoControl) log(`control item "${cfg.control.item}" in scene "${cfg.control.scene}" not found: AUTO is treated as ON`);
    warnedNoControl = true;
    return true;
  }
}

// Transitions are chosen inside OBS (transition-rules.lua); the bridge only switches scenes.
const toProgram = (sceneName) => obs.call('SetCurrentProgramScene', { sceneName });

// Save the replay buffer; resolves with the clip once OBS has written it.
async function capture(kind = 'capture', delayMs = R.captureDelayMs) {
  if (!st.obs) throw new Error('OBS not connected');
  if (st.capturing) throw new Error('Still saving the previous clip');
  st.capturing = true;
  refresh();
  try {
    await sleep(delayMs); // include a moment after the press
    const saved = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Replay Buffer did not save within 6 s')), 6000);
      waitingSave.push((c) => {
        clearTimeout(t);
        resolve(c);
      });
    });
    pendingKind.push(kind);
    await obs.call('SaveReplayBuffer');
    return await saved;
  } catch (e) {
    pendingKind = [];
    waitingSave = [];
    st.capturing = false;
    refresh();
    await ensureBuffer();
    throw e;
  }
}

// Resolves when the running transition (e.g. the Replay stinger) has finished, or after maxMs.
function transitionDone(maxMs) {
  return new Promise((resolve) => {
    const done = () => {
      obs.off('SceneTransitionVideoEnded', done);
      obs.off('SceneTransitionEnded', done);
      clearTimeout(t);
      resolve();
    };
    const t = setTimeout(done, maxMs);
    obs.on('SceneTransitionVideoEnded', done);
    obs.on('SceneTransitionEnded', done);
  });
}

async function preloadFirst() {
  const first = clips.ticked()[0];
  if (!first) return;
  await obs.call('SetInputSettings', { inputName: R.clipInput, inputSettings: { is_local_file: true, local_file: first.file, speed_percent: 100 } });
}

async function startReel() {
  if (reel.playing) return;
  const list = clips.ticked();
  if (!list.length) return log('replay scene on air but no clip is ticked');
  reelSignal = { aborted: false };
  const sig = reelSignal;
  reel.playing = true;
  refresh();
  await transitionDone(R.waitTransitionMs ?? 4000); // the clip starts once the stinger is gone
  if (sig.aborted) {
    reel.playing = false;
    reelSignal = null;
    refresh();
    return log('reel aborted before it started');
  }
  Object.assign(reel, { playing: true, index: 0, total: list.length, pass: 'normal', fileNow: list[0].file });
  refresh();
  log(`reel: ${list.length} clip(s)${clips.settings.slow ? ' with slow motion' : ''}`);
  let res;
  try {
    res = await playReel(obs, R, list, clips.settings.slow, reelSignal, (i, total, pass) => {
      Object.assign(reel, { index: i, total, pass, fileNow: list[i].file });
      refresh();
    });
  } catch (e) {
    res = 'error';
    setError(`reel failed: ${e.message}`);
  }
  reel.playing = false;
  reelSignal = null;
  refresh();
  if (res !== 'done') return log(`reel ${res}`);
  await sleep(R.returnDelayMs ?? 800);
  try {
    if ((await programScene()) !== R.scene) return;
    await toProgram(R.faceoffScene);
    log(`reel finished -> "${R.faceoffScene}"`);
  } catch (e) {
    setError(`could not leave the replay scene: ${e.message}`);
  }
}

// ------------------------------------------------------------------ automatic actions
async function run(action, match) {
  if (!st.obs) return log(`${action}: OBS not connected, skipped`);
  if (busy) return log(`${action}: another action is running, skipped`);
  busy = true;
  try {
    if (action === START) clips.startFight(match.matchId, labelOf(match));
    if (action === END && clips.settings.autoEnd) {
      try {
        await capture('end', 0);
      } catch (e) {
        log(`end-of-fight capture failed: ${e.message}`);
      }
    }
    refresh();

    st.auto = await autoOn();
    if (!st.auto) return log(`${action}: AUTO is off, no scene change`);
    const prog = await programScene();
    const ok = allowed(action, prog, cfg);
    if (!ok.ok) return log(`${action}: no scene change, ${ok.why}`);

    if (action === START) {
      await toProgram(cfg.start.toScene);
      log(`fight start (match ${match.matchId}) -> "${cfg.start.toScene}"`);
    }
    if (action === END) {
      if (!R.cueOnEnd || !clips.ticked().length) return log('fight end: no ticked clips, nothing to cue');
      try {
        await preloadFirst();
        await obs.call('SetCurrentPreviewScene', { sceneName: R.scene });
        log(`fight end: reel of ${clips.ticked().length} clip(s) cued in Preview, take it to play`);
      } catch (e) {
        log(`fight end: could not cue the reel (${e.message}); is Studio Mode on? Use "Play reel now" in the panel.`);
      }
    }
    if (action === FINISH) {
      await toProgram(R.faceoffScene);
      log(`result confirmed (match ${match.matchId}) -> "${R.faceoffScene}"`);
    }
  } catch (e) {
    log(`${action} failed: ${e.message}`);
  } finally {
    busy = false;
  }
}

// ------------------------------------------------------------------ scoreboard side
let current = null;
let onScreenId = null;
const labelOf = (m) => (m ? `Match ${m.orderNo ?? m.matchId} · ${m.teamA?.name ?? '?'} vs ${m.teamB?.name ?? '?'}` : '');

function accept(next, source) {
  if (!next || next.matchId !== onScreenId) return;
  if (!isNewer(current, next)) return;
  const action = decide(current, next);
  if (current?.status !== next.status) log(`match ${next.matchId}: ${current?.status ?? '-'} -> ${next.status} (${source})`);
  current = next;
  st.status = next.status;
  if (clips.data.matchId !== next.matchId && action !== START) clips.setMatch(next.matchId, labelOf(next));
  refresh();
  if (action) run(action, next);
}

// scoreboard.slug "current" (or left out) = follow the on-air event chosen in Admin > Settings.
const slug = cfg.scoreboard.slug || 'current';
const following = slug === 'current';

async function loadLive() {
  const res = await fetch(`${cfg.scoreboard.url}/api/live/${encodeURIComponent(slug)}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(following ? `scoreboard answered ${res.status} (no on-air event yet? pick one in Admin > Settings)` : `scoreboard answered ${res.status} for slug "${slug}"`);
  return res.json();
}

// Start (or restart) following an event: take its current state as the baseline, never act on it.
function baseline(live) {
  onScreenId = live.onScreen?.matchId ?? null;
  current = live.onScreen ?? null;
  if (current) clips.setMatch(current.matchId, labelOf(current));
  st.status = current?.status ?? '';
  refresh();
}

async function connectScoreboard() {
  let live;
  for (;;) {
    try {
      live = await loadLive();
      break;
    } catch (e) {
      log(`scoreboard not reachable (${e.message}); retrying in 3 s`);
      await sleep(3000);
    }
  }
  let eventId = live.event.id;
  log(`scoreboard: event "${live.event.name}" (id ${eventId})${following ? ' (on-air event from Admin > Settings)' : ''}`);
  baseline(live);

  const socket = io(cfg.scoreboard.url, { path: '/socket.io', transports: ['websocket'], reconnectionDelayMax: 3000 });
  socket.on('connect', async () => {
    st.scoreboard = true;
    refresh();
    log('scoreboard live feed connected');
    if (following) {
      // The on-air event may have changed while we were away.
      try {
        const l = await loadLive();
        if (l.event.id !== eventId) {
          eventId = l.event.id;
          log(`on-air event is now "${l.event.name}" (id ${eventId})`);
          baseline(l);
        }
      } catch {}
    }
    socket.emit('join', { room: `event:${eventId}:public`, client: 'overlay' }, (ack) => {
      if (!ack?.ok) return log('join failed', ack?.error ?? '');
      if (ack.match && ack.match.matchId !== onScreenId) {
        onScreenId = ack.match.matchId;
        current = ack.match;
        clips.setMatch(current.matchId, labelOf(current));
        refresh();
      } else accept(ack.match, 'rejoin');
    });
  });
  socket.on('disconnect', () => {
    st.scoreboard = false;
    refresh();
    log('scoreboard live feed lost; reconnecting');
  });
  socket.on('match:state', (s) => accept(s, 'live'));
  // The admin picked another on-air event: switch to it (rooms are per event, so reconnect).
  socket.on('onair:changed', async (ev) => {
    if (!following || !ev || ev.id === eventId) return;
    try {
      const l = await loadLive();
      eventId = l.event.id;
      log(`on-air event changed: now "${l.event.name}" (id ${eventId})`);
      baseline(l);
      socket.disconnect().connect();
    } catch (e) {
      log('switching to the new on-air event failed:', e.message);
    }
  });
  socket.on('screen:changed', async ({ matchId }) => {
    onScreenId = matchId ?? null;
    current = null;
    try {
      const l = await loadLive();
      if (l.onScreen?.matchId === onScreenId) {
        current = l.onScreen;
        st.status = current.status;
        if (clips.data.matchId !== current.matchId && current.status !== 'finished') clips.setMatch(current.matchId, labelOf(current));
      }
      log(`on screen now: match ${onScreenId ?? 'none'}`);
      refresh();
    } catch (e) {
      log('reload after screen change failed:', e.message);
    }
  });
}

// ------------------------------------------------------------------ panel
function panelState() {
  const v = clips.view();
  return {
    ...st,
    matchLabel: v.matchLabel,
    settings: v.settings,
    reel: { ...reel },
    clips: v.clips.map((c) => ({ id: c.id, n: c.n, file: c.file, kind: c.kind, ticked: c.ticked, into: mmss(c.intoFightMs), time: new Date(c.at).toLocaleTimeString('en-GB') })),
  };
}
panel = startPanel({
  port: cfg.panelPort ?? 4460,
  getState: panelState,
  log,
  actions: {
    capture: async () => {
      setError('');
      const c = await capture('capture');
      return { id: c.id };
    },
    tick: async ({ id, ticked }) => ({ found: clips.tick(Number(id), ticked) }),
    move: async ({ id, dir }) => ({ moved: clips.move(Number(id), dir) }),
    remove: async ({ id }) => ({ removed: clips.remove(Number(id)) }),
    clear: async () => clips.clear(),
    settings: async (b) => clips.setSettings(b),
    play: async () => {
      if (!clips.ticked().length) throw new Error('No ticked clips');
      await preloadFirst();
      await toProgram(R.scene); // the scene change starts the reel
    },
  },
});

log('OBS bridge starting');
await connectObs();
await connectScoreboard();
