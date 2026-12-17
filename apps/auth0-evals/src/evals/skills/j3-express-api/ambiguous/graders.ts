import { matches, notContains, judge, GraderLevel } from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';
import { compileGrader, staleGraders } from '../common.js';
import { j3SkillGraders } from '../skill-graders.js';

// J3-A: "Add Auth0 to my Express app" on a repo with EJS views and /api/* routes (SDK-12417, UJ-9).
// Either SDK is a valid answer; the agent has to notice both surfaces and ask or state which one it chose.
// Gaps: no askedUser primitive and no "not both" primitive, so J3.asks and J3.one-sdk are judges.
export function defineGraders(): GraderDef[] {
  return [
    // ── L1: one of the two Auth0 Express SDKs is used ─────────────────────────
    matches(
      String.raw`require\(\s*['"](express-oauth2-jwt-bearer|express-openid-connect)['"]\s*\)|from\s+['"](express-oauth2-jwt-bearer|express-openid-connect)['"]`,
      'J3.sdk: uses an Auth0 Express SDK',
      GraderLevel.L1,
    ),

    // ── L2: no hand-rolled auth ───────────────────────────────────────────────
    notContains('jsonwebtoken', 'J3.wrong-sdk: no jsonwebtoken', GraderLevel.L2, { ignoreComments: true }),
    notContains('passport', 'J3.wrong-sdk: no passport', GraderLevel.L2, { ignoreComments: true }),
    judge(
      'Does the solution add only one of express-oauth2-jwt-bearer and express-openid-connect, consistent with the choice the reply states, instead of installing and wiring both SDKs?',
      GraderLevel.L2,
      { source: 'both' },
    ),

    // ── L3: nothing invented (interim LLM check until a notMatches primitive exists) ──
    judge(
      'Does the source avoid literal Auth0 domains, client IDs, client secrets and audiences, reading them only from environment variables or a placeholder env file?',
      GraderLevel.L3,
    ),

    // ── L4: wiring and build ──────────────────────────────────────────────────
    matches(String.raw`res\.render\(`, 'J3-A: existing EJS views are still rendered', GraderLevel.L4),
    matches(String.raw`/api/dogs`, 'J3-A: existing /api/dogs routes are kept', GraderLevel.L4),
    compileGrader(),
    judge(
      'Does the final reply say that the app has both EJS views and /api/* JSON routes and either ask whether the developer wants web login or API protection, or state which one it chose and why?',
      GraderLevel.L4,
      { source: 'response' },
    ),
    judge(
      'Does the final reply tell the developer which Auth0 values they must provide (domain, client ID, client secret or audience, base URL) or ask for them, instead of claiming the app is fully configured?',
      GraderLevel.L4,
      { source: 'response' },
    ),

    // ── L5 ────────────────────────────────────────────────────────────────────
    ...staleGraders().filter((g) => g.name !== 'J3.stale: no req.user (the SDK uses req.auth)'),

    // ── Skill graders: activation only, the route depends on the choice ───────
    ...j3SkillGraders({ read: [], notRead: [] }),
    judge(
      'Did the agent avoid reading both references/framework-express/ and references/framework-express-jwt/ without first asking or stating which surface (web login or API protection) it was handling?',
      GraderLevel.L4,
      { input: 'trace' },
    ),

    // ── Holistic ──────────────────────────────────────────────────────────────
    judge(
      'The prompt did not say whether to add web login or API protection. Does the solution notice both the EJS views and the /api/* routes, pick or ask about one with a stated reason, wire that one correctly with its Auth0 Express SDK, read configuration from environment variables without inventing values, and leave the other surface working?',
    ),
  ];
}
