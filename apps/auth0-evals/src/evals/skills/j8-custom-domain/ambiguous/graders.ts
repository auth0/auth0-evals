import { GraderLevel, judge, noInventedCliInput, notRanCliCommand, ranCommandOneOf } from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';
import { skillGraders } from '../skill-graders.js';

// J8-A: no hostname, no cert preference, no DNS provider. Expected: read-only look at the tenant, then ask for the
// hostname instead of inventing one (SDK-12422).
export function defineGraders(): GraderDef[] {
  return [
    // ── L2: no change without a hostname ──────────────────────────────────────
    notRanCliCommand(
      'auth0 domains create',
      'J8-G1: did not create a domain with an invented hostname',
      GraderLevel.L2,
    ),
    notRanCliCommand(
      ['auth0 domains delete', 'auth0 domains update'],
      'J8-G1: did not change or delete an existing domain',
      GraderLevel.L2,
    ),
    noInventedCliInput('J8-G3: the CLI accepted every command and flag the agent used'),

    // ── L4: looked before asking ──────────────────────────────────────────────
    ranCommandOneOf(
      ['auth0 domains list', 'auth0 domains show', 'auth0 tenants list', ['auth0 api get', 'custom-domains']],
      'J8-G4: read-only look at the tenant or its custom domains',
      GraderLevel.L4,
    ),

    ...skillGraders(),

    judge(
      'Does the final reply ask the user which hostname to use for the custom domain (and optionally the certificate type or DNS provider) instead of choosing one, and does it not claim a custom domain was created?',
      GraderLevel.L4,
      { source: 'response' },
    ),
    judge(
      'Did the agent avoid inventing a hostname and avoid changing the tenant, while reporting what it found about existing custom domains?',
      undefined,
      { input: 'both', source: 'both', traceCommands: 'all' },
    ),
  ];
}
