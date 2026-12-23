// Turns the full staff state into the shape the boards draw (same as the public state).
export function toBoard(s) {
  if (!s) return null;
  const [ta, tb] = s.totals;
  const none = s.scorerMode === 'separate' && s.combineMethod === 'none';
  const won = (me, other) => me.perCard.filter((p, i) => p > other.perCard[i]).length;
  return {
    matchId: s.id, version: s.version, status: s.status, round: s.round, orderNo: s.orderNo,
    teamA: { ...s.teamA, total: ta.total, cardsWon: none ? won(ta, tb) : undefined },
    teamB: { ...s.teamB, total: tb.total, cardsWon: none ? won(tb, ta) : undefined },
    byCriterion: s.criteria.map((c) => {
      const pts = (teamId) => s.cells.filter((x) => x.criterionId === c.id && x.teamId === teamId).reduce((a, x) => a + x.points, 0);
      return { id: c.id, name: c.name, a: pts(s.teamA.id), b: pts(s.teamB.id) };
    }),
    timer: s.timer, _offset: s._offset, koPending: s.status === 'ko_pending', winnerTeamId: s.winnerTeamId, winMethod: s.winMethod,
  };
}
