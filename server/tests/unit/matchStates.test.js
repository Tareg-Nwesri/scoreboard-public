import { describe, it, expect } from 'vitest';
import { TRANSITIONS, findTransition } from '../../src/services/matchStates.js';
import { remainingAt } from '../../src/services/timerMath.js';
import { toPublicState } from '../../src/services/matchState.js';

const STATUSES = ['scheduled', 'on_screen', 'running', 'paused', 'ko_pending', 'judging', 'finished', 'cancelled'];
const ACTIONS = [...new Set(TRANSITIONS.map((t) => t.action))];

describe('state machine', () => {
  it('allows exactly the moves in the table and refuses every other', () => {
    for (const status of STATUSES) {
      for (const action of ACTIONS) {
        const row = TRANSITIONS.find((t) => t.action === action && t.from.includes(status));
        if (row) expect(findTransition(status, action, row.who[0]).action).toBe(action);
        else expect(() => findTransition(status, action, 'admin')).toThrow('INVALID_TRANSITION');
      }
    }
  });
  it('refuses the wrong role', () => {
    expect(() => findTransition('ko_pending', 'ko:confirm', 'referee')).toThrow('FORBIDDEN');
    expect(() => findTransition('scheduled', 'match:show', 'referee')).toThrow('FORBIDDEN');
  });
  it('finished and cancelled are final, except taking it off the screen and reopening a finished fight', () => {
    for (const a of ACTIONS.filter((x) => x !== 'match:clear')) {
      if (a !== 'match:reopen' && a !== 'match:quickResult') expect(() => findTransition('finished', a, 'admin')).toThrow();
      expect(() => findTransition('cancelled', a, 'admin')).toThrow();
    }
    expect(findTransition('finished', 'match:clear', 'operator').to).toBeNull();
    expect(findTransition('finished', 'match:reopen', 'admin').to).toBe('judging');
    expect(() => findTransition('finished', 'match:reopen', 'operator')).toThrow();
    expect(findTransition('finished', 'match:quickResult', 'admin').to).toBe('finished'); // correct a typed-in result
    expect(() => findTransition('finished', 'match:quickResult', 'operator')).toThrow();
    expect(() => findTransition('running', 'match:clear', 'admin')).toThrow();
  });
});

describe('timer arithmetic', () => {
  it('stopped timer shows stored time', () => {
    expect(remainingAt({ timer_started_at: null, timer_remaining_ms: 5000 }, 99)).toBe(5000);
  });
  it('running timer counts down and never below 0', () => {
    expect(remainingAt({ timer_started_at: 1000, timer_remaining_ms: 5000 }, 3000)).toBe(3000);
    expect(remainingAt({ timer_started_at: 1000, timer_remaining_ms: 5000 }, 99999)).toBe(0);
  });
});

describe('toPublicState', () => {
  const state = {
    id: 1, version: 3, status: 'running', round: 'R1', orderNo: 1, scorerMode: 'separate', combineMethod: 'sum',
    teamA: { id: 1, name: 'A' }, teamB: { id: 2, name: 'B' },
    cards: [{ card: 'staff:5', staffId: 5, name: 'Secret Ref' }],
    cells: [{ teamId: 1, criterionId: 9, card: 'staff:5', points: 4 }, { teamId: 2, criterionId: 9, card: 'staff:5', points: 2 }],
    criteria: [{ id: 9, name: 'Damage' }],
    totals: [{ teamId: 1, total: 4, perCard: [4] }, { teamId: 2, total: 2, perCard: [2] }],
    timer: {}, showLiveScores: true,
  };
  it('never leaks per-referee cells or staff names', () => {
    const p = toPublicState(state);
    const text = JSON.stringify(p);
    expect(text).not.toContain('Secret Ref');
    expect(text).not.toContain('staff:5');
    expect(p.cells).toBeUndefined();
    expect(p.teamA.total).toBe(4);
  });
  it('hides totals when live scores are off, until finished', () => {
    expect(toPublicState({ ...state, showLiveScores: false }).teamA.total).toBeNull();
    expect(toPublicState({ ...state, showLiveScores: false }).byCriterion[0].a).toBeNull();
    expect(toPublicState({ ...state, showLiveScores: false, status: 'finished' }).teamA.total).toBe(4);
  });
});
