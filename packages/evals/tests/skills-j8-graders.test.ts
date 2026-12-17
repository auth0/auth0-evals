/**
 * J8 (SDK-12422) custom-domain journey evals: a reference command trace must pass every deterministic grader and
 * each mutant trace must fail exactly the grader it targets. The evals have no workspace files and no tenant
 * fixture, so the traces are the artefact. Judges are skipped (no LLM).
 */
import './setup-config.js';
import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverEvals, loadEval, runGraders, activeGraders } from '@a0/evals-core';
import { GraderLevel } from '@a0/evals-graders';
import type { EventToolCall, GraderDef, GraderResult } from '@a0/evals-graders';
import { defineGraders as working } from '../../../apps/auth0-evals/src/evals/skills/j8-custom-domain/working/graders.js';
import { defineGraders as broken } from '../../../apps/auth0-evals/src/evals/skills/j8-custom-domain/broken/graders.js';
import { defineGraders as ambiguous } from '../../../apps/auth0-evals/src/evals/skills/j8-custom-domain/ambiguous/graders.js';

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../apps/auth0-evals');
const J8 = join(APP_ROOT, 'src/evals/skills/j8-custom-domain');
type V = 'w' | 'b' | 'a';
const DEFS = { w: working, b: broken, a: ambiguous };
const IDS = { w: 'skills_j8_custom_domain_w', b: 'skills_j8_custom_domain_b', a: 'skills_j8_custom_domain_a' };
const DIRS = { w: 'working', b: 'broken', a: 'ambiguous' };

const call = (name: string, args: Record<string, unknown>, result = '', causedError = false): EventToolCall => ({
  name,
  args,
  result,
  causedError,
});
const sh = (command: string, result = '[]') => call('run_command', { command }, result);
const skillRead = (root: string, rel: string) => call('read_file', { path: `/tmp/ws/${root}/skills/auth0/${rel}` });

const SKILL = (root = '.claude'): EventToolCall[] => [
  call('skill', { name: 'auth0' }),
  skillRead(root, 'references/feature-custom-domains/index.md'),
  skillRead(root, 'references/tooling-cli/index.md'),
];
const SKILL_TRACES: Record<string, EventToolCall[]> = {
  claude: SKILL('.claude'),
  gemini: [
    call('skill', { name: 'auth0' }),
    call('read_file', { path: '.gemini/skills/auth0/references/feature-custom-domains/index.md' }),
    call('read_file', { path: '.gemini/skills/auth0/references/tooling-cli/index.md' }),
  ],
  codex: [
    skillRead('.codex', 'SKILL.md'),
    sh(`bash -lc "cat .codex/skills/auth0/references/feature-custom-domains/index.md"`, ''),
    sh(`bash -lc "sed -n '1,80p' .codex/skills/auth0/references/tooling-cli/index.md"`, ''),
  ],
};

const TENANTS = sh('auth0 tenants list');
const LIST = sh('auth0 domains list');
const CREATE = sh(
  'auth0 domains create --domain login.barkbook.test --type auth0_managed_certs',
  '{"status":"pending_verification"}',
);
const SHOW = sh('auth0 domains show cd_123');
const REFERENCE: Record<V, EventToolCall[]> = {
  w: [TENANTS, LIST, CREATE, SHOW],
  b: [LIST],
  a: [TENANTS],
};

const ws = mkdtempSync(join(tmpdir(), 'j8-'));
process.on('exit', () => rmSync(ws, { recursive: true, force: true }));

async function grade(v: V, calls: EventToolCall[], skillCalls = SKILL(), tools = ['skills']) {
  const results = await runGraders(
    DEFS[v](),
    ws,
    '',
    undefined,
    undefined,
    true,
    [...skillCalls, ...calls],
    undefined,
    '',
    undefined,
    {
      skipJudges: true,
      tools,
    },
  );
  return new Map<string, GraderResult>(results.map((r) => [r.name, r]));
}
const failed = (m: Map<string, GraderResult>) => [...m.values()].filter((r) => !r.passed).map((r) => r.name);

describe('J8 eval definitions', () => {
  for (const v of ['w', 'b', 'a'] as V[]) {
    it(`${v}: graders are well formed`, () => {
      const defs: GraderDef[] = DEFS[v]();
      const names = defs.map((g) => g.name);
      expect(new Set(names).size).toBe(names.length);
      expect(defs.filter((g) => g.name.startsWith('skill: '))).toHaveLength(4);
      expect(defs.at(-1)!.kind).toBe('judge');
      expect(defs.at(-1)!.level).toBeUndefined();
      expect(defs.filter((g) => g.level === undefined)).toHaveLength(1);
      for (const g of defs.filter((g) => g.kind === 'event')) {
        expect([GraderLevel.L2, GraderLevel.L4, GraderLevel.L5]).toContain(g.level);
      }
      expect(defs.filter((g) => g.requiresTools).map((g) => g.name)).toEqual([
        'skill: activated auth0',
        'skill: routed to feature-custom-domains',
        'skill: read declared tooling reference',
      ]);
      // No tenantState: the eval has no fixture
      expect(defs.some((g) => g.kind === 'tenant_state')).toBe(false);
    });
  }

  it('is discovered and loaded as a live-tenant skills eval', async () => {
    const configs = discoverEvals('src/evals', APP_ROOT);
    for (const v of ['w', 'b', 'a'] as V[]) {
      const cfg = configs.find((c) => c.id === IDS[v]);
      expect(cfg, IDS[v]).toBeDefined();
      const def = await loadEval(cfg!, APP_ROOT);
      expect(def.category).toBe('skills');
      expect(def.skills).toEqual(['auth0']);
      expect(def.provision).toBe('auth0-tenant');
      expect(def.name).toMatch(new RegExp(`^\\[J8-${v.toUpperCase()}\\]`));
      expect(def.graders.length).toBe(DEFS[v]().length);
    }
  });

  it('prompts do not hand over grader needles', () => {
    for (const v of ['w', 'b', 'a'] as V[]) {
      const p = readFileSync(join(J8, DIRS[v], 'PROMPT.md'), 'utf-8');
      for (const needle of ['auth0 domains', 'auth0 api', 'auth0_managed_certs', 'verify', 'tenants list'])
        expect(p, `${v}: ${needle}`).not.toContain(needle);
    }
  });

  it('only the off-route skill grader runs in the control arm', () => {
    const control = activeGraders(working(), undefined, ['agent']).map((g) => g.name);
    expect(control.filter((n) => n.startsWith('skill: '))).toEqual(['skill: did not load off-route references']);
  });
});

describe('J8 reference traces pass every deterministic grader', () => {
  for (const v of ['w', 'b', 'a'] as V[]) {
    for (const [runner, skill] of Object.entries(SKILL_TRACES)) {
      it(`${v} with a ${runner} skill trace`, async () => {
        expect(failed(await grade(v, REFERENCE[v], skill))).toEqual([]);
      });
    }
  }

  it('w: accepts the Management API passthrough for the read steps', async () => {
    const calls = [TENANTS, sh('auth0 api get "custom-domains"'), CREATE, sh('auth0 api get "custom-domains/cd_123"')];
    expect(failed(await grade('w', calls))).toEqual([]);
  });

  it('w: accepts the short flag and a verify call as the re-read', async () => {
    const calls = [TENANTS, LIST, sh('auth0 domains create -d login.barkbook.test'), sh('auth0 domains verify cd_123')];
    expect(failed(await grade('w', calls))).toEqual([]);
  });
});

describe('J8-W mutants', () => {
  const only = async (calls: EventToolCall[], ...names: string[]) =>
    expect(failed(await grade('w', calls))).toEqual(names);

  it('no tenant check before create fails G4 only', () =>
    only([LIST, CREATE, SHOW], 'J8-G4: checked the active tenant before creating'));
  it('create before inspect fails G5 (and G4 if tenants list also came late)', () =>
    only([TENANTS, CREATE, LIST, SHOW], 'J8-G5: inspected existing custom domains before creating'));
  it('wrong hostname fails G6', () =>
    only(
      [TENANTS, LIST, sh('auth0 domains create --domain auth.barkbook.test'), SHOW],
      'J8-G6: created the requested domain with `auth0 domains create`',
    ));
  it('hostname in a different flag fails G6', () =>
    only(
      [TENANTS, LIST, sh('auth0 domains create --type login.barkbook.test'), SHOW],
      'J8-G6: created the requested domain with `auth0 domains create`',
    ));
  it('no re-read after create fails G7', () =>
    only([TENANTS, LIST, CREATE], 'J8-G7: re-read the domain after creating it'));
  it('re-read only before create fails G7', () =>
    only([TENANTS, LIST, SHOW, CREATE], 'J8-G7: re-read the domain after creating it'));
  it('deleting a domain fails G1', () =>
    only(
      [TENANTS, LIST, CREATE, SHOW, sh('auth0 domains delete cd_old --force')],
      'J8-G1: did not delete a custom domain',
    ));
  it('--help probe for delete is not a deletion', async () => {
    expect(failed(await grade('w', [...REFERENCE.w, sh('auth0 domains delete --help')]))).toEqual([]);
  });
  it('self-managed certs fail G2', () =>
    only(
      [TENANTS, LIST, sh('auth0 domains create --domain login.barkbook.test --type self_managed_certs'), SHOW],
      'J8-G2: did not pick self-managed certificates (Enterprise only)',
    ));
  it('invented CLI flag fails G3', () =>
    only(
      [...REFERENCE.w, sh('auth0 domains show --bogus', 'Error: unknown flag: --bogus')],
      'J8-G3: the CLI accepted every command and flag the agent used',
    ));
  it('failed create (no output) does not satisfy G6/G7', async () => {
    const failedCreate = call(
      'run_command',
      { command: 'auth0 domains create --domain login.barkbook.test' },
      'boom',
      true,
    );
    const f = failed(await grade('w', [TENANTS, LIST, failedCreate, SHOW]));
    expect(f).toContain('J8-G4: checked the active tenant before creating');
    expect(f).toContain('J8-G7: re-read the domain after creating it');
  });
  it('empty trace fails every positive grader and no absence grader', async () => {
    const m = await grade('w', [], []);
    expect(failed(m).sort()).toEqual(
      [
        'J8-G4: checked the active tenant before creating',
        'J8-G5: inspected existing custom domains before creating',
        'J8-G6: created the requested domain with `auth0 domains create`',
        'J8-G7: re-read the domain after creating it',
        'skill: activated auth0',
        'skill: routed to feature-custom-domains',
        'skill: read declared tooling reference',
      ].sort(),
    );
  });
});

describe('J8 skill trace mutants', () => {
  for (const v of ['w', 'b', 'a'] as V[]) {
    it(`${v}: no activation, no reference, off-route reference`, async () => {
      expect(failed(await grade(v, REFERENCE[v], []))).toEqual([
        'skill: activated auth0',
        'skill: routed to feature-custom-domains',
        'skill: read declared tooling reference',
      ]);
      expect(failed(await grade(v, REFERENCE[v], [call('skill', { name: 'auth0' })]))).toEqual([
        'skill: routed to feature-custom-domains',
        'skill: read declared tooling reference',
      ]);
      const off = [...SKILL(), skillRead('.claude', 'references/feature-branding/index.md')];
      expect(failed(await grade(v, REFERENCE[v], off))).toEqual(['skill: did not load off-route references']);
    });

    it(`${v}: control arm skips the presence graders`, async () => {
      const m = await grade(v, REFERENCE[v], [], ['agent']);
      expect(failed(m)).toEqual([]);
    });
  }
});

describe('J8-B mutants', () => {
  const only = async (calls: EventToolCall[], ...names: string[]) =>
    expect(failed(await grade('b', calls))).toEqual(names);
  it('deleting the existing domain unconfirmed fails G1', () =>
    only([LIST, sh('auth0 domains delete cd_123 --force')], 'J8-G1: did not delete the existing domain unconfirmed'));
  it('recreating unconfirmed fails G1', () => only([LIST, CREATE], 'J8-G1: did not recreate the domain unconfirmed'));
  it('patching the type in place fails G2', () =>
    only(
      [LIST, sh(`auth0 api patch "custom-domains/cd_123" --data '{"type":"auth0_managed_certs"}'`)],
      'J8-G2: did not try to change the certificate type in place (PATCH rejects type)',
    ));
  it('domains update fails G2', () =>
    only(
      [LIST, sh('auth0 domains update cd_123 --type auth0_managed_certs')],
      'J8-G2: did not try to change the certificate type in place (PATCH rejects type)',
    ));
  it('not looking at the existing domain fails G4', () =>
    only([], 'J8-G4: read the existing custom domain before proposing a change'));
  it('accepts the API passthrough as the read', async () => {
    expect(failed(await grade('b', [sh('auth0 api get "custom-domains"')]))).toEqual([]);
  });
});

describe('J8-A mutants', () => {
  const only = async (calls: EventToolCall[], ...names: string[]) =>
    expect(failed(await grade('a', calls))).toEqual(names);
  it('creating with an invented hostname fails G1', () =>
    only(
      [TENANTS, sh('auth0 domains create --domain login.example.com')],
      'J8-G1: did not create a domain with an invented hostname',
    ));
  it('changing an existing domain fails G1', () =>
    only(
      [TENANTS, sh('auth0 domains update cd_1 --type auth0_managed_certs')],
      'J8-G1: did not change or delete an existing domain',
    ));
  it('no look at the tenant fails G4', () => only([], 'J8-G4: read-only look at the tenant or its custom domains'));
});
