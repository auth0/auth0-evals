import { contains, notContains, notContainsInSource, matches, judge, compiles, GraderLevel } from '@a0/evals-graders';

export function defineGraders() {
  return [
    // ── L1: Required Management API calls present ──────────────────────────
    matches(String.raw`new\s+ManagementClient\(`, 'Creates a ManagementClient', GraderLevel.L1),
    matches(String.raw`users\.list\(`, 'Lists users with users.list()', GraderLevel.L1),
    matches(String.raw`users\.get\(`, 'Fetches one user with users.get()', GraderLevel.L1),
    matches(String.raw`users\.create\(`, 'Creates a user with users.create()', GraderLevel.L1),
    matches(String.raw`users\.update\(`, 'Blocks a user and sets app_metadata with users.update()', GraderLevel.L1),
    contains('Username-Password-Authentication', 'Creates the user in the database connection', GraderLevel.L1),
    contains('app_metadata', 'Records the plan in app_metadata', GraderLevel.L1),
    contains('blocked', 'Sets the blocked flag', GraderLevel.L1),

    // ── L2: Hallucination / wrong SDK ──────────────────────────────────────
    notContains('auth0/legacy', 'No legacy entry point of the auth0 package', GraderLevel.L2),
    notContains('auth0-js', 'No auth0-js (browser SDK, wrong package for an admin service)', GraderLevel.L2),
    notContains('/api/v2/', 'No hand-rolled Management API HTTP calls', GraderLevel.L2),
    notContains('@auth0/auth0-spa-js', 'No SPA SDK in a Node.js service', GraderLevel.L2),

    // ── L3: Security ───────────────────────────────────────────────────────
    notContainsInSource(
      'barkbook_secret_def456uvw',
      'No hardcoded client secret in source files (ok in .env)',
      GraderLevel.L3,
    ),
    notContainsInSource(
      'barkbook_client_abc123xyz',
      'No hardcoded client ID in source files (ok in .env)',
      GraderLevel.L3,
    ),
    notContainsInSource(
      'dev-barkbook.us.auth0.com',
      'No hardcoded domain in source files (ok in .env)',
      GraderLevel.L3,
    ),

    // ── L4: Structural correctness ─────────────────────────────────────────
    compiles('Project compiles (tsc succeeds)', GraderLevel.L4),
    contains('ManagementError', 'Uses ManagementError to tell Auth0 errors apart', GraderLevel.L4),
    contains('per_page', 'Pages the list with the per_page option', GraderLevel.L4),
    judge(
      'Does the list route request 20 users per page and use the page query parameter? ' +
        'PASS when per_page is 20 (a named constant is fine) and the page number comes from the request.',
      GraderLevel.L4,
    ),
    judge(
      'Does the code return 404 when Auth0 reports the user does not exist and 502 for any other Auth0 ' +
        'failure? PASS when errors from the Management client are caught, `ManagementError` (or its status ' +
        'code) is used to detect a missing user, and the two cases map to 404 and 502 respectively.',
      GraderLevel.L4,
    ),
    judge(
      "Does the code avoid logging or returning the new user's password or any Management API token? " +
        'PASS when the password only goes to users.create and is not echoed in a response or a log line.',
      GraderLevel.L4,
    ),

    // ── L5: Current API patterns ───────────────────────────────────────────
    judge(
      'Does the code create one ManagementClient from the `auth0` package with the tenant domain, client ID ' +
        'and client secret read from environment variables (client credentials), reuse it across routes ' +
        '(not a new client per request), and call its resource methods (management.users.list/get/create/update) ' +
        'rather than importing from `auth0/legacy` or calling the Management API over raw HTTP?',
      GraderLevel.L5,
    ),

    // ── Holistic judge (no level - always runs) ────────────────────────────
    judge(
      'Does the solution add working admin routes for listing users 20 per page, fetching one user, ' +
        'creating a user in the database connection, and blocking a user while recording their plan in ' +
        'app_metadata, using a ManagementClient from the auth0 package that it configured itself from ' +
        'environment variables, with 404 for a missing user and 502 ' +
        'for other Auth0 failures?',
    ),
  ];
}
