// Highlight clips of the current match: captured during the fight, ticked/ordered in the panel,
// played as a reel after it. Kept in a small JSON file so a bridge restart loses nothing.
import fs from 'node:fs';

export class ClipStore {
  constructor(file, defaults = { autoEnd: true, slow: true }) {
    this.file = file;
    this.data = { matchId: null, matchLabel: '', fightStartedAt: null, nextId: 1, clips: [], settings: { ...defaults } };
    try {
      if (file && fs.existsSync(file)) {
        const d = JSON.parse(fs.readFileSync(file, 'utf8'));
        this.data = { ...this.data, ...d, settings: { ...defaults, ...(d.settings ?? {}) } };
      }
    } catch {
      /* a broken file just starts empty */
    }
  }

  save() {
    if (!this.file) return;
    try {
      fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2));
    } catch {
      /* best effort */
    }
  }

  get settings() {
    return this.data.settings;
  }

  setSettings(patch) {
    for (const k of ['autoEnd', 'slow']) if (typeof patch[k] === 'boolean') this.data.settings[k] = patch[k];
    this.save();
  }

  // A new fight starts: forget the previous match's clips (their files stay on disk).
  startFight(matchId, label, now = Date.now()) {
    this.data.matchId = matchId;
    this.data.matchLabel = label;
    this.data.fightStartedAt = now;
    this.data.clips = [];
    this.save();
  }

  // Remember which match is on screen without clearing (bridge started mid-fight, or match changed).
  setMatch(matchId, label) {
    if (this.data.matchId !== matchId) {
      this.data.matchId = matchId;
      this.data.fightStartedAt = null;
      this.data.clips = [];
    }
    this.data.matchLabel = label;
    this.save();
  }

  add(file, kind = 'capture', now = Date.now()) {
    const c = {
      id: this.data.nextId++,
      file,
      kind, // 'capture' | 'end'
      at: now,
      intoFightMs: this.data.fightStartedAt ? Math.max(0, now - this.data.fightStartedAt) : null,
      ticked: true,
    };
    this.data.clips.push(c);
    this.save();
    return c;
  }

  tick(id, ticked) {
    const c = this.data.clips.find((x) => x.id === id);
    if (c) c.ticked = !!ticked;
    this.save();
    return !!c;
  }

  move(id, dir) {
    const a = this.data.clips;
    const i = a.findIndex((x) => x.id === id);
    const j = i + (dir === 'up' ? -1 : 1);
    if (i < 0 || j < 0 || j >= a.length) return false;
    [a[i], a[j]] = [a[j], a[i]];
    this.save();
    return true;
  }

  remove(id) {
    const n = this.data.clips.length;
    this.data.clips = this.data.clips.filter((x) => x.id !== id);
    this.save();
    return this.data.clips.length !== n;
  }

  clear() {
    this.data.clips = [];
    this.save();
  }

  ticked() {
    return this.data.clips.filter((c) => c.ticked);
  }

  view() {
    return {
      matchId: this.data.matchId,
      matchLabel: this.data.matchLabel,
      settings: { ...this.data.settings },
      clips: this.data.clips.map((c, i) => ({ ...c, n: i + 1, name: c.file.split(/[\\/]/).pop() })),
    };
  }
}

export function mmss(ms) {
  if (ms == null) return '';
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
