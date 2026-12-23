// Totals are never stored: they are worked out from score_cells every time.
const sum = (a) => a.reduce((x, y) => x + y, 0);

export function cardTotal(cells, card, teamId) {
  return sum(cells.filter((c) => c.card === card && c.team_id === teamId).map((c) => c.points));
}

export function cardsOf(cells) {
  return [...new Set(cells.map((c) => c.card))].sort((a, b) =>
    a === 'shared' ? -1 : b === 'shared' ? 1 : Number(a.split(':')[1]) - Number(b.split(':')[1]));
}

// Returns [{ teamId, total, perCard? }] for team A then team B.
export function matchTotals(match, cells, cards = cardsOf(cells)) {
  const teams = [match.team_a_id, match.team_b_id];
  if (match.scorer_mode !== 'separate') {
    return teams.map((t) => ({ teamId: t, total: cardTotal(cells, 'shared', t) }));
  }
  return teams.map((t) => {
    const perCard = cards.map((card) => cardTotal(cells, card, t));
    switch (match.combine_method) {
      case 'average':
        return { teamId: t, total: perCard.length ? sum(perCard) / perCard.length : 0, perCard };
      case 'none':
        return { teamId: t, total: null, perCard };
      default:
        return { teamId: t, total: sum(perCard), perCard };
    }
  });
}

// Winner on points. Returns { winnerTeamId } or { tie: true }.
export function pointsWinner(match, totals) {
  const [a, b] = totals;
  let scoreA, scoreB;
  if (match.scorer_mode === 'separate' && match.combine_method === 'none') {
    // More cards won wins, like a judges' decision in combat sports.
    scoreA = 0;
    scoreB = 0;
    a.perCard.forEach((pa, i) => {
      if (pa > b.perCard[i]) scoreA++;
      else if (b.perCard[i] > pa) scoreB++;
    });
  } else {
    scoreA = a.total;
    scoreB = b.total;
  }
  if (scoreA === scoreB) return { tie: true };
  return { winnerTeamId: scoreA > scoreB ? a.teamId : b.teamId };
}
