import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decide, isNewer, allowed, START, END, FINISH } from '../src/decide.js';
import { ClipStore, mmss } from '../src/clips.js';

const s = (status, version = 1, matchId = 7) => ({ matchId, status, version });
const cfg = JSON.parse(fs.readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'));

test('fresh start', () => assert.equal(decide(s('on_screen'), s('running', 2)), START));
test('resume after pause is not a start', () => assert.equal(decide(s('paused'), s('running', 2)), null));
test('time up / End -> end of fight', () => {
  assert.equal(decide(s('running'), s('judging', 2)), END);
  assert.equal(decide(s('paused'), s('judging', 2)), END);
});
test('KO call -> end of fight', () => assert.equal(decide(s('running'), s('ko_pending', 2)), END));
test('result confirmed -> finish', () => {
  assert.equal(decide(s('ko_pending'), s('finished', 2)), FINISH);
  assert.equal(decide(s('judging'), s('finished', 2)), FINISH);
});
test('KO rejected goes back to paused: nothing', () => assert.equal(decide(s('ko_pending'), s('paused', 2)), null));
test('score changes (same status) do nothing', () => assert.equal(decide(s('running'), s('running', 2)), null));
test('a different match is only a baseline', () => assert.equal(decide(s('on_screen', 1, 7), s('running', 1, 8)), null));
test('no previous state does nothing', () => assert.equal(decide(null, s('running')), null));
test('older or repeated versions are ignored', () => {
  assert.equal(isNewer(s('running', 5), s('judging', 4)), false);
  assert.equal(isNewer(s('running', 5), s('judging', 5)), false);
  assert.equal(isNewer(s('running', 5), s('judging', 6)), true);
  assert.equal(isNewer(s('running', 5, 7), s('on_screen', 1, 8)), true);
});
test('guards', () => {
  assert.equal(allowed(START, '99 Standby', cfg).ok, false);
  assert.equal(allowed(START, '02 Fight', cfg).ok, false);
  assert.equal(allowed(START, '08 Face-off', cfg).ok, true);
  assert.equal(allowed(END, '02 Fight', cfg).ok, true);
  assert.equal(allowed(END, '05 Break', cfg).ok, false);
  assert.equal(allowed(FINISH, '07 Replay', cfg).ok, false); // the reel itself returns to the face-off
  assert.equal(allowed(FINISH, '02 Fight', cfg).ok, true);
});

test('clip list: start, add, tick, reorder, persist', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'clips-')), 'clips.json');
  const c = new ClipStore(file);
  c.startFight(7, 'Match 1', 1000);
  const a = c.add('C:\\rec\\Replay 1.mkv', 'capture', 75000);
  const b = c.add('C:\\rec\\Replay 2.mkv', 'end', 181000);
  assert.equal(a.intoFightMs, 74000);
  assert.equal(mmss(a.intoFightMs), '1:14');
  c.tick(a.id, false);
  assert.deepEqual(c.ticked().map((x) => x.id), [b.id]);
  c.move(b.id, 'up');
  assert.deepEqual(c.view().clips.map((x) => x.id), [b.id, a.id]);
  const again = new ClipStore(file); // restart keeps everything
  assert.deepEqual(again.view().clips.map((x) => [x.id, x.ticked]), [[b.id, true], [a.id, false]]);
  again.startFight(8, 'Match 2');
  assert.equal(again.view().clips.length, 0);
  assert.equal(again.add('x.mkv').id, 3); // ids keep counting
});
test('clip list: settings persist and ignore junk', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'clips-')), 'clips.json');
  const c = new ClipStore(file);
  c.setSettings({ slow: false, autoEnd: 'yes' });
  assert.deepEqual(new ClipStore(file).settings, { autoEnd: true, slow: false });
});
