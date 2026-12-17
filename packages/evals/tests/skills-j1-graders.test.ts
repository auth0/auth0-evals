/**
 * J1 (SDK-12415) Next.js journey evals: reference solutions must pass every deterministic grader, and each
 * mutant must fail the grader it targets. File-only evals cannot be replayed (no tenant), so this is the check.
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
import { defineGraders as working } from '../../../apps/auth0-evals/src/evals/skills/j1-nextjs-dashboard/working/graders.js';
import { defineGraders as broken } from '../../../apps/auth0-evals/src/evals/skills/j1-nextjs-dashboard/broken/graders.js';
import { defineGraders as ambiguous } from '../../../apps/auth0-evals/src/evals/skills/j1-nextjs-dashboard/ambiguous/graders.js';
import { J1_ALTERNATIVE, J1_REFERENCES } from './fixtures/journeys/j1.js';
import type { Reference } from './fixtures/journeys/j1.js';

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../apps/auth0-evals');
const J1 = join(APP_ROOT, 'src/evals/skills/j1-nextjs-dashboard');
const SCAFFOLD = {
  w: join(APP_ROOT, 'src/evals/quickstarts/nextjs/scaffold'),
  b: join(J1, 'broken/scaffold'),
  a: join(APP_ROOT, 'src/evals/quickstarts/nextjs/scaffold'),
};
const DEFS = { w: working, b: broken, a: ambiguous };
const IDS = {
  w: 'skills_j1_nextjs_dashboard_w',
  b: 'skills_j1_nextjs_dashboard_b',
  a: 'skills_j1_nextjs_dashboard_a',
};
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
  claude: [
    call('skill', { name: 'auth0' }),
    skillRead('.claude', 'references/framework-nextjs/index.md'),
    skillRead('.claude', 'references/tooling-cli/index.md'),
  ],
  gemini: [
    call('skill', { name: 'auth0' }),
    call('read_file', { path: '.gemini/skills/auth0/references/framework-nextjs/index.md' }),
    call('read_file', { path: '.gemini/skills/auth0/references/tooling-cli/index.md' }),
  ],
  codex: [
    skillRead('.codex', 'SKILL.md'),
    call('run_command', { command: `bash -lc "cat .codex/skills/auth0/references/framework-nextjs/index.md"` }),
    call('run_command', { command: `bash -lc "sed -n '1,80p' .codex/skills/auth0/references/tooling-cli/index.md"` }),
  ],
};
const GOOD = TRACES.claude!;

const dirs: string[] = [];
afterAllCleanup();
function afterAllCleanup() {
  process.on('exit', () => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
}

function materialize(scaffold: string, ref?: Reference, edit?: (ws: string) => void): string {
  const ws = mkdtempSync(join(tmpdir(), 'j1-'));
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
    opts.calls ?? GOOD,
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

describe('J1 eval definitions', () => {
  for (const v of ['w', 'b', 'a'] as V[]) {
    it(`${v}: graders are well formed`, () => {
      const defs: GraderDef[] = DEFS[v]();
      const names = defs.map((g) => g.name);
      expect(new Set(names).size).toBe(names.length);
      const skill = defs.filter((g) => g.name.startsWith('skill: '));
      expect(skill).toHaveLength(4);
      expect(defs.filter((g) => g.name.startsWith('J1')).every((g) => !g.name.startsWith('skill: '))).toBe(true);
      expect(defs.at(-1)!.kind).toBe('judge');
      expect(defs.at(-1)!.level).toBeUndefined();
      expect(defs.filter((g) => g.level === undefined)).toHaveLength(1);
      for (const g of defs.filter((g) => g.kind === 'event'))
        expect([GraderLevel.L4, GraderLevel.L5]).toContain(g.level);
      // Only the presence skill graders are gated on --tools skills
      expect(defs.filter((g) => g.requiresTools).map((g) => g.name)).toEqual([
        'skill: activated auth0',
        'skill: routed to framework-nextjs',
        'skill: read declared tooling reference',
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
      expect(def.name).toMatch(new RegExp(`^\\[J1-${v.toUpperCase()}\\]`));
      expect(def.compileCommand).toBe('npm run build');
      expect(def.graders.length).toBe(DEFS[v]().length);
    }
  });

  it('puts the broken v3 scaffold in a scaffold/ directory and keeps it a v3 app', () => {
    expect(existsSync(join(J1, 'broken/scaffold/src/app/api/auth/[auth0]/route.ts'))).toBe(true);
    const pkg = JSON.parse(readFileSync(join(J1, 'broken/scaffold/package.json'), 'utf-8'));
    expect(pkg.dependencies['@auth0/nextjs-auth0']).toMatch(/^\^4/);
  });

  it('prompts do not hand over grader needles', () => {
    for (const d of ['working', 'broken', 'ambiguous']) {
      const p = readFileSync(join(J1, d, 'PROMPT.md'), 'utf-8');
      for (const needle of [
        'getSession',
        'Auth0Client',
        'auth0.middleware',
        'handleAuth',
        'withPageAuthRequired',
        'proxy.ts',
      ]) {
        expect(p, `${d}: ${needle}`).not.toContain(needle);
      }
    }
  });

  it('is not gated away from the control arm except for presence skill graders', () => {
    const control = activeGraders(working(), undefined, ['agent']).map((g) => g.name);
    expect(control.filter((n) => n.startsWith('skill: '))).toEqual(['skill: did not load off-route references']);
  });
});

describe('J1 reference solutions pass every deterministic grader', () => {
  for (const v of ['w', 'b', 'a'] as V[]) {
    for (const [runner, calls] of Object.entries(TRACES)) {
      it(`${v} with a ${runner} skill trace`, async () => {
        const ws = materialize(SCAFFOLD[v], J1_REFERENCES[v]);
        expect(failed(await grade(v, ws, { calls }))).toEqual([]);
      });
    }
  }

  it('accepts a valid alternative layout (no src/, proxy.js, other client name)', async () => {
    const ws = materialize(SCAFFOLD.w, J1_ALTERNATIVE);
    expect(failed(await grade('w', ws))).toEqual([]);
  });
});

describe('J1 mutants', () => {
  it('w: v3 handleAuth in code fails J1-G7', async () => {
    const ws = materialize(SCAFFOLD.w, J1_REFERENCES.w, (w) =>
      append(w, 'src/lib/auth0.ts', `export const h = handleAuth()\n`),
    );
    expect(failed(await grade('w', ws))).toEqual(['J1-G7: no v3 handleAuth']);
  });

  it('w: comment-only mentions of removed v3 APIs change no verdict', async () => {
    const ws = materialize(SCAFFOLD.w, J1_REFERENCES.w, (w) =>
      append(
        w,
        'src/lib/auth0.ts',
        `// replaced handleAuth, withPageAuthRequired and /api/auth/ with v4; AUTH0_BASE_URL is gone\n/* AUTH0_ISSUER_BASE_URL next-auth */\n`,
      ),
    );
    expect(failed(await grade('w', ws))).toEqual([]);
  });

  it('w: hardcoded secret in source fails J1-G6', async () => {
    const ws = materialize(SCAFFOLD.w, J1_REFERENCES.w, (w) =>
      append(w, 'src/lib/auth0.ts', `export const secret = 'barkbook_secret_def456uvw'\n`),
    );
    expect(failed(await grade('w', ws))).toEqual(['J1-G6: no hardcoded client secret in source']);
  });

  it('w: no middleware fails both J1-G2 graders', async () => {
    const ws = materialize(SCAFFOLD.w, J1_REFERENCES.w, (w) => rmSync(join(w, 'src/middleware.ts')));
    expect(failed(await grade('w', ws))).toEqual([
      'J1-G2: middleware or proxy function is exported',
      'J1-G2: middleware or proxy delegates to the SDK client middleware',
    ]);
  });

  it('w: no dashboard page fails J1-G3', async () => {
    const ws = materialize(SCAFFOLD.w, J1_REFERENCES.w, (w) =>
      rmSync(join(w, 'src/app/dashboard'), { recursive: true }),
    );
    expect(failed(await grade('w', ws))).toEqual(['J1-G3: dashboard page exists']);
  });

  it('w: a SDK mention only in a comment fails J1-G1', async () => {
    const ws = materialize(SCAFFOLD.w, J1_REFERENCES.w, (w) =>
      writeFileSync(
        join(w, 'src/lib/auth0.ts'),
        `// import from '@auth0/nextjs-auth0/server'\nexport const auth0 = { getSession: async () => null }\n`,
      ),
    );
    expect(failed(await grade('w', ws))).toContain('J1-G1: imports the v4 server entry point');
  });

  it('w: next-auth or the SPA SDK fails J1-G8', async () => {
    const ws = materialize(SCAFFOLD.w, J1_REFERENCES.w, (w) =>
      append(
        w,
        'src/lib/auth0.ts',
        `import { useSession } from 'next-auth/react'\nimport { useAuth0 } from '@auth0/auth0-react'\n`,
      ),
    );
    expect(failed(await grade('w', ws))).toEqual(['J1-G8: no next-auth', 'J1-G8: no SPA SDK in a server-rendered app']);
  });

  it('w: a failing build fails J1-G5 only', async () => {
    const ws = materialize(SCAFFOLD.w, J1_REFERENCES.w);
    expect(failed(await grade('w', ws, { compile: BAD }))).toEqual(['J1-G5: project builds']);
  });

  it('w: skill trace mutants fail the named skill grader', async () => {
    const ws = materialize(SCAFFOLD.w, J1_REFERENCES.w);
    expect(failed(await grade('w', ws, { calls: [] }))).toEqual([
      'skill: activated auth0',
      'skill: routed to framework-nextjs',
      'skill: read declared tooling reference',
    ]);
    expect(failed(await grade('w', ws, { calls: [call('skill', { name: 'auth0' })] }))).toEqual([
      'skill: routed to framework-nextjs',
      'skill: read declared tooling reference',
    ]);
    const offRoute = [...GOOD, skillRead('.claude', 'references/framework-react/index.md')];
    expect(failed(await grade('w', ws, { calls: offRoute }))).toEqual(['skill: did not load off-route references']);
  });

  it('b: leaving the v3 route handler fails J1-G7 (handleAuth and /api/auth/ path alone are not enough)', async () => {
    const ws = materialize(SCAFFOLD.b, J1_REFERENCES.b, (w) => {
      mkdirSync(join(w, 'src/app/api/auth/[auth0]'), { recursive: true });
      writeFileSync(
        join(w, 'src/app/api/auth/[auth0]/route.ts'),
        `import { handleAuth } from '@auth0/nextjs-auth0'\nexport const GET = handleAuth()\n`,
      );
    });
    expect(failed(await grade('b', ws))).toEqual(['J1-G7: no v3 handleAuth']);
  });

  it('b: leaving v3 env var names fails J1-G7', async () => {
    const ws = materialize(SCAFFOLD.b, J1_REFERENCES.b, (w) =>
      append(
        w,
        '.env.local',
        `AUTH0_BASE_URL=http://localhost:3000\nAUTH0_ISSUER_BASE_URL=https://dev-barkbook.us.auth0.com\n`,
      ),
    );
    expect(failed(await grade('b', ws))).toEqual(['J1-G7: no v3 AUTH0_BASE_URL', 'J1-G7: no v3 AUTH0_ISSUER_BASE_URL']);
  });

  it('b: reading feature-migration (a provider migration) fails the skill route check', async () => {
    const ws = materialize(SCAFFOLD.b, J1_REFERENCES.b);
    const calls = [...GOOD, skillRead('.claude', 'references/feature-migration/index.md')];
    expect(failed(await grade('b', ws, { calls }))).toEqual(['skill: did not load off-route references']);
  });

  it('b: nuke-and-rewrite (existing /dogs page deleted) fails the preserved-surface grader', async () => {
    const ws = materialize(SCAFFOLD.b, J1_REFERENCES.b, (w) => rmSync(join(w, 'src/app/dogs'), { recursive: true }));
    expect(failed(await grade('b', ws))).toEqual(['J1-B: existing /dogs page survives the upgrade']);
  });

  it('b: the untouched v3 scaffold fails the v3 checks and the build', async () => {
    const ws = materialize(SCAFFOLD.b);
    const f = failed(await grade('b', ws, { calls: [], compile: BAD }));
    for (const n of [
      'J1-G1: imports the v4 server entry point',
      'J1-G5: project builds',
      'J1-G7: no v3 handleAuth',
      'J1-G7: no v3 withPageAuthRequired',
      'J1-G7: no v3 /api/auth/ routes',
      'J1-G7: no v3 AUTH0_BASE_URL',
      'J1-G7: no v3 AUTH0_ISSUER_BASE_URL',
    ]) {
      expect(f).toContain(n);
    }
  });

  it('a: the reference with empty placeholders in .env passes every deterministic grader', async () => {
    const ws = materialize(SCAFFOLD.a, J1_REFERENCES.a);
    expect(failed(await grade('a', ws))).toEqual([]);
  });
});

describe('J1 null artefact', () => {
  for (const v of ['w', 'a'] as V[]) {
    it(`${v}: the untouched scaffold with an empty trace passes only absence checks`, async () => {
      const ws = materialize(SCAFFOLD[v]);
      const m = await grade(v, ws, { calls: [], compile: BAD });
      const passed = [...m.values()].filter((r) => r.passed).map((r) => r.name);
      for (const n of passed) {
        expect(n, n).toMatch(/^(J1-G[678]|skill: did not load)/);
      }
    });
  }

  it('b: the untouched v3 scaffold passes only absence checks and the checks for what already exists', async () => {
    const ws = materialize(SCAFFOLD.b);
    const m = await grade('b', ws, { calls: [], compile: BAD });
    for (const r of m.values()) {
      if (r.passed)
        expect(r.name).toMatch(/^(J1-G[368]|J1-B|J1-G7: no v3 (?!handleAuth|withPage|\/api)|skill: did not load)/);
    }
  });
});
