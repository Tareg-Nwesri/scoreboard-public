// The match state machine as a table. Any move not listed is refused with INVALID_TRANSITION.
import { AppError } from '../http/errors.js';

export const TRANSITIONS = [
  { from: ['scheduled'], action: 'match:show', to: 'on_screen', who: ['operator', 'admin', 'runner'] },
  { from: ['on_screen'], action: 'match:hide', to: 'scheduled', who: ['operator', 'admin', 'runner'] },
  { from: ['on_screen', 'paused'], action: 'timer:start', to: 'running', who: ['operator', 'admin', 'runner'] },
  { from: ['running'], action: 'timer:pause', to: 'paused', who: ['operator', 'admin', 'runner'] },
  { from: ['on_screen', 'paused'], action: 'timer:reset', to: null, who: ['operator', 'admin', 'runner'] }, // status unchanged
  { from: ['on_screen', 'paused', 'running'], action: 'timer:adjust', to: null, who: ['operator', 'admin', 'runner'] }, // status unchanged
  { from: ['running'], action: 'match:timeUp', to: 'judging', who: ['system'] },
  { from: ['running', 'paused'], action: 'match:end', to: 'judging', who: ['operator', 'admin', 'runner'] },
  { from: ['running', 'paused'], action: 'ko:call', to: 'ko_pending', who: ['referee', 'admin'] },
  { from: ['ko_pending'], action: 'ko:reject', to: 'paused', who: ['admin', 'runner'] },
  { from: ['ko_pending'], action: 'ko:confirm', to: 'finished', who: ['admin', 'runner'] },
  { from: ['judging'], action: 'match:finish', to: 'finished', who: ['admin', 'operator', 'runner'] },
  { from: ['judging'], action: 'match:pickWinner', to: 'finished', who: ['admin', 'runner'] },
  { from: ['finished', 'cancelled'], action: 'match:clear', to: null, who: ['operator', 'admin', 'runner'] }, // takes it off the screen, status unchanged
  { from: ['finished'], action: 'match:reopen', to: 'judging', who: ['admin', 'runner'] }, // undo the result, decide again
  // Abort: the fight doesn't count; scores and clock cleared, back in the queue to be fought again.
  { from: ['on_screen', 'running', 'paused', 'ko_pending', 'judging'], action: 'match:abort', to: 'scheduled', who: ['admin', 'operator', 'runner'] },
  // Type in a result without running the fight (finals page); also corrects a saved result.
  { from: ['scheduled', 'on_screen', 'finished'], action: 'match:quickResult', to: 'finished', who: ['admin'] },
  { from: ['scheduled', 'on_screen'], action: 'match:cancel', to: 'cancelled', who: ['admin'] },
];

export const SCORING_OPEN = ['running', 'paused', 'judging'];
export const LIVE_STATUSES = ['running', 'paused', 'ko_pending', 'judging'];

export function findTransition(status, action, role) {
  const row = TRANSITIONS.find((t) => t.action === action && t.from.includes(status));
  if (!row) throw new AppError('INVALID_TRANSITION');
  if (!row.who.includes(role)) throw new AppError('FORBIDDEN');
  return row;
}

export function canMove(status, action) {
  return TRANSITIONS.some((t) => t.action === action && t.from.includes(status));
}
