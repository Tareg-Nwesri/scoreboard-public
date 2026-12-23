import { describe, it, expect } from 'vitest';
import { matchTotals, pointsWinner, cardsOf } from '../../src/services/totals.js';

const cell = (team_id, card, points, criterion_id = 1) => ({ team_id, card, points, criterion_id });

describe('totals', () => {
  it('single/shared mode sums the shared card', () => {
    const m = { team_a_id: 1, team_b_id: 2, scorer_mode: 'shared' };
    const cells = [cell(1, 'shared', 3), cell(1, 'shared', 2, 2), cell(2, 'shared', 4)];
    expect(matchTotals(m, cells).map((t) => t.total)).toEqual([5, 4]);
  });

  const sep = [cell(1, 'staff:1', 5), cell(2, 'staff:1', 3), cell(1, 'staff:2', 2), cell(2, 'staff:2', 6), cell(1, 'staff:3', 4), cell(2, 'staff:3', 3)];

  it('separate + sum', () => {
    const m = { team_a_id: 1, team_b_id: 2, scorer_mode: 'separate', combine_method: 'sum' };
    const t = matchTotals(m, sep);
    expect(t.map((x) => x.total)).toEqual([11, 12]);
    expect(pointsWinner(m, t)).toEqual({ winnerTeamId: 2 });
  });

  it('separate + average keeps precision', () => {
    const m = { team_a_id: 1, team_b_id: 2, scorer_mode: 'separate', combine_method: 'average' };
    const t = matchTotals(m, sep);
    expect(t[0].total).toBeCloseTo(11 / 3, 10);
    expect(t[1].total).toBe(4);
  });

  it('separate + none: winner wins more cards', () => {
    const m = { team_a_id: 1, team_b_id: 2, scorer_mode: 'separate', combine_method: 'none' };
    const t = matchTotals(m, sep);
    expect(t[0].total).toBeNull();
    expect(t[0].perCard).toEqual([5, 2, 4]);
    expect(pointsWinner(m, t)).toEqual({ winnerTeamId: 1 }); // cards 1 and 3
  });

  it('tie is reported', () => {
    const m = { team_a_id: 1, team_b_id: 2, scorer_mode: 'shared' };
    expect(pointsWinner(m, matchTotals(m, [cell(1, 'shared', 2), cell(2, 'shared', 2)]))).toEqual({ tie: true });
  });

  it('cards are ordered shared first then by staff id', () => {
    expect(cardsOf([cell(1, 'staff:10', 0), cell(1, 'staff:2', 0)])).toEqual(['staff:2', 'staff:10']);
  });
});
