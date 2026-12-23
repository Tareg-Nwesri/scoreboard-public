// Zod schemas for every REST body and socket payload.
import { z } from 'zod';

const id = z.number().int().positive();
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const actionId = z.string().uuid();

export const Login = z.object({ username: z.string().min(1).max(40), password: z.string().min(1).max(200) });
export const LinkAuth = z.object({ secret: z.string().min(20).max(100) });
export const PasswordChange = z.object({ current: z.string().min(1), next: z.string().min(8).max(200) });

export const Theme = z.object({ teamA: color, teamB: color, centre: color }).partial();

export const EventCreate = z.object({
  name: z.string().trim().min(1).max(120),
  slug: z.string().regex(/^[a-z0-9-]{2,40}$/).refine((v) => v !== 'current', 'reserved'), // "current" = the on-air event
  language: z.enum(['ar', 'en']).default('ar'),
  digits: z.enum(['latin', 'arabic']).default('latin'),
  pointsMode: z.enum(['criteria', 'counter']).default('criteria'),
  scorerMode: z.enum(['single', 'shared', 'separate']).default('single'),
  combineMethod: z.enum(['sum', 'average', 'none']).default('sum'),
  showLiveScores: z.boolean().default(true),
  showViewerCount: z.boolean().default(false),
  timerDefaultMs: z.number().int().min(10_000).max(3_600_000).default(180_000),
  theme: Theme.nullable().optional(),
  logoPath: z.string().max(200).nullable().optional(),
});
export const EventUpdate = EventCreate.partial().extend({
  overlayLayout: z.enum(['full', 'bar', 'hidden']).optional(),
  fullView: z.enum(['auto', 'match', 'leaderboard', 'off']).optional(),
});

export const TeamInput = z.object({
  name: z.string().trim().min(1).max(60),
  shortName: z.string().trim().min(1).max(6),
  color,
  logoPath: z.string().max(200).nullable().optional(),
  sortOrder: z.number().int().default(0),
});

export const CriterionInput = z
  .object({
    name: z.string().trim().min(1).max(40),
    minPoints: z.number().int().min(0).max(1000).default(0),
    maxPoints: z.number().int().min(1).max(1000),
    sortOrder: z.number().int().default(0),
    // Left out on an update = keep the buttons as they are.
    quickAdds: z.array(z.object({
      label: z.string().trim().max(24).default(''),
      points: z.number().int().min(-1000).max(1000).refine((n) => n !== 0),
    })).max(6).optional(),
  })
  .refine((c) => c.minPoints < c.maxPoints, { path: ['maxPoints'] });

export const DrawPool = z.object({ teamIds: z.array(id).min(2).max(200) });
export const DrawSave = z.object({ roundLabel: z.string().trim().max(40).nullable().optional() });

export const StaffInput = z.object({
  name: z.string().trim().min(1).max(60),
  role: z.enum(['referee', 'operator']).default('referee'),
  isHead: z.boolean().default(false),
  canRun: z.boolean().default(false),
  locale: z.enum(['ar', 'en']).default('ar'),
});
export const StaffUpdate = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  isHead: z.boolean().optional(),
  canRun: z.boolean().optional(),
  isActive: z.boolean().optional(),
  locale: z.enum(['ar', 'en']).optional(),
});

export const MatchCreate = z.object({
  teamAId: id,
  teamBId: id,
  roundLabel: z.string().trim().max(40).nullable().optional(),
  orderNo: z.number().int().positive().optional(),
  scorerMode: z.enum(['single', 'shared', 'separate']).optional(),
  combineMethod: z.enum(['sum', 'average', 'none']).optional(),
  timerLengthMs: z.number().int().min(10_000).max(3_600_000).optional(),
  headRefereeId: id.nullable().optional(),
}).refine((m) => m.teamAId !== m.teamBId, { path: ['teamBId'] });
export const MatchUpdate = z.object({
  teamAId: id.optional(),
  teamBId: id.optional(),
  roundLabel: z.string().trim().max(40).nullable().optional(),
  orderNo: z.number().int().positive().optional(),
  scorerMode: z.enum(['single', 'shared', 'separate']).optional(),
  combineMethod: z.enum(['sum', 'average', 'none']).optional(),
  timerLengthMs: z.number().int().min(10_000).max(3_600_000).optional(),
  headRefereeId: id.nullable().optional(),
});

// Socket payloads
const base = { actionId, matchId: id };
export const ScoreSet = z.object({ ...base, teamId: id, criterionId: id.nullable().optional(), points: z.number().int().min(0).max(100000), card: z.string().max(20).optional() });
export const ScoreAdd = z.object({ ...base, teamId: id, criterionId: id.nullable().optional(), delta: z.number().int().min(-10).max(10).refine((d) => d !== 0), card: z.string().max(20).optional() });
export const ScoreUndo = z.object({ ...base, eventId: id.optional() });
export const ScoreCorrect = z.object({ ...base, teamId: id, criterionId: id.nullable().optional(), card: z.string().max(20), points: z.number().int().min(0).max(100000), reason: z.string().trim().min(2).max(200) });
export const KoCall = z.object({ ...base, teamId: id });
export const Plain = z.object(base);
export const TimerAdjust = z.object({ ...base, deltaMs: z.number().int().min(-600_000).max(600_000) });
export const Finish = z.object({ ...base, force: z.boolean().optional() });
export const PickWinner = z.object({ ...base, teamId: id.nullable() });
export const QuickResult = z.object({ ...base, pointsA: z.number().min(0).max(100000), pointsB: z.number().min(0).max(100000), winnerTeamId: id.nullable() });
export const Join = z.object({
  room: z.string().max(60),
  client: z.enum(['viewer', 'overlay', 'embed', 'staff']).optional(),
  viewerId: z.string().max(64).optional(),
});
export const Sync = z.object({ matchId: id, version: z.number().int().min(0).optional() });
export const ScoreAdjustment = z.object({
  teamId: z.number().int().positive(),
  points: z.number().min(-10000).max(10000).optional(),
  setTotal: z.number().min(-10000).max(100000).optional(),
  note: z.string().trim().max(80).nullable().optional(),
}).refine((b) => (b.points == null) !== (b.setTotal == null), { message: 'points or setTotal' });
export const LeaderboardReset = z.object({ dayId: z.number().int().positive().optional(), label: z.string().trim().max(60).nullable().optional() });
export const TeamImport = z.object({
  dryRun: z.boolean().default(true),
  includeInactive: z.boolean().default(false),
  rows: z.array(z.object({
    line: z.number().int().optional(),
    name: z.string().max(200).nullable().optional(),
    slug: z.string().max(200).nullable().optional(),
    status: z.string().max(40).nullable().optional(),
    keyFromName: z.boolean().optional(),
  }).passthrough()).min(1).max(500),
});

export const OnAir = z.object({ eventId: z.number().int().positive().nullable() });

export const Bracket = z.object({ name: z.string().trim().max(80).nullable().optional(), teamIds: z.array(z.number().int().positive()).min(2).max(32), thirdPlace: z.boolean().default(false) });
