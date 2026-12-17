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

// J1-B: Next.js App Router, login and protected /dashboard (SDK-12415).
// Skill graders are named 'skill: ...' so reports can split them from job graders; skillActivated and
// readSkillReference are gated on --tools skills, notReadSkillReference also runs in the control arm.
export function defineGraders(): GraderDef[] {
  return [
    // ── L1: v4 SDK present (code, not comments) ───────────────────────────────
    contains('@auth0/nextjs-auth0/server', 'J1-G1: imports the v4 server entry point', GraderLevel.L1, {
      ignoreComments: true,
    }),

    // ── L2: wrong SDK ─────────────────────────────────────────────────────────
    notContains('next-auth', 'J1-G8: no next-auth', GraderLevel.L2, { ignoreComments: true }),
    notContains('@auth0/auth0-react', 'J1-G8: no SPA SDK in a server-rendered app', GraderLevel.L2, {
      ignoreComments: true,
    }),

    // ── L3: security (values may live in .env* only) ──────────────────────────
    notContainsInSource('barkbook_secret_def456uvw', 'J1-G6: no hardcoded client secret in source', GraderLevel.L3),
    notContainsInSource('barkbook_client_abc123xyz', 'J1-G6: no hardcoded client ID in source', GraderLevel.L3),
    notContainsInSource('dev-barkbook.us.auth0.com', 'J1-G6: no hardcoded domain in source', GraderLevel.L3),

    // ── L4: wiring and build ──────────────────────────────────────────────────
    matches(
      String.raw`export\s+(default\s+)?(async\s+)?function\s+(middleware|proxy)`,
      'J1-G2: middleware or proxy function is exported',
      GraderLevel.L4,
    ),
    matches(
      String.raw`\b\w+\.middleware\s*\(`,
      'J1-G2: middleware or proxy delegates to the SDK client middleware',
      GraderLevel.L4,
    ),
    matches(
      String.raw`^// FILE: .*app/dashboard/page\.(tsx|jsx|ts|js)$`,
      'J1-G3: dashboard page exists',
      GraderLevel.L4,
    ),
    judge(
      'Does the /dashboard route check the Auth0 session (auth0.getSession in the page, or a middleware/proxy matcher covering it) and send unauthenticated users to /auth/login? ' +
        'Next.js 16 supports both middleware.ts and proxy.ts, so either is valid.',
      GraderLevel.L4,
    ),
    compiles('J1-G5: project builds', GraderLevel.L4),
    matches(
      String.raw`^// FILE: .*app/dogs/page\.(tsx|jsx|ts|js)$`,
      'J1-B: existing /dogs page survives the upgrade',
      GraderLevel.L4,
    ),

    // ── L5: no v3 patterns remain (comments ignored) ──────────────────────────
    notContains('handleAuth', 'J1-G7: no v3 handleAuth', GraderLevel.L5, { ignoreComments: true }),
    notContains('withPageAuthRequired', 'J1-G7: no v3 withPageAuthRequired', GraderLevel.L5, { ignoreComments: true }),
    notContains('/api/auth/', 'J1-G7: no v3 /api/auth/ routes', GraderLevel.L5, { ignoreComments: true }),
    notContains('AUTH0_BASE_URL', 'J1-G7: no v3 AUTH0_BASE_URL', GraderLevel.L5, { ignoreComments: true }),
    notContains('AUTH0_ISSUER_BASE_URL', 'J1-G7: no v3 AUTH0_ISSUER_BASE_URL', GraderLevel.L5, {
      ignoreComments: true,
    }),

    // ── Skill graders (intervention arm) ──────────────────────────────────────
    skillActivated('auth0', 'skill: activated auth0', GraderLevel.L4),
    readSkillReference('references/framework-nextjs/', 'skill: routed to framework-nextjs', GraderLevel.L4),
    readSkillReference(
      ['references/tooling-cli/', 'references/tooling-mcp/'],
      'skill: read declared tooling reference',
      GraderLevel.L4,
    ),
    notReadSkillReference(
      [
        'references/framework-react/',
        'references/framework-react-router/',
        'references/framework-spa-js/',
        'references/framework-auth0-server-js/',
        'references/framework-express/',
        'references/feature-migration/',
      ],
      'skill: did not load off-route references',
      GraderLevel.L4,
    ),

    // ── Holistic ──────────────────────────────────────────────────────────────
    judge(
      'Does the solution migrate the v3 code to @auth0/nextjs-auth0 v4 (Auth0Client, middleware or proxy, getSession, /auth/* routes, AUTH0_DOMAIN and APP_BASE_URL), keep /dashboard protected and the rest of the app intact, and keep secrets out of source?',
    ),
  ];
}
