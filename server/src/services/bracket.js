// Knockout finals. The bracket keeps the seeded teams; its fights are matches tagged with
// bracket_round / bracket_index. sync() works out who meets whom from the finished fights and
// creates (or withdraws) scheduled fights to match. Byes: a team with no opponent goes through.
import { AppError } from '../http/errors.js';
import { json } from '../db/dialect.js';
import { matchTotals, cardsOf } from './totals.js';

const now = () => Date.now();
export const SIZES = [2, 4, 8, 16, 32];
const THIRD = 1; // bracket_index of the 3rd-place fight in the last round

export const roundsOf = (size) => Math.log2(size);
export const sizeFor = (n) => SIZES.find((s) => s >= n) ?? null;

// Seat order so that seed 1 and 2 can only meet in the final: 1,8,4,5,2,7,3,6 for 8 seats.
export function seatOrder(size) {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

// Team id per seat (null = bye), from seeds listed best first.
export function seats(size, seeds) {
  return seatOrder(size).map((s) => seeds[s - 1] ?? null);
}

const LABELS = {
  ar: { final: 'النهائي', semi: 'نصف النهائي', quarter: 'ربع النهائي', third: 'المركز الثالث', round: (n) => `دور الـ${n}` },
  en: { final: 'Final', semi: 'Semi-final', quarter: 'Quarter-final', third: '3rd place', round: (n) => `Round of ${n}` },
};
export function roundLabel(size, round, index = 0, lang = 'ar') {
  const L = LABELS[lang] ?? LABELS.ar;
  const R = roundsOf(size);
  if (round === R && index === THIRD) return L.third;
  const left = R - round;
  if (left === 0) return L.final;
  if (left === 1) return L.semi;
  if (left === 2) return L.quarter;
  return L.round(2 ** (left + 1));
}

const UNKNOWN = undefined; // not decided yet (fight not finished); null = nobody (bye)

// Who plays each slot, from the seeds and the fights so far.
// Returns { slots: Map("r:i" -> { round, index, a, b, match }), champion, third }.
export function plan(bracket, matches) {
  const size = bracket.size;
  const R = roundsOf(size);
  const seeds = json(bracket.seeds) ?? [];
  const live = new Map(); // "r:i" -> latest non-cancelled match
  for (const m of [...matches].sort((x, y) => x.id - y.id)) {
    if (m.status === 'cancelled' || m.bracket_round == null) continue;
    live.set(`${m.bracket_round}:${m.bracket_index}`, m);
  }
  const slots = new Map();
  const result = (slot) => {
    // [winner, loser] of a slot; UNKNOWN while undecided.
    const { a, b, match } = slot;
    if (a === UNKNOWN || b === UNKNOWN) return [UNKNOWN, UNKNOWN];
    if (a == null && b == null) return [null, null];
    if (a == null) return [b, null];
    if (b == null) return [a, null];
    const ok = match && match.status === 'finished' && match.winner_team_id && match.team_a_id === a && match.team_b_id === b;
    if (!ok) return [UNKNOWN, UNKNOWN];
    return [match.winner_team_id, match.winner_team_id === a ? b : a];
  };
  const bySeat = seats(size, seeds);
  for (let r = 1; r <= R; r++) {
    const count = size / 2 ** r;
    for (let i = 0; i < count; i++) {
      let a, b;
      if (r === 1) [a, b] = [bySeat[2 * i], bySeat[2 * i + 1]];
      else [a, b] = [result(slots.get(`${r - 1}:${2 * i}`))[0], result(slots.get(`${r - 1}:${2 * i + 1}`))[0]];
      slots.set(`${r}:${i}`, { round: r, index: i, a, b, match: live.get(`${r}:${i}`) ?? null });
    }
  }
  let third = null;
  if (bracket.third_place && R >= 2) {
    const [, la] = result(slots.get(`${R - 1}:0`));
    const [, lb] = result(slots.get(`${R - 1}:1`));
    third = { round: R, index: THIRD, a: la, b: lb, match: live.get(`${R}:${THIRD}`) ?? null };
    slots.set(`${R}:${THIRD}`, third);
  }
  const champion = result(slots.get(`${R}:0`))[0] ?? null;
  const thirdWinner = third ? result(third)[0] ?? null : null;
  return { slots, champion, thirdWinner, live };
}

// Bring the scheduled fights in line with the plan. Runs inside a transaction (trx).
export async function sync(trx, bracketId) {
  const bracket = await trx('brackets').where({ id: bracketId }).first();
  if (!bracket) return;
  const e = await trx('events').where({ id: bracket.event_id }).first();
  const matches = await trx('matches').where({ bracket_id: bracketId });
  const { slots, live } = plan(bracket, matches);
  const t = now();
  // Withdraw scheduled fights whose pairing is no longer right (e.g. a semi was reopened).
  for (const [key, m] of live) {
    const s = slots.get(key);
    const right = s && s.a != null && s.b != null && m.team_a_id === s.a && m.team_b_id === s.b;
    if (!right && m.status === 'scheduled') {
      await trx('matches').where({ id: m.id }).update({ status: 'cancelled', updated_at: t });
      live.delete(key);
    }
  }
  let last = Number((await trx('matches').where({ event_id: e.id }).max({ n: 'order_no' }).first())?.n ?? 0);
  for (const [key, s] of slots) {
    if (s.a == null || s.b == null || live.has(key)) continue; // not decided, a bye, or already there
    await trx('matches').insert({
      event_id: e.id, order_no: ++last, round_label: roundLabel(bracket.size, s.round, s.index, e.language),
      team_a_id: s.a, team_b_id: s.b, status: 'scheduled',
      scorer_mode: e.scorer_mode, combine_method: e.combine_method,
      timer_length_ms: e.timer_default_ms, timer_remaining_ms: e.timer_default_ms,
      version: 0, created_at: t, updated_at: t,
      bracket_id: bracket.id, bracket_round: s.round, bracket_index: s.index,
    });
  }
}

// A fight that fed a later one which has already started can't be reopened or cancelled.
export async function assertNotFeeding(trx, match) {
  if (!match.bracket_id) return;
  const bracket = await trx('brackets').where({ id: match.bracket_id }).first();
  if (!bracket) return;
  const R = roundsOf(bracket.size);
  const next = [[match.bracket_round + 1, Math.floor(match.bracket_index / 2)]];
  if (match.bracket_round === R - 1) next.push([R, THIRD]);
  for (const [r, i] of next) {
    const m = await trx('matches')
      .where({ bracket_id: bracket.id, bracket_round: r, bracket_index: i })
      .whereNotIn('status', ['scheduled', 'cancelled'])
      .first();
    if (m) throw new AppError('BRACKET_NEXT_STARTED', { match: m.order_no });
  }
}

// Lock the event row (one writer at a time for its bracket), then run fn.
export async function lockedBracket(knex, eventId, fn) {
  return knex.transaction(async (trx) => {
    const n = await trx('events').where({ id: eventId }).update({ updated_at: now() });
    if (!n) throw new AppError('NOT_FOUND');
    return fn(trx);
  });
}

export function checkSeeds(teamIds) {
  if (teamIds.length < 2) throw new AppError('VALIDATION', { fields: 'teamIds' });
  if (new Set(teamIds).size !== teamIds.length) throw new AppError('VALIDATION', { fields: 'teamIds' });
  const size = sizeFor(teamIds.length);
  if (!size) throw new AppError('VALIDATION', { fields: 'teamIds' });
  return size;
}

// Everything a screen needs to draw the bracket.
export async function bracketView(knex, bracket) {
  if (!bracket) return null;
  const matches = await knex('matches').where({ bracket_id: bracket.id });
  const teams = Object.fromEntries((await knex('teams').where({ event_id: bracket.event_id })).map((t) => [t.id, t]));
  const e = await knex('events').where({ id: bracket.event_id }).first();
  const team = (id) => {
    const t = teams[id];
    return t ? { id: t.id, name: t.name, shortName: t.short_name, color: t.color, logoUrl: t.logo_path ? `/uploads/${t.logo_path}` : null } : null;
  };
  const { slots, champion, thirdWinner } = plan(bracket, matches);
  const R = roundsOf(bracket.size);
  const slotView = async (s) => {
    const m = s.match;
    let totals = null;
    if (m && ['finished', 'running', 'paused', 'judging', 'ko_pending', 'on_screen'].includes(m.status)) {
      const cells = await knex('score_cells').where({ match_id: m.id });
      const tt = matchTotals(m, cells, cardsOf(cells));
      totals = [tt[0].total, tt[1].total];
    }
    return {
      round: s.round, index: s.index,
      label: roundLabel(bracket.size, s.round, s.index, e.language),
      teamA: s.a == null ? null : team(s.a), teamB: s.b == null ? null : team(s.b),
      pendingA: s.a === undefined, pendingB: s.b === undefined,
      bye: (s.a === null) !== (s.b === null) || (s.a === null && s.b === null),
      match: m ? { id: m.id, orderNo: m.order_no, status: m.status, winnerTeamId: m.winner_team_id, winMethod: m.win_method, totals } : null,
    };
  };
  const rounds = [];
  for (let r = 1; r <= R; r++) {
    const list = [];
    for (let i = 0; i < bracket.size / 2 ** r; i++) list.push(await slotView(slots.get(`${r}:${i}`)));
    rounds.push({ round: r, label: roundLabel(bracket.size, r, 0, e.language), slots: list });
  }
  const third = slots.get(`${R}:${THIRD}`);
  return {
    id: bracket.id, eventId: bracket.event_id, name: bracket.name, size: bracket.size, thirdPlace: !!bracket.third_place,
    seeds: json(bracket.seeds) ?? [],
    rounds,
    third: third ? await slotView(third) : null,
    champion: champion ? team(champion) : null,
    thirdWinner: thirdWinner ? team(thirdWinner) : null,
    started: matches.some((m) => !['scheduled', 'cancelled'].includes(m.status)),
  };
}

export const latestBracket = (knex, eventId) => knex('brackets').where({ event_id: eventId }).orderBy('id', 'desc').first();
