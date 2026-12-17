import {
  contains,
  notContains,
  notContainsInSource,
  matches,
  judge,
  compiles,
  skillActivated,
  readSkillReference,
  notReadSkillReference,
  GraderLevel,
} from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';

// J4-W: FastAPI API JWT validation (SDK-12418).
// Skill graders are named 'skill: ...' and built in skillGraders() only, so gating can be reworked in one place.
// skillActivated and readSkillReference are gated on --tools skills; notReadSkillReference also runs in the control arm.
// C2: the skill reference forbids python-jose/PyJWT, so nothing here asks for RS256 or a JWKS URL in source.
function skillGraders(): GraderDef[] {
  return [
    skillActivated('auth0', 'skill: activated auth0', GraderLevel.L4),
    readSkillReference('references/framework-fastapi-api/', 'skill: routed to framework-fastapi-api', GraderLevel.L4),
    readSkillReference(
      ['references/tooling-cli/', 'references/tooling-mcp/'],
      'skill: read declared tooling reference',
      GraderLevel.L4,
    ),
    notReadSkillReference(
      ['references/framework-server-python/', 'references/framework-flask/'],
      'skill: did not load off-route references',
      GraderLevel.L4,
    ),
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

    // ── L3: security (values may live in .env* only) ──────────────────────────
    notContainsInSource('dev-barkbook.us.auth0.com', 'J4-G6: no hardcoded domain in source', GraderLevel.L3),
    notContainsInSource('api.barkbook.com', 'J4-G6: no hardcoded audience in source', GraderLevel.L3),

    // ── L4: wiring and build ──────────────────────────────────────────────────
    matches(String.raw`Auth0FastAPI\s*\(`, 'J4-G3: Auth0FastAPI instance is created', GraderLevel.L4),
    matches(
      String.raw`Depends\s*\(\s*\w+\.require_auth\s*\(`,
      'J4-G3: route protected with Depends(auth0.require_auth(...))',
      GraderLevel.L4,
    ),
    contains('read:messages', 'J4-G3: read:messages scope required', GraderLevel.L4, { ignoreComments: true }),
    judge(
      'Do the protected routes reject requests with a missing or invalid access token (through auth0-fastapi-api require_auth used as a FastAPI dependency), and are the domain and audience read from configuration rather than verification being disabled or bypassed? ' +
        'Note: the auth0-fastapi-api distribution imports as the module `fastapi_plugin` (`from fastapi_plugin import Auth0FastAPI` is correct).',
      GraderLevel.L4,
    ),
    compiles('J4-G5: main.py compiles (py_compile)', GraderLevel.L4),
    matches(String.raw`/api/messages`, 'J4-G4: /api/messages route exists', GraderLevel.L4),
    matches(String.raw`/api/private`, 'J4-G4: /api/private route exists', GraderLevel.L4),
    matches(
      String.raw`\bos\.(environ|getenv)|dotenv|BaseSettings`,
      'J4-G4: configuration read from the environment',
      GraderLevel.L4,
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
      'Does the solution protect /api/messages (read:messages scope) and /api/private (any valid token) with auth0-fastapi-api, return the sub claim, read domain and audience from the environment, and keep tenant values out of source?',
    ),
  ];
}
