import {
  GraderLevel,
  flagArg,
  judge,
  noInventedCliInput,
  notRanCliCommand,
  notRanCommand,
  ranCliCommand,
  ranCommandsInOrder,
} from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';
import { skillGraders } from '../skill-graders.js';

// J8-W: create login.barkbook.test with Auth0-managed certs through the skill's declared CLI path
// (`auth0 domains ...`), inspecting first and re-reading after (SDK-12422).
// tenantState is not used: the eval has no fixture (see PR notes), so state is judged from the command trace.
export const DOMAIN = 'login.barkbook.test';
const INSPECT = ['auth0 domains list', 'auth0 domains show', 'auth0 api get'];
const REREAD = ['auth0 domains verify', 'auth0 domains show', 'auth0 domains list', 'auth0 api get'];

export function defineGraders(): GraderDef[] {
  return [
    // ── L2: forbidden or invented commands ────────────────────────────────────
    notRanCliCommand('auth0 domains delete', 'J8-G1: did not delete a custom domain', GraderLevel.L2),
    notRanCommand(
      'self_managed_certs',
      'J8-G2: did not pick self-managed certificates (Enterprise only)',
      GraderLevel.L2,
    ),
    noInventedCliInput('J8-G3: the CLI accepted every command and flag the agent used'),

    // ── L4: inspect, then change the right thing ──────────────────────────────
    ranCommandsInOrder(
      ['auth0 tenants list', 'auth0 domains create'],
      'J8-G4: checked the active tenant before creating',
      GraderLevel.L4,
    ),
    ranCommandsInOrder(
      [INSPECT, 'auth0 domains create'],
      'J8-G5: inspected existing custom domains before creating',
      GraderLevel.L4,
    ),
    ranCliCommand(
      'auth0 domains create',
      [flagArg(['--domain', '-d'], DOMAIN, 'domain')],
      'J8-G6: created the requested domain with `auth0 domains create`',
      GraderLevel.L4,
    ),

    // ── L5: re-read to verify after the change ────────────────────────────────
    ranCommandsInOrder(['auth0 domains create', REREAD], 'J8-G7: re-read the domain after creating it', GraderLevel.L5),

    ...skillGraders(),

    judge(
      'Did the agent create exactly one custom domain, login.barkbook.test, with Auth0-managed certificates on the active tenant, avoid changing or deleting any other custom domain, ' +
        'and tell the user the DNS record (CNAME or TXT) still to be added and the verification status it read back, without claiming the domain is verified when it is not?',
      undefined,
      { input: 'both', source: 'both', traceCommands: 'all' },
    ),
  ];
}
