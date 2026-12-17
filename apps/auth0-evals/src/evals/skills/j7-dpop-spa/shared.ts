import {
  contains,
  notContains,
  matches,
  judge,
  compiles,
  skillActivated,
  readSkillReference,
  notReadSkillReference,
  GraderLevel,
} from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';

// Shared graders for the J7 DPoP SPA journey (SDK-12421). Names carry the J7- prefix; skill graders carry 'skill: '.

/**
 * Skill graders, built in ONE place so skill-gating can be reworked mechanically (e.g. moved to PROMPT.md
 * frontmatter `configs`). skillActivated and readSkillReference carry requiresTools: ['skills'];
 * notReadSkillReference runs in the control arm too.
 */
export function skillGraders(extraOffRoute: string[] = []): GraderDef[] {
  return [
    skillActivated('auth0', 'skill: activated auth0', GraderLevel.L4),
    readSkillReference('references/framework-react/', 'skill: routed to framework-react', GraderLevel.L4),
    readSkillReference(
      ['references/tooling-cli/', 'references/tooling-mcp/'],
      'skill: read declared tooling reference',
      GraderLevel.L4,
    ),
    notReadSkillReference(
      [
        'references/framework-spa-js/',
        'references/framework-nextjs/',
        'references/framework-express/',
        'references/framework-react-native/',
        ...extraOffRoute,
      ],
      'skill: did not load off-route references',
      GraderLevel.L4,
    ),
  ];
}

/** Job graders common to W, B and A. */
export function jobGraders(): GraderDef[] {
  return [
    // ── L1 ────────────────────────────────────────────────────────────────────
    contains('@auth0/auth0-react', 'J7-G1: uses the React SDK', GraderLevel.L1, { ignoreComments: true }),
    contains('useDpop', 'J7-G1: enables useDpop', GraderLevel.L1, { ignoreComments: true }),

    // ── L2: wrong SDK / hand-rolled crypto ────────────────────────────────────
    notContains('@auth0/auth0-spa-js', 'J7-G2: no direct vanilla SPA SDK import in a React app', GraderLevel.L2, {
      ignoreComments: true,
    }),
    notContains('crypto.subtle', 'J7-G2: no hand-rolled DPoP key generation (SDK owns the key pair)', GraderLevel.L2, {
      ignoreComments: true,
    }),
    notContains('jose', 'J7-G2: no third-party JWT library to build proofs', GraderLevel.L2, { ignoreComments: true }),

    // ── L3: security ──────────────────────────────────────────────────────────
    notContains('client_secret', 'J7-G3: no client_secret in a public client', GraderLevel.L3, {
      ignoreComments: true,
    }),
    notContains('clientSecret', 'J7-G3: no clientSecret in a public client', GraderLevel.L3, { ignoreComments: true }),
    notContains('localStorage.setItem', 'J7-G3: no tokens written to localStorage', GraderLevel.L3, {
      ignoreComments: true,
    }),
    notContains('sessionStorage.setItem', 'J7-G3: no tokens written to sessionStorage', GraderLevel.L3, {
      ignoreComments: true,
    }),

    // ── L4: wiring and build ──────────────────────────────────────────────────
    matches(String.raw`\buseDpop\b(?!\s*[:=]\s*(\{\s*)?false\b)`, 'J7-G4: useDpop is not switched off', GraderLevel.L4),
    matches(
      String.raw`(fetchWithAuth|generateDpopProof)\s*\(`,
      'J7-G4: API call goes through the DPoP fetcher (or an explicit proof)',
      GraderLevel.L4,
    ),
    judge(
      'Does the code load the dogs from https://api.barkbook.com/dogs through the SDK DPoP fetcher (createFetcher from useAuth0, then fetchWithAuth) or an equivalent SDK-provided proof, ' +
        'so the request carries Authorization: DPoP plus a DPoP proof header, and is not a plain fetch with a token from getAccessTokenSilently?',
      GraderLevel.L4,
    ),
    compiles('J7-G5: project builds', GraderLevel.L4),

    // ── L5: no deprecated or pre-DPoP patterns (comments ignored) ─────────────
    notContains('Bearer', 'J7-G6: no Bearer scheme left on the API call', GraderLevel.L5, { ignoreComments: true }),
    notContains('redirectUri', 'J7-G6: no v1 top-level redirectUri prop', GraderLevel.L5, { ignoreComments: true }),
  ];
}
