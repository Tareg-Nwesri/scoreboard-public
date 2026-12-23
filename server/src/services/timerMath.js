// The timer is two facts: when it last started, and how much was left then.
export function remainingAt(match, now = Date.now()) {
  if (match.timer_started_at == null) return Number(match.timer_remaining_ms);
  return Math.max(0, Number(match.timer_remaining_ms) - (now - Number(match.timer_started_at)));
}

export function timerView(match, now = Date.now()) {
  return {
    remainingMs: Number(match.timer_remaining_ms),
    startedAt: match.timer_started_at == null ? null : Number(match.timer_started_at),
    lengthMs: Number(match.timer_length_ms),
    serverNow: now,
  };
}
