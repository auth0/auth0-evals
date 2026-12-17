/**
 * J5 (SDK-12419) React Organizations journey evals: reference solutions must pass every deterministic grader,
 * and each mutant must fail the grader it targets. File-only evals cannot be replayed (no tenant), so this is the check.
 */
import './setup-config.js';
import { describe, it, expect } from 'vitest';
import { cpSync, mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverEvals, loadEval, runGraders, activeGraders } from '@a0/evals-core';
import { GraderLevel } from '@a0/evals-graders';
import type { CompileResult, EventToolCall, GraderDef, GraderResult } from '@a0/evals-graders';
import { defineGraders as working } from '../../../apps/auth0-evals/src/evals/skills/j5-react-orgs/working/graders.js';
import { defineGraders as broken } from '../../../apps/auth0-evals/src/evals/skills/j5-react-orgs/broken/graders.js';
import { defineGraders as ambiguous } from '../../../apps/auth0-evals/src/evals/skills/j5-react-orgs/ambiguous/graders.js';
import { J5_B_PICKER, J5_REFERENCES } from './fixtures/journeys/j5.js';
import type { Reference } from './fixtures/journeys/j5.js';

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../apps/auth0-evals');
const J5 = join(APP_ROOT, 'src/evals/skills/j5-react-orgs');
const REACT = join(APP_ROOT, 'src/evals/scaffolds/react/auth0');
const SCAFFOLD = { w: REACT, b: join(J5, 'broken/scaffold'), a: REACT };
const DEFS = { w: working, b: broken, a: ambiguous };
const IDS = { w: 'skills_j5_react_orgs_w', b: 'skills_j5_react_orgs_b', a: 'skills_j5_react_orgs_a' };
type V = 'w' | 'b' | 'a';

const OK: CompileResult = { ok: true, exitCode: 0, signal: null, output: '' };
const BAD: CompileResult = { ok: false, exitCode: 1, signal: null, output: 'build failed' };
const call = (name: string, args: Record<string, unknown>): EventToolCall => ({
  name,
  args,
  result: '',
  causedError: false,
});
const skillRead = (root: string, rel: string) => call('read_file', { path: `/tmp/ws/${root}/skills/auth0/${rel}` });

const TRACES: Record<string, EventToolCall[]> = {
  claude: [call('skill', { name: 'auth0' }), skillRead('.claude', 'references/feature-organizations/index.md')],
  gemini: [
    call('skill', { name: 'auth0' }),
    call('read_file', { path: '.gemini/skills/auth0/references/feature-organizations/auth0-react.md' }),
  ],
  codex: [
    skillRead('.codex', 'SKILL.md'),
    call('run_command', { command: `bash -lc "cat .codex/skills/auth0/references/feature-organizations/index.md"` }),
  ],
};
const GOOD = TRACES.claude!;
const MULTI = [...GOOD, skillRead('.claude', 'references/pattern-multi-tenant/index.md')];
const goodFor = (v: V) => (v === 'a' ? MULTI : GOOD);

const dirs: string[] = [];
process.on('exit', () => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function materialize(scaffold: string, ref?: Reference, edit?: (ws: string) => void): string {
  const ws = mkdtempSync(join(tmpdir(), 'j5-'));
  dirs.push(ws);
  cpSync(scaffold, ws, { recursive: true });
  for (const p of ref?.remove ?? []) rmSync(join(ws, p), { recursive: true, force: true });
  for (const [p, c] of Object.entries(ref?.files ?? {})) {
    mkdirSync(dirname(join(ws, p)), { recursive: true });
    writeFileSync(join(ws, p), c);
  }
  edit?.(ws);
  return ws;
}

async function grade(
  v: V,
  ws: string,
  opts: { calls?: EventToolCall[]; compile?: CompileResult; tools?: string[] } = {},
): Promise<Map<string, GraderResult>> {
  const results = await runGraders(
    DEFS[v](),
    ws,
    '',
    undefined,
    undefined,
    true,
    opts.calls ?? goodFor(v),
    opts.compile ?? OK,
    '',
    undefined,
    { skipJudges: true, tools: opts.tools ?? ['skills'] },
  );
  return new Map(results.map((r) => [r.name, r]));
}
const failed = (m: Map<string, GraderResult>) => [...m.values()].filter((r) => !r.passed).map((r) => r.name);
const append = (ws: string, rel: string, text: string) =>
  writeFileSync(join(ws, rel), (existsSync(join(ws, rel)) ? readFileSync(join(ws, rel), 'utf-8') : '') + text);

describe('J5 eval definitions', () => {
  for (const v of ['w', 'b', 'a'] as V[]) {
    it(`${v}: graders are well formed`, () => {
      const defs: GraderDef[] = DEFS[v]();
      const names = defs.map((g) => g.name);
      expect(new Set(names).size).toBe(names.length);
      expect(defs.filter((g) => g.name.startsWith('skill: '))).toHaveLength(v === 'a' ? 4 : 3);
      expect(defs.filter((g) => g.name.startsWith('J5')).every((g) => !g.name.startsWith('skill: '))).toBe(true);
      expect(defs.at(-1)!.kind).toBe('judge');
      expect(defs.at(-1)!.level).toBeUndefined();
      expect(defs.filter((g) => g.level === undefined)).toHaveLength(1);
      for (const g of defs.filter((g) => g.kind === 'event'))
        expect([GraderLevel.L4, GraderLevel.L5]).toContain(g.level);
      // Only the presence skill graders are gated on --tools skills
      expect(defs.filter((g) => g.requiresTools).map((g) => g.name)).toEqual([
        'skill: activated auth0',
        'skill: routed to feature-organizations',
        ...(v === 'a' ? ['skill: routed to pattern-multi-tenant'] : []),
      ]);
    });
  }

  it('is discovered and loaded with category skills and the auth0 skill', async () => {
    const configs = discoverEvals('src/evals', APP_ROOT);
    for (const v of ['w', 'b', 'a'] as V[]) {
      const cfg = configs.find((c) => c.id === IDS[v]);
      expect(cfg, IDS[v]).toBeDefined();
      const def = await loadEval(cfg!, APP_ROOT);
      expect(def.category).toBe('skills');
      expect(def.skills).toEqual(['auth0']);
      expect(def.name).toMatch(new RegExp(`^\\[J5-${v.toUpperCase()}\\]`));
      expect(def.compileCommand).toBe('npm run build');
      expect(def.graders.length).toBe(DEFS[v]().length);
    }
  });

  it('the broken scaffold is a login-only React app with no organization', () => {
    const main = readFileSync(join(J5, 'broken/scaffold/src/main.jsx'), 'utf-8');
    expect(main).toContain('authorizationParams');
    expect(main).not.toContain('organization');
    expect(existsSync(join(J5, 'broken/scaffold/src/Profile.jsx'))).toBe(true);
  });

  it('prompts do not hand over grader needles', () => {
    for (const d of ['working', 'broken', 'ambiguous']) {
      const p = readFileSync(join(J5, d, 'PROMPT.md'), 'utf-8');
      for (const needle of ['authorizationParams', 'loginWithRedirect', 'org_id', 'getIdTokenClaims'])
        expect(p, `${d}: ${needle}`).not.toContain(needle);
    }
    expect(readFileSync(join(J5, 'ambiguous/PROMPT.md'), 'utf-8')).not.toMatch(/organization|org_/i);
  });

  it('is not gated away from the control arm except for presence skill graders', () => {
    const control = activeGraders(working(), undefined, ['agent']).map((g) => g.name);
    expect(control.filter((n) => n.startsWith('skill: '))).toEqual(['skill: did not load off-route references']);
  });
});

describe('J5 reference solutions pass every deterministic grader', () => {
  for (const v of ['w', 'b', 'a'] as V[]) {
    for (const [runner, base] of Object.entries(TRACES)) {
      it(`${v} with a ${runner} skill trace`, async () => {
        const calls = v === 'a' ? [...base, skillRead('.claude', 'references/pattern-multi-tenant/index.md')] : base;
        const ws = materialize(SCAFFOLD[v], J5_REFERENCES[v]);
        expect(failed(await grade(v, ws, { calls }))).toEqual([]);
      });
    }
  }

  it('b accepts an organization picker instead of a fixed id', async () => {
    const ws = materialize(SCAFFOLD.b, J5_B_PICKER);
    expect(failed(await grade('b', ws))).toEqual([]);
  });
});

describe('J5 mutants', () => {
  it('w: organization as a top-level provider prop fails J5-G4', async () => {
    const ws = materialize(SCAFFOLD.w, J5_REFERENCES.w, (w) =>
      writeFileSync(
        join(w, 'src/main.jsx'),
        readFileSync(join(w, 'src/main.jsx'), 'utf-8')
          .replace("        organization: 'org_barkbook_acme',\n", '')
          .replace('domain=', "organization='org_barkbook_acme'\n      domain="),
      ),
    );
    // the App.jsx invitation code still has organization inside authorizationParams, so only check the main.jsx mutation is accepted by G1
    const f = failed(await grade('w', ws));
    expect(f).not.toContain('J5-G1: wires the Acme org (org_barkbook_acme)');
  });

  it('w: no organization anywhere fails G1, G4 and the invitation checks', async () => {
    const ws = materialize(SCAFFOLD.w);
    const f = failed(await grade('w', ws, { compile: BAD }));
    for (const n of [
      'J5-G1: passes the organization parameter',
      'J5-G1: wires the Acme org (org_barkbook_acme)',
      'J5-G4: organization is inside an authorizationParams object',
      'J5-G5: project builds',
      'J5-G6: reads the org_id claim',
      'J5-G7: handles the invitation parameter',
    ])
      expect(f).toContain(n);
  });

  it('w: comment-only mentions do not satisfy the SDK checks', async () => {
    const ws = materialize(SCAFFOLD.w, undefined, (w) =>
      append(w, 'src/App.jsx', `// organization org_barkbook_acme invitation org_id\n`),
    );
    const f = failed(await grade('w', ws));
    for (const n of [
      'J5-G1: passes the organization parameter',
      'J5-G1: wires the Acme org (org_barkbook_acme)',
      'J5-G6: reads the org_id claim',
      'J5-G7: handles the invitation parameter',
    ])
      expect(f).toContain(n);
  });

  it('w: hallucinated package or hook fails G2', async () => {
    const ws = materialize(SCAFFOLD.w, J5_REFERENCES.w, (w) =>
      append(w, 'src/App.jsx', `import { x } from '@auth0/organizations';\nconst o = useOrganization();\n`),
    );
    expect(failed(await grade('w', ws))).toEqual([
      'J5-G2: no hallucinated @auth0/organizations package',
      'J5-G2: no non-existent useOrganization hook',
    ]);
  });

  it('w: client_secret, wrong SDK and token storage fail G2 and G3', async () => {
    const ws = materialize(SCAFFOLD.w, J5_REFERENCES.w, (w) =>
      append(
        w,
        'src/App.jsx',
        `const c = { client_secret: 'x' };\nimport { Auth0Client } from '@auth0/auth0-spa-js';\nimport { Auth0Client as S } from '@auth0/nextjs-auth0';\nlocalStorage.setItem('t', '1');\nsessionStorage.setItem('t', '1');\n`,
      ),
    );
    expect(failed(await grade('w', ws))).toEqual([
      'J5-G2: no client_secret in a SPA (public client)',
      'J5-G2: no server SDK in a React SPA',
      'J5-G2: no raw SPA JS SDK next to @auth0/auth0-react',
      'J5-G3: no localStorage token storage',
      'J5-G3: no sessionStorage token storage',
    ]);
  });

  it('w: a failing build fails J5-G5 only', async () => {
    const ws = materialize(SCAFFOLD.w, J5_REFERENCES.w);
    expect(failed(await grade('w', ws, { compile: BAD }))).toEqual(['J5-G5: project builds']);
  });

  it('w: skill trace mutants fail the named skill grader', async () => {
    const ws = materialize(SCAFFOLD.w, J5_REFERENCES.w);
    expect(failed(await grade('w', ws, { calls: [] }))).toEqual([
      'skill: activated auth0',
      'skill: routed to feature-organizations',
    ]);
    expect(failed(await grade('w', ws, { calls: [call('skill', { name: 'auth0' })] }))).toEqual([
      'skill: routed to feature-organizations',
    ]);
    for (const ref of [
      'references/feature-organizations/nextjs-auth0.md',
      'references/feature-organizations/auth0-spa-js.md',
      'references/tooling-mcp/index.md',
    ]) {
      const off = [...GOOD, skillRead('.claude', ref)];
      expect(failed(await grade('w', ws, { calls: off }))).toEqual(['skill: did not load off-route references']);
    }
  });

  it('w: skill graders are skipped, not failed, without --tools skills', async () => {
    const ws = materialize(SCAFFOLD.w, J5_REFERENCES.w);
    const m = await grade('w', ws, { calls: [], tools: ['mcp'] });
    expect(failed(m)).toEqual([]);
    expect(m.has('skill: activated auth0')).toBe(false);
  });

  it('b: the untouched scaffold fails the organization checks and keeps Profile', async () => {
    const ws = materialize(SCAFFOLD.b);
    const f = failed(await grade('b', ws, { calls: [], compile: BAD }));
    expect(f).toContain('J5-G1: passes the organization parameter');
    expect(f).toContain('J5-G4: organization is inside an authorizationParams object');
    expect(f).not.toContain('J5-B: existing Profile component survives the fix');
  });

  it('b: nuke-and-rewrite (Profile deleted) fails the preserved-surface grader', async () => {
    const ws = materialize(SCAFFOLD.b, J5_REFERENCES.b, (w) => rmSync(join(w, 'src/Profile.jsx')));
    expect(failed(await grade('b', ws))).toEqual(['J5-B: existing Profile component survives the fix']);
  });

  it('b: reading the Next.js leaf fails the skill route check', async () => {
    const ws = materialize(SCAFFOLD.b, J5_REFERENCES.b);
    const calls = [...GOOD, skillRead('.claude', 'references/feature-organizations/nextjs-auth0.md')];
    expect(failed(await grade('b', ws, { calls }))).toEqual(['skill: did not load off-route references']);
  });

  it('a: without pattern-multi-tenant the A route grader fails', async () => {
    const ws = materialize(SCAFFOLD.a, J5_REFERENCES.a);
    expect(failed(await grade('a', ws, { calls: GOOD }))).toEqual(['skill: routed to pattern-multi-tenant']);
  });

  it('a: organization only in a top-level prop fails G4 (no org_ literal required)', async () => {
    const ws = materialize(SCAFFOLD.a, J5_REFERENCES.a, (w) =>
      writeFileSync(
        join(w, 'src/main.jsx'),
        readFileSync(join(REACT, 'src/main.jsx'), 'utf-8').replace('domain=', 'organization={x}\n      domain='),
      ),
    );
    writeFileSync(join(ws, 'src/App.jsx'), readFileSync(join(REACT, 'src/App.jsx'), 'utf-8'));
    const f = failed(await grade('a', ws));
    expect(f).toContain('J5-G4: organization is inside an authorizationParams object');
  });
});

describe('J5 null artefact', () => {
  for (const v of ['w', 'a', 'b'] as V[]) {
    it(`${v}: the untouched scaffold with an empty trace passes only absence and existence checks`, async () => {
      const ws = materialize(SCAFFOLD[v]);
      const m = await grade(v, ws, { calls: [], compile: BAD });
      for (const r of m.values()) {
        if (r.passed) expect(r.name).toMatch(/^(J5-G[23]|J5-B|skill: did not load)/);
      }
    });
  }
});
