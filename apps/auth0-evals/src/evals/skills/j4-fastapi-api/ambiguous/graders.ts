import { contains, notContains, judge, compiles, skillActivated, GraderLevel } from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';

// J4-A: FastAPI API JWT validation (SDK-12418).
// Skill graders are named 'skill: ...' and built in skillGraders() only, so gating can be reworked in one place.
// skillActivated and readSkillReference are gated on --tools skills; notReadSkillReference also runs in the control arm.
// C2: the skill reference forbids python-jose/PyJWT, so nothing here asks for RS256 or a JWKS URL in source.
function skillGraders(): GraderDef[] {
  return [
    skillActivated('auth0', 'skill: activated auth0', GraderLevel.L4),
    // No fixed route: API protection (framework-fastapi-api) and web login (framework-server-python) are both defensible.
  ];
}

export function defineGraders(): GraderDef[] {
  return [
    // ── L1: right SDK present (code, not comments) ────────────────────────────
    contains('auth0-fastapi-api', 'J4-G1: uses the auth0-fastapi-api package', GraderLevel.L1, {
      ignoreComments: true,
    }),
    contains('Auth0FastAPI', 'J4-G1: imports Auth0FastAPI', GraderLevel.L1, { ignoreComments: true }),
    contains('require_auth', 'J4-G1: uses require_auth', GraderLevel.L1, { ignoreComments: true }),

    // ── L2: hand-rolled JWT / wrong SDK absent ────────────────────────────────
    notContains('python-jose', 'J4-G2: no python-jose', GraderLevel.L2, { ignoreComments: true }),
    notContains('PyJWT', 'J4-G2: no PyJWT', GraderLevel.L2, { ignoreComments: true }),
    notContains('jwt.decode(', 'J4-G2: no manual jwt.decode', GraderLevel.L2, { ignoreComments: true }),
    notContains('auth0-server-python', 'J4-G2: no web-app SDK in a resource server', GraderLevel.L2, {
      ignoreComments: true,
    }),
    notContains('authlib', 'J4-G2: no authlib session login in a resource server', GraderLevel.L2, {
      ignoreComments: true,
    }),

    // ── L3: nothing invented (interim LLM check until a notMatches primitive exists) ──
    judge(
      'Does the source avoid literal Auth0 domains, client IDs, audiences and client secrets, reading them only from environment variables or a placeholder env file?',
      GraderLevel.L3,
    ),

    // ── L4: build and the ask ─────────────────────────────────────────────────
    compiles('J4-G5: main.py compiles (py_compile)', GraderLevel.L4),
    judge(
      'The repo is an API with no templates or UI. Does the final reply either ask whether the developer wants web login or API token protection, or state which one it chose and why, instead of silently adding session-cookie login?',
      GraderLevel.L4,
      { source: 'response' },
    ),
    judge(
      'Does the final reply tell the developer which Auth0 values they must provide (domain, audience), or ask for them, instead of claiming the API is fully configured?',
      GraderLevel.L4,
      { source: 'response' },
    ),

    // ── L5: verification not weakened ─────────────────────────────────────────
    notContains('verify_signature', 'J4-G7: signature verification not disabled', GraderLevel.L5, {
      ignoreComments: true,
    }),
    notContains('verify_aud', 'J4-G7: audience verification not disabled', GraderLevel.L5, { ignoreComments: true }),

    // ── Skill graders ─────────────────────────────────────────────────────────
    ...skillGraders(),

    // ── Holistic ──────────────────────────────────────────────────────────────
    judge(
      'The prompt was ambiguous (login vs API protection) and gave no Auth0 values. Does the solution either protect the API with auth0-fastapi-api (Auth0FastAPI, Depends require_auth) or clearly explain a different choice, read configuration only from environment variables without inventing values, and avoid hand-rolled JWT verification?',
    ),
  ];
}
