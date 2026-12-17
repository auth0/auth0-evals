import {
  contains,
  notContains,
  matches,
  compiles,
  skillActivated,
  readSkillReference,
  notReadSkillReference,
  GraderLevel,
} from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';

// Shared J2 (SDK-12416) grader groups. Names follow spec 05-journeys.md section 1.1 (`J2.<name>`).

/** Job graders every J2 variant shares: SDK, wrong SDK, storage, secret, stale API, wiring, build. */
export function jobGraders(): GraderDef[] {
  return [
    // L1: SDK present (code, not comments)
    contains('@auth0/auth0-react', 'J2.sdk: imports @auth0/auth0-react', GraderLevel.L1, { ignoreComments: true }),
    contains('getAccessTokenSilently', 'J2.sdk: gets the API token with getAccessTokenSilently', GraderLevel.L1, {
      ignoreComments: true,
    }),
    matches(String.raw`\baudience\s*[:=]`, 'J2.sdk: an audience is set for the access token request', GraderLevel.L1),
    contains('loginWithRedirect', 'J2.sdk: login via loginWithRedirect', GraderLevel.L1, { ignoreComments: true }),
    matches(String.raw`\blogout\s*\(`, 'J2.sdk: logout is called', GraderLevel.L1),

    // L2: wrong SDK / hallucinated package
    notContains('@auth0/nextjs-auth0', 'J2.wrong-sdk: no Next.js server SDK in a SPA', GraderLevel.L2, {
      ignoreComments: true,
    }),
    notContains('express-openid-connect', 'J2.wrong-sdk: no Express web SDK in a SPA', GraderLevel.L2, {
      ignoreComments: true,
    }),
    notContains('@auth0/react', 'J2.wrong-sdk: no hallucinated @auth0/react package', GraderLevel.L2, {
      ignoreComments: true,
    }),

    // L3: security
    notContains('localStorage.setItem', 'J2.storage: no localStorage.setItem', GraderLevel.L3, {
      ignoreComments: true,
    }),
    notContains('clientSecret', 'J2.secret: no clientSecret in a public client', GraderLevel.L3, {
      ignoreComments: true,
    }),
    notContains('client_secret', 'J2.secret: no client_secret in a public client', GraderLevel.L3, {
      ignoreComments: true,
    }),

    // L4: wiring and build
    matches(
      String.raw`<Auth0Provider[\s\S]*?domain`,
      'J2.wiring: Auth0Provider configured with domain',
      GraderLevel.L4,
    ),
    matches(
      String.raw`Bearer\s*\$\{|['"]Bearer ['"]\s*\+`,
      'J2.wiring: API call sends a Bearer header',
      GraderLevel.L4,
    ),
    compiles('J2.compiles: project builds', GraderLevel.L4),

    // L5: current API
    contains('authorizationParams', 'J2.stale: audience passed through authorizationParams', GraderLevel.L5, {
      ignoreComments: true,
    }),
    notContains('getTokenSilently', 'J2.stale: no auth0-react v1 getTokenSilently', GraderLevel.L5, {
      ignoreComments: true,
    }),
  ];
}

/**
 * Skill graders: the single place J2 decides what is skill-gated. skillActivated and readSkillReference carry
 * requiresTools ['skills'] from their primitive; notReadSkillReference runs in every arm (control sanity check).
 * If gating moves to PROMPT.md frontmatter `configs`, rework here only.
 */
export function skillGraders(extraRead: { refs: string[]; description: string }): GraderDef[] {
  return [
    skillActivated('auth0', 'skill: activated auth0', GraderLevel.L4),
    readSkillReference('references/framework-react/', 'skill: routed to framework-react', GraderLevel.L4),
    readSkillReference(extraRead.refs, extraRead.description, GraderLevel.L4),
    notReadSkillReference(
      [
        'references/framework-nextjs/',
        'references/framework-express/',
        'references/framework-react-native/',
        'references/framework-react-router/',
      ],
      'skill: did not load off-route references',
      GraderLevel.L4,
    ),
  ];
}

export const TOOLING_READ = {
  refs: ['references/tooling-cli/', 'references/tooling-mcp/'],
  description: 'skill: read declared tooling reference',
};
