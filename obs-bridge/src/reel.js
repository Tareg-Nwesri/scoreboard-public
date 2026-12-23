// Plays the ticked highlight clips one after another in the replay Media Source:
// each clip at normal speed, then (optionally) its last seconds in slow motion with the slow badge.
// Stops as soon as `signal.aborted` (the operator cut away from the replay scene).

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Resolves when OBS reports the replay clip finished, or after timeoutMs, or when aborted.
// OBS sends a stray "ended" while a Media Source restarts (new file or new speed), so "ended"
// signals in the first IGNORE_MS after the (re)start are not taken as the end of the clip.
const IGNORE_MS = 700;
function waitEnded(obs, inputName, timeoutMs, signal) {
  const since = Date.now();
  return new Promise((resolve) => {
    let done = false;
    const finish = (why) => {
      if (done) return;
      done = true;
      obs.off('MediaInputPlaybackEnded', onEnd);
      clearTimeout(t);
      clearInterval(poll);
      resolve(why);
    };
    const onEnd = ({ inputName: n }) => n === inputName && Date.now() - since >= IGNORE_MS && finish('ended');
    const t = setTimeout(() => finish('timeout'), timeoutMs);
    const poll = setInterval(() => signal.aborted && finish('aborted'), 100);
    obs.on('MediaInputPlaybackEnded', onEnd);
  });
}

async function setBadge(obs, badge, on) {
  if (!badge?.item) return;
  try {
    const { sceneItemId } = await obs.call('GetSceneItemId', { sceneName: badge.scene, sourceName: badge.item });
    await obs.call('SetSceneItemEnabled', { sceneName: badge.scene, sceneItemId, sceneItemEnabled: on });
  } catch {
    /* badge is optional */
  }
}

async function load(obs, input, file, speed) {
  await obs.call('SetInputSettings', {
    inputName: input,
    inputSettings: { is_local_file: true, local_file: file, speed_percent: speed, looping: false, clear_on_media_end: false, restart_on_activate: false },
  });
  await obs.call('TriggerMediaInputAction', { inputName: input, mediaAction: 'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART' });
}

/**
 * @param obs     obs-websocket-js instance (call/on/off)
 * @param r       cfg.replay: { clipInput, slowPct, slowLastSec, slowBadge:{scene,item}, clipTimeoutMs }
 * @param clips   [{ file }]
 * @param slow    play the slow-motion pass
 * @param signal  { aborted: boolean }
 * @param onStep  (index, total, pass) progress callback
 * @returns 'done' | 'aborted'
 */
// Make the clip fill the canvas in the replay scene. A Media Source with "scale to inner bounds"
// and a 0 x 0 box (easy to end up with after a transform reset) plays but draws nothing: black.
export async function fillClip(obs, sceneName, inputName) {
  const { baseWidth, baseHeight } = await obs.call('GetVideoSettings');
  const { sceneItemId } = await obs.call('GetSceneItemId', { sceneName, sourceName: inputName });
  await obs.call('SetSceneItemTransform', {
    sceneName,
    sceneItemId,
    sceneItemTransform: {
      positionX: 0, positionY: 0, alignment: 5, rotation: 0, scaleX: 1, scaleY: 1,
      boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsWidth: baseWidth, boundsHeight: baseHeight, boundsAlignment: 0,
      cropLeft: 0, cropTop: 0, cropRight: 0, cropBottom: 0,
    },
  });
  await obs.call('SetSceneItemEnabled', { sceneName, sceneItemId, sceneItemEnabled: true });
}

export async function playReel(obs, r, clips, slow, signal, onStep = () => {}) {
  const input = r.clipInput;
  const timeout = r.clipTimeoutMs ?? 30000;
  await setBadge(obs, r.slowBadge, false);
  try {
    await fillClip(obs, r.scene, input);
  } catch {
    /* scene or source missing: the reel still tries */
  }
  try {
    for (let i = 0; i < clips.length; i++) {
      if (signal.aborted) return 'aborted';
      onStep(i, clips.length, 'normal');
      const ended = waitEnded(obs, input, timeout, signal);
      await load(obs, input, clips[i].file, 100);
      if ((await ended) === 'aborted') return 'aborted';

      if (!slow) continue;
      let duration = 0;
      try {
        duration = (await obs.call('GetMediaInputStatus', { inputName: input })).mediaDuration ?? 0;
      } catch {
        /* unknown length: slow pass plays the whole clip */
      }
      if (signal.aborted) return 'aborted';
      onStep(i, clips.length, 'slow');
      const endedSlow = waitEnded(obs, input, timeout * 3, signal);
      await obs.call('SetInputSettings', { inputName: input, inputSettings: { speed_percent: r.slowPct ?? 50 } });
      await obs.call('TriggerMediaInputAction', { inputName: input, mediaAction: 'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART' });
      const from = duration - (r.slowLastSec ?? 3) * 1000;
      if (from > 0) {
        await sleep(150);
        await obs.call('SetMediaInputCursor', { inputName: input, mediaCursor: from });
      }
      await setBadge(obs, r.slowBadge, true);
      const res = await endedSlow;
      await setBadge(obs, r.slowBadge, false);
      if (res === 'aborted') return 'aborted';
    }
    return 'done';
  } finally {
    await setBadge(obs, r.slowBadge, false);
    try {
      await obs.call('SetInputSettings', { inputName: input, inputSettings: { speed_percent: 100 } });
    } catch {
      /* ignore */
    }
  }
}
