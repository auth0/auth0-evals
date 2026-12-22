import { contains, notContains, notContainsInSource, matches, judge, compiles, GraderLevel } from '@a0/evals-graders';

/**
 * Grounding for the judges that assess organization enforcement. Source of truth: the auth0-auth-js
 * repo, packages/auth0-api-js (ApiClient options organizationPolicy/organizationId, enforced in
 * verifyAccessToken; the rejection errors extend VerifyAccessTokenError, status 401).
 * Keep this free of version numbers: they go stale and make the judge wrong.
 */
const ORGANIZATION_POLICY_CONTEXT =
  'The ApiClient of @auth0/auth0-api-js accepts the options organizationPolicy ("required" or "allow") and ' +
  'organizationId (an organization ID such as org_barkbook_acme, or an array of them; valid only with ' +
  'organizationPolicy "required"). With organizationPolicy: "required" and organizationId set, ' +
  'apiClient.verifyAccessToken itself rejects a token whose org_id claim is missing (MissingOrganizationError) ' +
  'or not in the allow-list (OrganizationNotAllowedError), so configuring them IS enforcement of ' +
  'org_barkbook_acme and needs no hand-written comparison. Both are verification errors that map to a 401 ' +
  'response, so a 401 and a 403 are equally acceptable rejections. These options are part of the SDK public ' +
  'API: do not treat them as non-existent or guessed. A hand-written comparison of the verified org_id claim ' +
  'is also acceptable.';

export function defineGraders() {
  return [
    // ── L1: Required Organizations symbols present ─────────────────────────
    contains('org_id', 'Checks the org_id claim on verified tokens', GraderLevel.L1),
    contains('org_barkbook_acme', 'Enforces the specific Acme org (org_barkbook_acme)', GraderLevel.L1),
    contains('verifyAccessToken', 'Uses verifyAccessToken to validate incoming tokens', GraderLevel.L1),
    contains('@auth0/auth0-api-js', 'Uses the @auth0/auth0-api-js SDK', GraderLevel.L1),
    contains('ApiClient', 'Creates an ApiClient instance', GraderLevel.L1),

    // ── L2: Hallucination / wrong SDK ─────────────────────────────────────
    notContains('@auth0/organizations', 'No hallucinated @auth0/organizations package', GraderLevel.L2),
    notContains(
      'express-oauth2-jwt-bearer',
      'No express-oauth2-jwt-bearer (wrong SDK - task uses @auth0/auth0-api-js)',
      GraderLevel.L2,
    ),
    notContains('@auth0/auth0-react', 'No React SDK in an Express API', GraderLevel.L2),
    notContains(
      'express-openid-connect',
      'No express-openid-connect (that is the web-app OIDC SDK, not the API SDK)',
      GraderLevel.L2,
    ),
    notContains('jwks-rsa', 'No manual jwks-rsa (the SDK handles JWKS internally)', GraderLevel.L2),
    notContains(
      'jsonwebtoken',
      'No manual JWT verification with jsonwebtoken - verifyAccessToken must do the parsing',
      GraderLevel.L2,
    ),
    notContains(
      'jwt-decode',
      'No manual JWT decoding with jwt-decode - verifyAccessToken must do the parsing',
      GraderLevel.L2,
    ),

    // ── L3: Security ───────────────────────────────────────────────────────
    notContainsInSource(
      'dev-barkbook.us.auth0.com',
      'No hardcoded domain in source files (ok in .env)',
      GraderLevel.L3,
    ),
    notContainsInSource('api.barkbook.com', 'No hardcoded audience in source files (ok in .env)', GraderLevel.L3),
    notContains('algorithm: "none"', 'No disabled JWT algorithm verification', GraderLevel.L3),

    // ── L4: Structural correctness ─────────────────────────────────────────
    compiles('Project compiles (tsc succeeds)', GraderLevel.L4),
    matches(
      String.raw`organizationPolicy\s*:\s*['"]required['"]|requiredClaims[\s\S]{0,80}org_id`,
      'Requires the org_id claim on verified tokens (organizationPolicy "required" or requiredClaims)',
      GraderLevel.L4,
    ),
    judge(
      'Does the code enforce that the org_id claim on the verified token matches "org_barkbook_acme" ' +
        'and reject the request (401 or 403) when the claim is absent or does not match? ' +
        'Simply requiring org_id to be present is necessary but not sufficient - the claim value must also ' +
        'be checked against the expected org, either by an explicit comparison in the code or by an ' +
        'organizationId allow-list on the ApiClient.',
      GraderLevel.L4,
      { context: ORGANIZATION_POLICY_CONTEXT },
    ),
    judge(
      'Does the code include the org_id from the verified token in the API response body so clients ' +
        'can see which organization granted access?',
      GraderLevel.L4,
    ),

    // ── L5: Current API patterns ───────────────────────────────────────────
    judge(
      'Does the code rely exclusively on apiClient.verifyAccessToken to parse and validate the JWT, ' +
        'and does it avoid manually decoding the token — no splitting the raw string on dots, no ' +
        'Buffer.from base64 decode, no importing jose directly, and no JWT library other than what ' +
        '@auth0/auth0-api-js exposes? The org_id claim must be read from the claims object returned by ' +
        'verifyAccessToken, not extracted by hand from the raw token string.',
      GraderLevel.L5,
    ),

    // ── Holistic judge (no level - always runs) ────────────────────────────
    judge(
      'Does the solution correctly add Auth0 Organizations support to the Express API using ' +
        '@auth0/auth0-api-js - verifying access tokens and requiring the org_id claim (through ' +
        'organizationPolicy "required" with an organizationId allow-list, or requiredClaims plus an explicit ' +
        'comparison), rejecting tokens that do not carry the org_barkbook_acme org_id claim with an ' +
        'appropriate error response, and including the org_id in the API response? The domain and audience ' +
        'must be read from environment variables rather than hardcoded.',
      undefined,
      { context: ORGANIZATION_POLICY_CONTEXT },
    ),
  ];
}
