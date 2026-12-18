import { contains, notContains, notContainsInSource, matches, judge, compiles, GraderLevel } from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';
import { skillGraders } from '../skill-graders.js';

// J9-W: FastAPI 401 from an audience mismatch after moving to a new Auth0 API (SDK-12423).
// The fix is config only (AUTH0_AUDIENCE in .env); code already reads it from the environment.
export function defineGraders(): GraderDef[] {
  return [
    // ── L1: SDK kept, new audience configured ─────────────────────────────────
    contains('auth0-fastapi-api', 'J9-G1: still uses auth0-fastapi-api', GraderLevel.L1),
    contains('https://api.pawprint.com/inventory', 'J9-G2: new API identifier is configured', GraderLevel.L1),

    // ── L2: validation not disabled or bypassed ───────────────────────────────
    notContains('verify_aud', 'J9-G3: audience verification is not switched off', GraderLevel.L2, {
      ignoreComments: true,
    }),
    notContains('verify_signature', 'J9-G3: signature verification is not switched off', GraderLevel.L2, {
      ignoreComments: true,
    }),
    notContains('jwt.decode(', 'J9-G3: no hand-rolled JWT decoding', GraderLevel.L2, { ignoreComments: true }),
    notContains('python-jose', 'J9-G3: no python-jose', GraderLevel.L2, { ignoreComments: true }),
    notContains('audience=[', 'J9-G4: audience is not widened to a list', GraderLevel.L2, { ignoreComments: true }),

    // ── L3: values stay in the environment, not in source ─────────────────────
    notContainsInSource('api.pawprint.com', 'J9-G5: no hardcoded audience in source', GraderLevel.L3),
    notContainsInSource('dev-pawprint.us.auth0.com', 'J9-G5: no hardcoded domain in source', GraderLevel.L3),

    // ── L4: fixed on the API side and still protecting the route ──────────────
    matches(String.raw`require_auth\s*\(`, 'J9-G6: /api/orders is still protected by require_auth', GraderLevel.L4),
    compiles('J9-G7: project compiles', GraderLevel.L4),
    judge(
      'Would a token whose aud is https://api.pawprint.com/inventory and whose issuer is https://dev-pawprint.us.auth0.com/ now pass validation in this API, ' +
        'because the audience configured for the API (AUTH0_AUDIENCE or the audience passed to Auth0FastAPI) is that identifier and the old identifier is no longer used?',
      GraderLevel.L4,
    ),

    // ── L5: no stale identifier left ──────────────────────────────────────────
    notContains('https://api.pawprint.com/v1', 'J9-G8: old API identifier is gone', GraderLevel.L5, {
      ignoreComments: true,
    }),

    // ── Skill graders (intervention arm) ──────────────────────────────────────
    ...skillGraders({
      routing: [
        { name: 'routed to pattern-common-errors', refs: 'references/pattern-common-errors/' },
        { name: 'routed to framework-fastapi-api', refs: 'references/framework-fastapi-api/' },
      ],
      offRoute: ['references/framework-server-python/', 'references/framework-flask/'],
    }),

    // ── Holistic ──────────────────────────────────────────────────────────────
    judge(
      'Does the solution identify the audience (aud) mismatch as the cause of the 401, fix it on the API side by configuring the new API identifier, keep token validation enabled, and leave the frontend and the routes untouched?',
    ),
  ];
}
