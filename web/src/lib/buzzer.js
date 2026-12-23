// A short buzzer made with Web Audio (no sound file). Only the overlay plays it (FR-23).
let ctx = null;
export function buzz() {
  try {
    ctx = ctx ?? new (window.AudioContext || window.webkitAudioContext)();
    const t = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
    gain.gain.setValueAtTime(0.5, t + 1.1);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
    gain.connect(ctx.destination);
    for (const f of [220, 223]) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = f;
      o.connect(gain);
      o.start(t);
      o.stop(t + 1.35);
    }
  } catch {
    /* no audio available */
  }
}
