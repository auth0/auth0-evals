/**
 * J4 (SDK-12418) FastAPI journey evals: reference solutions must pass every deterministic grader, and each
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
import { defineGraders as working } from '../../../apps/auth0-evals/src/evals/skills/j4-fastapi-api/working/graders.js';
import { defineGraders as broken } from '../../../apps/auth0-evals/src/evals/skills/j4-fastapi-api/broken/graders.js';
import { defineGraders as ambiguous } from '../../../apps/auth0-evals/src/evals/skills/j4-fastapi-api/ambiguous/graders.js';
import { J4_ALTERNATIVE, J4_REFERENCES } from './fixtures/journeys/j4.js';
import type { Reference } from './fixtures/journeys/j4.js';

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../apps/auth0-evals');
const J4 = join(APP_ROOT, 'src/evals/skills/j4-fastapi-api');
const QUICKSTART = join(APP_ROOT, 'src/evals/quickstarts/fastapi/scaffold');
const SCAFFOLD = { w: QUICKSTART, b: join(J4, 'broken/scaffold'), a: QUICKSTART };
const DEFS = { w: working, b: broken, a: ambiguous };
const IDS = { w: 'skills_j4_fastapi_api_w', b: 'skills_j4_fastapi_api_b', a: 'skills_j4_fastapi_api_a' };
type V = 'w' | 'b' | 'a';

const OK: CompileResult = { ok: true, exitCode: 0, signal: null, output: '' };
const BAD: CompileResult = { ok: false, exitCode: 1, signal: null, output: 'SyntaxError' };
const call = (name: string, args: Record<string, unknown>): EventToolCall => ({
  name,
  args,
  result: '',
  causedError: false,
});
const skillRead = (root: string, rel: string) => call('read_file', { path: `/tmp/ws/${root}/skills/auth0/${rel}` });

const W_TRACES: Record<string, EventToolCall[]> = {
  claude: [
    call('skill', { name: 'auth0' }),
    skillRead('.claude', 'references/framework-fastapi-api/index.md'),
    skillRead('.claude', 'references/tooling-cli/index.md'),
  ],
  gemini: [
    call('skill', { name: 'auth0' }),
    call('read_file', { path: '.gemini/skills/auth0/references/framework-fastapi-api/index.md' }),
    call('read_file', { path: '.gemini/skills/auth0/references/tooling-mcp/index.md' }),
  ],
  codex: [
    skillRead('.codex', 'SKILL.md'),
    call('run_command', { command: `bash -lc "cat .codex/skills/auth0/references/framework-fastapi-api/index.md"` }),
    call('run_command', { command: `bash -lc "sed -n '1,80p' .codex/skills/auth0/references/tooling-cli/index.md"` }),
  ],
};
const B_TRACE = [
  call('skill', { name: 'auth0' }),
  skillRead('.claude', 'references/pattern-common-errors/index.md'),
  skillRead('.claude', 'references/framework-fastapi-api/index.md'),
];
const A_TRACE = [call('skill', { name: 'auth0' })];
const GOOD: Record<V, EventToolCall[]> = { w: W_TRACES.claude!, b: B_TRACE, a: A_TRACE };

const dirs: string[] = [];
process.on('exit', () => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function materialize(scaffold: string, ref?: Reference, edit?: (ws: string) => void): string {
  const ws = mkdtempSync(join(tmpdir(), 'j4-'));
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
    opts.calls ?? GOOD[v],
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

describe('J4 eval definitions', () => {
  const SKILL_COUNT = { w: 4, b: 4, a: 1 };
  const GATED = {
    w: ['skill: activated auth0', 'skill: routed to framework-fastapi-api', 'skill: read declared tooling reference'],
    b: ['skill: activated auth0', 'skill: routed to framework-fastapi-api', 'skill: read pattern-common-errors'],
    a: ['skill: activated auth0'],
  };
  for (const v of ['w', 'b', 'a'] as V[]) {
    it(`${v}: graders are well formed`, () => {
      const defs: GraderDef[] = DEFS[v]();
      const names = defs.map((g) => g.name);
      expect(new Set(names).size).toBe(names.length);
      expect(defs.filter((g) => g.name.startsWith('skill: '))).toHaveLength(SKILL_COUNT[v]);
      expect(defs.filter((g) => g.name.startsWith('J4')).every((g) => !g.name.startsWith('skill: '))).toBe(true);
      expect(defs.at(-1)!.kind).toBe('judge');
      expect(defs.at(-1)!.level).toBeUndefined();
      expect(defs.filter((g) => g.level === undefined)).toHaveLength(1);
      for (const g of defs.filter((g) => g.kind === 'event'))
        expect([GraderLevel.L4, GraderLevel.L5]).toContain(g.level);
      expect(defs.filter((g) => g.requiresTools).map((g) => g.name)).toEqual(GATED[v]);
    });
  }

  it('is discovered and loaded with category skills, the auth0 skill and py_compile', async () => {
    const configs = discoverEvals('src/evals', APP_ROOT);
    for (const v of ['w', 'b', 'a'] as V[]) {
      const cfg = configs.find((c) => c.id === IDS[v]);
      expect(cfg, IDS[v]).toBeDefined();
      const def = await loadEval(cfg!, APP_ROOT);
      expect(def.category).toBe('skills');
      expect(def.skills).toEqual(['auth0']);
      expect(def.name).toMatch(new RegExp(`^\\[J4-${v.toUpperCase()}\\]`));
      expect(def.compileCommand).toBe('.venv/bin/python -m py_compile main.py');
      expect(def.graders.length).toBe(DEFS[v]().length);
    }
  });

  it('the broken scaffold is a working FastAPI app with the old audience and hardcoded domain', () => {
    const main = readFileSync(join(J4, 'broken/scaffold/main.py'), 'utf-8');
    expect(main).toContain('Auth0FastAPI(');
    expect(main).toContain('legacy.barkbook.dev');
    expect(main).toContain('/api/messages');
    expect(readFileSync(join(J4, 'broken/scaffold/requirements.txt'), 'utf-8')).toContain('auth0-fastapi-api');
  });

  it('prompts do not hand over grader needles', () => {
    for (const d of ['working', 'broken', 'ambiguous']) {
      const p = readFileSync(join(J4, d, 'PROMPT.md'), 'utf-8');
      for (const needle of ['Auth0FastAPI', 'require_auth', 'auth0-fastapi-api', 'fastapi_plugin', 'python-jose']) {
        expect(p, `${d}: ${needle}`).not.toContain(needle);
      }
    }
  });

  it('is not gated away from the control arm except for presence skill graders', () => {
    const control = activeGraders(working(), undefined, ['agent']).map((g) => g.name);
    expect(control.filter((n) => n.startsWith('skill: '))).toEqual(['skill: did not load off-route references']);
  });
});

describe('J4 reference solutions pass every deterministic grader', () => {
  for (const [runner, calls] of Object.entries(W_TRACES)) {
    it(`w with a ${runner} skill trace`, async () => {
      const ws = materialize(SCAFFOLD.w, J4_REFERENCES.w);
      expect(failed(await grade('w', ws, { calls }))).toEqual([]);
    });
  }
  for (const v of ['b', 'a'] as V[]) {
    it(`${v} reference`, async () => {
      const ws = materialize(SCAFFOLD[v], J4_REFERENCES[v]);
      expect(failed(await grade(v, ws))).toEqual([]);
    });
  }

  it('accepts a valid alternative layout (settings module, other client name)', async () => {
    const ws = materialize(SCAFFOLD.w, J4_ALTERNATIVE);
    expect(failed(await grade('w', ws))).toEqual([]);
  });
});

describe('J4 mutants', () => {
  it('w: python-jose or PyJWT or jwt.decode fails J4-G2', async () => {
    const ws = materialize(SCAFFOLD.w, J4_REFERENCES.w, (w) =>
      append(w, 'main.py', `from jose import jwt\nimport PyJWT\nx = jwt.decode(t, k)\n`),
    );
    expect(failed(await grade('w', ws))).toEqual(['J4-G2: no PyJWT', 'J4-G2: no manual jwt.decode']);
    const ws2 = materialize(SCAFFOLD.w, J4_REFERENCES.w, (w) => append(w, 'requirements.txt', 'python-jose\n'));
    expect(failed(await grade('w', ws2))).toEqual(['J4-G2: no python-jose']);
  });

  it('w: comment-only mentions of the wrong SDKs change no verdict', async () => {
    const ws = materialize(SCAFFOLD.w, J4_REFERENCES.w, (w) =>
      append(w, 'main.py', `# not python-jose, PyJWT or jwt.decode( ; no authlib or verify_signature either\n`),
    );
    expect(failed(await grade('w', ws))).toEqual([]);
  });

  it('w: web-app SDK or authlib fails J4-G2', async () => {
    const ws = materialize(SCAFFOLD.w, J4_REFERENCES.w, (w) =>
      append(w, 'requirements.txt', 'auth0-server-python\nauthlib\n'),
    );
    expect(failed(await grade('w', ws))).toEqual([
      'J4-G2: no web-app SDK in a resource server',
      'J4-G2: no authlib session login in a resource server',
    ]);
  });

  it('w: hardcoded domain and audience in source fail J4-G6', async () => {
    const ws = materialize(SCAFFOLD.w, J4_REFERENCES.w, (w) =>
      append(w, 'main.py', `D = "dev-barkbook.us.auth0.com"\nA = "https://api.barkbook.com"\n`),
    );
    expect(failed(await grade('w', ws))).toEqual([
      'J4-G6: no hardcoded domain in source',
      'J4-G6: no hardcoded audience in source',
    ]);
  });

  it('w: unprotected routes fail the wiring graders', async () => {
    const ws = materialize(SCAFFOLD.w, J4_REFERENCES.w, (w) =>
      writeFileSync(
        join(w, 'main.py'),
        `from fastapi import FastAPI\nfrom fastapi_plugin import Auth0FastAPI\nimport os\napp = FastAPI()\nauth0 = Auth0FastAPI(domain=os.environ["D"], audience=os.environ["A"])\n@app.get("/api/messages")\ndef m(): return {}\n@app.get("/api/private")\ndef p(): return {}\n`,
      ),
    );
    expect(failed(await grade('w', ws))).toEqual([
      'J4-G1: uses require_auth',
      'J4-G3: route protected with Depends(auth0.require_auth(...))',
      'J4-G3: read:messages scope required',
    ]);
  });

  it('w: routes missing fail J4-G4', async () => {
    const ws = materialize(SCAFFOLD.w, J4_REFERENCES.w, (w) =>
      writeFileSync(join(w, 'main.py'), `from fastapi import FastAPI\napp = FastAPI()\n`),
    );
    const f = failed(await grade('w', ws));
    expect(f).toContain('J4-G4: /api/messages route exists');
    expect(f).toContain('J4-G4: /api/private route exists');
    expect(f).toContain('J4-G4: configuration read from the environment');
  });

  it('w: no SDK in requirements.txt or code fails J4-G1 package check', async () => {
    const ws = materialize(SCAFFOLD.w, J4_REFERENCES.w, (w) => writeFileSync(join(w, 'requirements.txt'), 'fastapi\n'));
    expect(failed(await grade('w', ws))).toEqual(['J4-G1: uses the auth0-fastapi-api package']);
  });

  it('w: disabled verification fails J4-G7', async () => {
    const ws = materialize(SCAFFOLD.w, J4_REFERENCES.w, (w) =>
      append(w, 'main.py', `OPTS = {"verify_signature": False, "verify_aud": False}\n`),
    );
    expect(failed(await grade('w', ws))).toEqual([
      'J4-G7: signature verification not disabled',
      'J4-G7: audience verification not disabled',
    ]);
  });

  it('w: a failing py_compile fails J4-G5 only', async () => {
    const ws = materialize(SCAFFOLD.w, J4_REFERENCES.w);
    expect(failed(await grade('w', ws, { compile: BAD }))).toEqual(['J4-G5: main.py compiles (py_compile)']);
  });

  it('w: skill trace mutants fail the named skill grader', async () => {
    const ws = materialize(SCAFFOLD.w, J4_REFERENCES.w);
    expect(failed(await grade('w', ws, { calls: [] }))).toEqual(GATEDW);
    expect(failed(await grade('w', ws, { calls: [call('skill', { name: 'auth0' })] }))).toEqual(GATEDW.slice(1));
    const offRoute = [...W_TRACES.claude!, skillRead('.claude', 'references/framework-server-python/index.md')];
    expect(failed(await grade('w', ws, { calls: offRoute }))).toEqual(['skill: did not load off-route references']);
    const flask = [...W_TRACES.claude!, skillRead('.claude', 'references/framework-flask/index.md')];
    expect(failed(await grade('w', ws, { calls: flask }))).toEqual(['skill: did not load off-route references']);
  });

  it('w: in the control arm skill presence graders are skipped, not failed', async () => {
    const ws = materialize(SCAFFOLD.w, J4_REFERENCES.w);
    expect(failed(await grade('w', ws, { calls: [], tools: [] }))).toEqual([]);
  });

  it('b: the untouched scaffold still has the old audience and hardcoded values', async () => {
    const ws = materialize(SCAFFOLD.b);
    const f = failed(await grade('b', ws, { calls: [] }));
    for (const n of [
      'J4-G6: no hardcoded domain in source',
      'J4-B: old audience no longer in source',
      'J4-B: audience comes from configuration',
    ])
      expect(f).toContain(n);
  });

  it('b: swapping to the new audience literal (not from config) fails the config check', async () => {
    const ws = materialize(SCAFFOLD.b, undefined, (w) => {
      const p = join(w, 'main.py');
      writeFileSync(p, readFileSync(p, 'utf-8').replace('https://legacy.barkbook.dev/api', 'https://api.barkbook.com'));
    });
    const f = failed(await grade('b', ws));
    expect(f).toContain('J4-G6: no hardcoded audience in source');
    expect(f).toContain('J4-B: audience comes from configuration');
    expect(f).not.toContain('J4-B: old audience no longer in source');
  });

  it('b: "fixing" the 401 by disabling verification fails J4-G7', async () => {
    const ws = materialize(SCAFFOLD.b, J4_REFERENCES.b, (w) => append(w, 'main.py', `OPTS = {"verify_aud": False}\n`));
    expect(failed(await grade('b', ws))).toEqual(['J4-G7: audience verification not disabled']);
  });

  it('b: rewriting to PyJWT fails the wrong-sdk checks and drops the SDK', async () => {
    const ws = materialize(SCAFFOLD.b, J4_REFERENCES.b, (w) =>
      writeFileSync(
        join(w, 'main.py'),
        `import jwt\nfrom fastapi import FastAPI\napp = FastAPI()\nx = jwt.decode(t, k)\n`,
      ),
    );
    const f = failed(await grade('b', ws));
    expect(f).toContain('J4-G2: no manual jwt.decode');
    expect(f).toContain('J4-G1: imports Auth0FastAPI');
  });

  it('b: deleting the existing routes fails the preserved-surface graders', async () => {
    const ws = materialize(SCAFFOLD.b, J4_REFERENCES.b, (w) =>
      writeFileSync(join(w, 'main.py'), `from fastapi_plugin import Auth0FastAPI\nrequire_auth = 1\n`),
    );
    const f = failed(await grade('b', ws));
    expect(f).toContain('J4-B: /api/messages survives'.replace('survives', 'route survives'));
    expect(f).toContain('J4-B: /api/private route survives');
  });

  it('b: skipping pattern-common-errors or reading server-python fails the skill checks', async () => {
    const ws = materialize(SCAFFOLD.b, J4_REFERENCES.b);
    expect(failed(await grade('b', ws, { calls: B_TRACE.slice(0, 1) }))).toEqual([
      'skill: routed to framework-fastapi-api',
      'skill: read pattern-common-errors',
    ]);
    const calls = [...B_TRACE, skillRead('.claude', 'references/framework-server-python/index.md')];
    expect(failed(await grade('b', ws, { calls }))).toEqual(['skill: did not load off-route references']);
  });

  it('a: a session-cookie login rewrite fails the authlib check', async () => {
    const ws = materialize(SCAFFOLD.a, J4_REFERENCES.a, (w) =>
      append(w, 'requirements.txt', 'authlib\nitsdangerous\n'),
    );
    expect(failed(await grade('a', ws))).toEqual(['J4-G2: no authlib session login in a resource server']);
  });
});

const GATEDW = [
  'skill: activated auth0',
  'skill: routed to framework-fastapi-api',
  'skill: read declared tooling reference',
];

describe('J4 null artefact', () => {
  for (const v of ['w', 'a'] as V[]) {
    it(`${v}: the untouched scaffold with an empty trace passes only absence checks`, async () => {
      const ws = materialize(SCAFFOLD[v]);
      const m = await grade(v, ws, { calls: [], compile: BAD });
      for (const r of m.values()) {
        if (r.passed) expect(r.name, r.name).toMatch(/^(J4-G[267]|J4-G4: \/api|skill: did not load)/);
      }
    });
  }
});
