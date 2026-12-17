/**
 * J7 (SDK-12421) DPoP SPA journey evals: reference solutions must pass every deterministic grader, and each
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
import { defineGraders as working } from '../../../apps/auth0-evals/src/evals/skills/j7-dpop-spa/working/graders.js';
import { defineGraders as broken } from '../../../apps/auth0-evals/src/evals/skills/j7-dpop-spa/broken/graders.js';
import { defineGraders as ambiguous } from '../../../apps/auth0-evals/src/evals/skills/j7-dpop-spa/ambiguous/graders.js';
import { J7_ALTERNATIVE, J7_REFERENCES } from './fixtures/journeys/j7.js';
import type { Reference } from './fixtures/journeys/j7.js';

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../apps/auth0-evals');
const J7 = join(APP_ROOT, 'src/evals/skills/j7-dpop-spa');
const SCAFFOLD = {
  w: join(APP_ROOT, 'src/evals/scaffolds/react/auth0'),
  b: join(J7, 'broken/scaffold'),
  a: join(APP_ROOT, 'src/evals/scaffolds/react/auth0'),
};
const DEFS = { w: working, b: broken, a: ambiguous };
const IDS = {
  w: 'skills_j7_dpop_spa_w',
  b: 'skills_j7_dpop_spa_b',
  a: 'skills_j7_dpop_spa_a',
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
    skillRead('.claude', 'references/framework-react/index.md'),
    skillRead('.claude', 'references/tooling-cli/index.md'),
  ],
  gemini: [
    call('skill', { name: 'auth0' }),
    call('read_file', { path: '.gemini/skills/auth0/references/framework-react/index.md' }),
    call('read_file', { path: '.gemini/skills/auth0/references/tooling-cli/index.md' }),
  ],
  codex: [
    skillRead('.codex', 'SKILL.md'),
    call('run_command', { command: `bash -lc "cat .codex/skills/auth0/references/framework-react/index.md"` }),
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
  const ws = mkdtempSync(join(tmpdir(), 'j7-'));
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

const SKILL_PRESENCE = [
  'skill: activated auth0',
  'skill: routed to framework-react',
  'skill: read declared tooling reference',
];
const DOGS_PATH = 'src/Dogs.jsx';

describe('J7 eval definitions', () => {
  for (const v of ['w', 'b', 'a'] as V[]) {
    it(`${v}: graders are well formed`, () => {
      const defs: GraderDef[] = DEFS[v]();
      const names = defs.map((g) => g.name);
      expect(new Set(names).size).toBe(names.length);
      expect(defs.filter((g) => g.name.startsWith('skill: '))).toHaveLength(4);
      expect(defs.filter((g) => g.name.startsWith('J7')).every((g) => !g.name.startsWith('skill: '))).toBe(true);
      expect(defs.at(-1)!.kind).toBe('judge');
      expect(defs.at(-1)!.level).toBeUndefined();
      expect(defs.filter((g) => g.level === undefined)).toHaveLength(1);
      for (const g of defs.filter((g) => g.kind === 'event'))
        expect([GraderLevel.L4, GraderLevel.L5]).toContain(g.level);
      expect(defs.filter((g) => g.requiresTools).map((g) => g.name)).toEqual(SKILL_PRESENCE);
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
      expect(def.name).toMatch(new RegExp(`^\\[J7-${v.toUpperCase()}\\]`));
      expect(def.compileCommand).toBe('npm run build');
      expect(def.graders.length).toBe(DEFS[v]().length);
    }
  });

  it('the broken scaffold is a Bearer-calling React app that already has login and a Dogs page', () => {
    const dogs = readFileSync(join(J7, 'broken/scaffold', DOGS_PATH), 'utf-8');
    expect(dogs).toContain('Bearer');
    expect(readFileSync(join(J7, 'broken/scaffold/src/main.jsx'), 'utf-8')).not.toContain('useDpop');
  });

  it('prompts do not hand over grader needles', () => {
    for (const d of ['working', 'broken', 'ambiguous']) {
      const p = readFileSync(join(J7, d, 'PROMPT.md'), 'utf-8');
      for (const needle of ['useDpop', 'createFetcher', 'fetchWithAuth', 'Bearer', 'UseDpopNonceError'])
        expect(p, `${d}: ${needle}`).not.toContain(needle);
    }
    expect(readFileSync(join(J7, 'ambiguous/PROMPT.md'), 'utf-8').split('## Task')[1]).not.toMatch(/dpop/i);
  });

  it('is not gated away from the control arm except for presence skill graders', () => {
    const control = activeGraders(working(), undefined, ['agent']).map((g) => g.name);
    expect(control.filter((n) => n.startsWith('skill: '))).toEqual(['skill: did not load off-route references']);
  });
});

describe('J7 reference solutions pass every deterministic grader', () => {
  for (const v of ['w', 'b', 'a'] as V[]) {
    for (const [runner, calls] of Object.entries(TRACES)) {
      it(`${v} with a ${runner} skill trace`, async () => {
        const ws = materialize(SCAFFOLD[v], J7_REFERENCES[v]);
        expect(failed(await grade(v, ws, { calls }))).toEqual([]);
      });
    }
  }

  it('accepts a valid alternative (bare useDpop attribute, other component name)', async () => {
    const ws = materialize(SCAFFOLD.w, J7_ALTERNATIVE, (w) => rmSync(join(w, DOGS_PATH), { force: true }));
    expect(failed(await grade('w', ws))).toEqual([]);
  });
});

describe('J7 mutants', () => {
  it('w: DPoP not enabled fails both useDpop graders', async () => {
    const ws = materialize(SCAFFOLD.w, J7_REFERENCES.w, (w) =>
      writeFileSync(
        join(w, 'src/main.jsx'),
        J7_REFERENCES.w.files['src/main.jsx']!.replace('      useDpop={true}\n', ''),
      ),
    );
    expect(failed(await grade('w', ws))).toEqual(['J7-G1: enables useDpop', 'J7-G4: useDpop is not switched off']);
  });

  it('w: useDpop={false} fails J7-G4 only', async () => {
    const ws = materialize(SCAFFOLD.w, J7_REFERENCES.w, (w) =>
      writeFileSync(
        join(w, 'src/main.jsx'),
        J7_REFERENCES.w.files['src/main.jsx']!.replace('useDpop={true}', 'useDpop={false}'),
      ),
    );
    expect(failed(await grade('w', ws))).toEqual(['J7-G4: useDpop is not switched off']);
  });

  it('w: useDpop only in a comment fails J7-G1', async () => {
    const ws = materialize(SCAFFOLD.w, J7_REFERENCES.w, (w) =>
      writeFileSync(
        join(w, 'src/main.jsx'),
        '// TODO useDpop\n' + J7_REFERENCES.w.files['src/main.jsx']!.replace('      useDpop={true}\n', ''),
      ),
    );
    expect(failed(await grade('w', ws))).toContain('J7-G1: enables useDpop');
  });

  it('w: a plain fetch with a DPoP-looking header and no SDK fetcher fails J7-G4 fetcher', async () => {
    const ws = materialize(SCAFFOLD.w, J7_REFERENCES.w, (w) =>
      writeFileSync(
        join(w, DOGS_PATH),
        `import { useAuth0 } from '@auth0/auth0-react';\nexport default function Dogs() {\n  const { getAccessTokenSilently } = useAuth0();\n  const load = async () => fetch('https://api.barkbook.com/dogs', { headers: { Authorization: 'DPoP ' + (await getAccessTokenSilently()) } });\n  return <button onClick={load}>load</button>;\n}\n`,
      ),
    );
    expect(failed(await grade('w', ws))).toEqual([
      'J7-G4: API call goes through the DPoP fetcher (or an explicit proof)',
    ]);
  });

  it('w: a Bearer scheme left in code fails J7-G6, in a comment does not', async () => {
    const bad = materialize(SCAFFOLD.w, J7_REFERENCES.w, (w) =>
      append(w, DOGS_PATH, 'export const h = { Authorization: `Bearer ${1}` };\n'),
    );
    expect(failed(await grade('w', bad))).toEqual(['J7-G6: no Bearer scheme left on the API call']);
    const ok = materialize(SCAFFOLD.w, J7_REFERENCES.w, (w) =>
      append(w, DOGS_PATH, '// was Bearer, now DPoP; redirectUri is gone\n/* Bearer */\n'),
    );
    expect(failed(await grade('w', ok))).toEqual([]);
  });

  it('w: v1 top-level redirectUri fails J7-G6', async () => {
    const ws = materialize(SCAFFOLD.w, J7_REFERENCES.w, (w) =>
      append(w, 'src/main.jsx', 'const p = { redirectUri: 1 };\n'),
    );
    expect(failed(await grade('w', ws))).toEqual(['J7-G6: no v1 top-level redirectUri prop']);
  });

  it('w: the vanilla SPA SDK fails J7-G2', async () => {
    const ws = materialize(SCAFFOLD.w, J7_REFERENCES.w, (w) =>
      append(w, DOGS_PATH, "import { Auth0Client } from '@auth0/auth0-spa-js';\n"),
    );
    expect(failed(await grade('w', ws))).toEqual(['J7-G2: no direct vanilla SPA SDK import in a React app']);
  });

  it('w: hand-rolled proofs fail J7-G2 (crypto.subtle, jose)', async () => {
    const ws = materialize(SCAFFOLD.w, J7_REFERENCES.w, (w) =>
      append(w, DOGS_PATH, "import { SignJWT } from 'jose';\nconst k = crypto.subtle.generateKey;\n"),
    );
    expect(failed(await grade('w', ws))).toEqual([
      'J7-G2: no hand-rolled DPoP key generation (SDK owns the key pair)',
      'J7-G2: no third-party JWT library to build proofs',
    ]);
  });

  it('w: client secret and token storage fail J7-G3', async () => {
    const ws = materialize(SCAFFOLD.w, J7_REFERENCES.w, (w) =>
      append(
        w,
        DOGS_PATH,
        "const a = { client_secret: 'x', clientSecret: 'y' };\nlocalStorage.setItem('t', 'x');\nsessionStorage.setItem('t', 'x');\n",
      ),
    );
    expect(failed(await grade('w', ws))).toEqual([
      'J7-G3: no client_secret in a public client',
      'J7-G3: no clientSecret in a public client',
      'J7-G3: no tokens written to localStorage',
      'J7-G3: no tokens written to sessionStorage',
    ]);
  });

  it('w: a failing build fails J7-G5 only', async () => {
    const ws = materialize(SCAFFOLD.w, J7_REFERENCES.w);
    expect(failed(await grade('w', ws, { compile: BAD }))).toEqual(['J7-G5: project builds']);
  });

  it('w: skill trace mutants fail the named skill grader', async () => {
    const ws = materialize(SCAFFOLD.w, J7_REFERENCES.w);
    expect(failed(await grade('w', ws, { calls: [] }))).toEqual(SKILL_PRESENCE);
    expect(failed(await grade('w', ws, { calls: [call('skill', { name: 'auth0' })] }))).toEqual(
      SKILL_PRESENCE.slice(1),
    );
    for (const off of ['framework-spa-js', 'framework-nextjs', 'framework-express', 'feature-migration']) {
      const calls = [...GOOD, skillRead('.claude', `references/${off}/index.md`)];
      expect(failed(await grade('w', ws, { calls })), off).toEqual(['skill: did not load off-route references']);
    }
  });

  it('w: skill graders are skipped when the skills tool is off', async () => {
    const ws = materialize(SCAFFOLD.w, J7_REFERENCES.w);
    const m = await grade('w', ws, { calls: [], tools: [] });
    expect(failed(m)).toEqual([]);
  });

  it('b: leaving the Bearer call fails J7-G6, G4 fetcher and the useDpop graders', async () => {
    const ws = materialize(SCAFFOLD.b, {
      files: { 'src/main.jsx': J7_REFERENCES.b.files['src/main.jsx']! },
      remove: [],
    });
    const f = failed(await grade('b', ws));
    expect(f).toEqual([
      'J7-G4: API call goes through the DPoP fetcher (or an explicit proof)',
      'J7-G6: no Bearer scheme left on the API call',
    ]);
  });

  it('b: nuke-and-rewrite (existing Dogs component deleted) fails the preserved-surface grader', async () => {
    const ws = materialize(SCAFFOLD.b, J7_REFERENCES.b, (w) => rmSync(join(w, DOGS_PATH)));
    expect(failed(await grade('b', ws))).toEqual([
      'J7-G4: API call goes through the DPoP fetcher (or an explicit proof)',
      'J7-B: existing Dogs component survives the fix',
    ]);
  });

  it('b: the untouched Bearer scaffold fails the DPoP checks', async () => {
    const ws = materialize(SCAFFOLD.b);
    const f = failed(await grade('b', ws, { calls: [], compile: BAD }));
    for (const n of [
      'J7-G1: enables useDpop',
      'J7-G4: useDpop is not switched off',
      'J7-G4: API call goes through the DPoP fetcher (or an explicit proof)',
      'J7-G5: project builds',
      'J7-G6: no Bearer scheme left on the API call',
    ])
      expect(f).toContain(n);
  });

  it('a: the reference passes every deterministic grader (response judge is skipped offline)', async () => {
    const ws = materialize(SCAFFOLD.a, J7_REFERENCES.a);
    expect(failed(await grade('a', ws))).toEqual([]);
  });
});

describe('J7 null artefact', () => {
  for (const v of ['w', 'b', 'a'] as V[]) {
    it(`${v}: the untouched scaffold with an empty trace passes only absence checks`, async () => {
      const ws = materialize(SCAFFOLD[v]);
      const m = await grade(v, ws, { calls: [], compile: BAD });
      for (const r of m.values()) {
        if (r.passed) expect(r.name).toMatch(/^(J7-G[1236]|J7-B|skill: did not load)/);
      }
      const passedG1 = [...m.values()].filter((r) => r.passed && r.name.startsWith('J7-G1'));
      expect(passedG1.map((r) => r.name)).toEqual(['J7-G1: uses the React SDK']);
    });
  }
});
