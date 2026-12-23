// Pure decision logic: given the previous and next public match state, what should OBS do?
// Mirrors the scoreboard state machine (server/src/services/matchStates.js):
//   on_screen -> running                      = START   fight starts (fresh match)
//   running|paused -> judging|ko_pending      = END     fight over, referee check begins
//   anything else -> finished                 = FINISH  result confirmed
// paused -> running is a resume, not a start.

export const START = 'start';
export const END = 'end';
export const FINISH = 'finish';
/** @deprecated kept for older callers: END used to be called REPLAY */
export const REPLAY = END;

export function decide(prev, next) {
  if (!prev || !next) return null;
  if (prev.matchId !== next.matchId) return null; // new match on screen: just take it as the baseline
  if (prev.status === next.status) return null;
  if (prev.status === 'on_screen' && next.status === 'running') return START;
  if ((prev.status === 'running' || prev.status === 'paused') && (next.status === 'judging' || next.status === 'ko_pending')) return END;
  if (next.status === 'finished') return FINISH;
  return null;
}

// Keep only newer states for the same match (states can arrive twice or out of order after a reconnect).
export function isNewer(cur, next) {
  if (!next) return false;
  if (!cur || cur.matchId !== next.matchId) return true;
  return next.version > cur.version;
}

// Guards: may the bridge touch Program right now?
export function allowed(action, programScene, cfg) {
  if (action === START) {
    if (cfg.blockedScenes.includes(programScene)) return { ok: false, why: `Program is on "${programScene}" (blocked)` };
    if (programScene === cfg.start.toScene) return { ok: false, why: `already on "${programScene}"` };
    return { ok: true };
  }
  if (action === END || action === FINISH) {
    if (!cfg.replay.fromScenes.includes(programScene)) return { ok: false, why: `Program is on "${programScene}", not a fight scene` };
    return { ok: true };
  }
  return { ok: false, why: 'unknown action' };
}
