// Live actions over Socket.IO. Each one: validate (Zod), check role, run inside withMatchLock(),
// ack the caller, then broadcast after the commit.
import * as S from '../http/schemas.js';
import { AppError, toPublicError } from '../http/errors.js';
import { withMatchLock, AlreadyApplied } from '../db/tx.js';
import * as scoring from '../services/scoring.js';
import * as matches from '../services/matches.js';
import { broadcastMatch, sendLeaderboardChanged, sendBracket } from './bus.js';
import { syncForMatch } from '../services/bracketSync.js';
import { reschedule } from '../services/timer.js';
import { getKnex } from '../db/knex.js';
import { bool } from '../db/dialect.js';

const ACTIONS = {
  'score:set': { schema: S.ScoreSet, roles: ['referee', 'admin'], run: scoring.applySet },
  'score:add': { schema: S.ScoreAdd, roles: ['referee', 'admin'], run: scoring.applyAdd },
  'score:undo': { schema: S.ScoreUndo, roles: ['referee', 'admin'], run: scoring.applyUndo },
  'score:correct': { schema: S.ScoreCorrect, roles: ['admin', 'runner'], run: scoring.applyCorrect },
  'ko:call': { schema: S.KoCall, roles: ['referee', 'admin'], run: scoring.applyKoCall },
  'ko:confirm': { schema: S.Plain, roles: ['admin', 'runner'], run: matches.koConfirm },
  'ko:reject': { schema: S.Plain, roles: ['admin', 'runner'], run: matches.koReject },
  'timer:start': { schema: S.Plain, roles: ['operator', 'admin', 'runner'], run: matches.timerStart },
  'timer:pause': { schema: S.Plain, roles: ['operator', 'admin', 'runner'], run: matches.timerPause },
  'timer:reset': { schema: S.Plain, roles: ['operator', 'admin', 'runner'], run: matches.timerReset },
  'timer:adjust': { schema: S.TimerAdjust, roles: ['operator', 'admin', 'runner'], run: matches.timerAdjust },
  'match:show': { schema: S.Plain, roles: ['operator', 'admin', 'runner'], run: matches.show },
  'match:hide': { schema: S.Plain, roles: ['operator', 'admin', 'runner'], run: matches.hide },
  'match:clear': { schema: S.Plain, roles: ['operator', 'admin', 'runner'], run: matches.clear },
  'match:end': { schema: S.Plain, roles: ['operator', 'admin', 'runner'], run: matches.end },
  'match:finish': { schema: S.Finish, roles: ['operator', 'admin', 'runner'], run: matches.finish },
  'match:pickWinner': { schema: S.PickWinner, roles: ['admin', 'runner'], run: matches.pickWinner },
  'match:cancel': { schema: S.Plain, roles: ['admin'], run: matches.cancel },
  'match:quickResult': { schema: S.QuickResult, roles: ['admin'], run: matches.quickResult },
  'match:abort': { schema: S.Plain, roles: ['admin', 'operator', 'runner'], run: matches.abort },
  'match:reopen': { schema: S.Plain, roles: ['admin', 'runner'], run: matches.reopen },
};

export function registerActions(socket, { allow }) {
  for (const [name, def] of Object.entries(ACTIONS)) {
    socket.on(name, async (msg, ack) => {
      if (typeof ack !== 'function') ack = () => {};
      const locale = socket.data.actor?.locale ?? 'ar';
      try {
        if (!allow()) throw new AppError('RATE_LIMITED');
        const actor = socket.data.actor;
        if (!actor || actor.role === 'public') throw new AppError('UNAUTHENTICATED');
        // A referee with the run permission acts as 'runner' for the fight-running actions only;
        // scoring stays tied to their own referee card.
        let asRunner = false;
        if (!def.roles.includes(actor.role) && actor.role === 'referee' && def.roles.includes('runner')) {
          // Read the permission now, so switching it off in Admin takes effect at once.
          const row = await getKnex()('staff').where({ id: actor.id }).first('can_run', 'is_active');
          asRunner = !!row && bool(row.is_active) && bool(row.can_run);
        }
        if (!def.roles.includes(actor.role) && !asRunner) throw new AppError('FORBIDDEN');
        const who = asRunner ? { ...actor, role: 'runner' } : actor;
        const input = def.schema.parse(msg);
        const { match, event } = await withMatchLock(input.matchId, input.actionId, who, (trx, m) => def.run(trx, m, who, input));
        ack({ ok: true, version: match.version, match });
        reschedule(match);
        await broadcastMatch(match, { screenChanged: !!event.screenChanged });
        if (name === 'match:reopen' || name === 'match:quickResult') await sendLeaderboardChanged(match.eventId); // its result left the board
        if (BRACKET_ACTIONS.has(name) && (await syncForMatch(match.id))) sendBracket(match.eventId);
      } catch (err) {
        if (err instanceof AlreadyApplied) return ack({ ok: true, repeated: true });
        ack({ ok: false, error: toPublicError(err, locale) });
      }
    });
  }
}

// Results that move teams along the finals bracket.
const BRACKET_ACTIONS = new Set(['match:finish', 'match:pickWinner', 'ko:confirm', 'match:reopen', 'match:cancel', 'match:quickResult']);

export const ACTION_NAMES = Object.keys(ACTIONS);
