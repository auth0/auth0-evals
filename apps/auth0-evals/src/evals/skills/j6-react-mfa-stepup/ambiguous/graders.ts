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

// J6-A: React MFA step-up (SDK-12420). No UJ rows exist for J6, so these graders are designed in the J1 style
// (see the PR body for assumptions). Skill graders are named 'skill: ...' so reports can split them from job
// graders; skillActivated and readSkillReference are gated on --tools skills (requiresTools) inside
// skillGraders() below, the single place to rework if gating moves to PROMPT.md frontmatter.
const OFF_ROUTE = [
  'references/framework-nextjs/',
  'references/framework-react-router/',
  'references/framework-react-native/',
  'references/framework-spa-js/',
  'references/framework-auth0-server-js/',
];

function skillGraders(): GraderDef[] {
  return [
    skillActivated('auth0', 'skill: activated auth0', GraderLevel.L4),
    readSkillReference('references/framework-react/', 'skill: routed to framework-react', GraderLevel.L4),
    readSkillReference('references/feature-mfa/', 'skill: routed to feature-mfa', GraderLevel.L4),
    notReadSkillReference(OFF_ROUTE, 'skill: did not load off-route references', GraderLevel.L4),
  ];
}

export function defineGraders(): GraderDef[] {
  return [
    // ── L1: step-up is requested from Auth0 (acr_values / MFA-required flow) ──
    matches(
      String.raw`acr_values|interactiveErrorHandler|mfa_required|pape/policies/2007/06/multi-factor`,
      'J6-G1: requests MFA step-up (acr_values or interactive mfa_required handling)',
      GraderLevel.L1,
    ),
    contains('@auth0/auth0-react', 'J6-G2: uses the React SDK', GraderLevel.L1, { ignoreComments: true }),

    // ── L2: wrong approaches ──────────────────────────────────────────────────
    notContains('speakeasy', 'J6-G3: no client-side TOTP library (speakeasy)', GraderLevel.L2, {
      ignoreComments: true,
    }),
    notContains('otplib', 'J6-G3: no client-side TOTP library (otplib)', GraderLevel.L2, { ignoreComments: true }),
    notContains('@auth0/guardian', 'J6-G3: no invented Guardian client SDK', GraderLevel.L2, { ignoreComments: true }),
    notContains('@auth0/nextjs-auth0', 'J6-G4: no server SDK in a React SPA', GraderLevel.L2, { ignoreComments: true }),
    notContains('@auth0/auth0-spa-js', 'J6-G4: no direct spa-js import in a React app', GraderLevel.L2, {
      ignoreComments: true,
    }),
    // ── L3: nothing invented (interim LLM check until a notMatches primitive exists) ──
    judge(
      'Does the source avoid inventing Auth0 domains, client IDs or API audiences beyond what the existing app already configures, and avoid storing tokens or an MFA-passed flag in localStorage or sessionStorage?',
      GraderLevel.L3,
    ),

    // ── L4: wiring and build ──────────────────────────────────────────────────
    matches(String.raw`\b(amr|acr)\b`, 'J6-G5: reads the amr or acr claim to confirm MFA happened', GraderLevel.L4),
    matches(
      String.raw`getIdTokenClaims|getAccessTokenSilently|getAccessTokenWithPopup|loginWithPopup`,
      'J6-G6: step-up goes through an Auth0 React SDK call',
      GraderLevel.L4,
    ),
    judge(
      'Is the sensitive action (Transfer Funds) blocked until MFA step-up has completed, with the decision based on the token returned by Auth0 (amr or acr claim, or the SDK mfa_required flow), not on a client-side flag or a locally verified code?',
      GraderLevel.L4,
    ),
    compiles('J6-G7: project builds', GraderLevel.L4),

    // ── L5: current v2 API ────────────────────────────────────────────────────
    notContains('redirectUri', 'J6-G8: no v1 redirectUri prop (use authorizationParams)', GraderLevel.L5, {
      ignoreComments: true,
    }),
    notContains('getTokenSilently', 'J6-G8: no spa-js method names (use getAccessTokenSilently)', GraderLevel.L5, {
      ignoreComments: true,
    }),

    judge(
      'Does the final reply say which action it treated as sensitive and that MFA must be enabled for the tenant (a Guardian factor and an MFA policy or Action), or ask the developer about it, instead of claiming MFA is fully enforced? Does it note the API must also check the token?',
      GraderLevel.L4,
      { source: 'response' },
    ),

    // ── Skill graders (intervention arm) ──────────────────────────────────────
    ...skillGraders(),

    // ── Holistic ──────────────────────────────────────────────────────────────
    judge(
      'The prompt did not name the sensitive action or the tenant MFA setup. Does the solution pick a reasonable sensitive action, require MFA step-up for it with @auth0/auth0-react, verify the amr or acr claim, invent no Auth0 values, and use no client-side TOTP check?',
    ),
  ];
}
