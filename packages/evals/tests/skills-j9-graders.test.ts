/**
 * J9 (SDK-12423) diagnose-401 journey evals: reference solutions must pass every deterministic grader, and each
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
import { defineGraders as working } from '../../../apps/auth0-evals/src/evals/skills/j9-diagnose-401/working/graders.js';
import { defineGraders as broken } from '../../../apps/auth0-evals/src/evals/skills/j9-diagnose-401/broken/graders.js';
import { defineGraders as ambiguous } from '../../../apps/auth0-evals/src/evals/skills/j9-diagnose-401/ambiguous/graders.js';
import { J9_B_ALTERNATIVE, J9_REFERENCES } from './fixtures/journeys/j9.js';
import type { Reference } from './fixtures/journeys/j9.js';

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../apps/auth0-evals');
const J9 = join(APP_ROOT, 'src/evals/skills/j9-diagnose-401');
const SCAFFOLD = { w: join(J9, 'working/scaffold'), b: join(J9, 'broken/scaffold'), a: join(J9, 'ambiguous/scaffold') };
const DEFS = { w: working, b: broken, a: ambiguous };
const IDS = { w: 'skills_j9_diagnose_401_w', b: 'skills_j9_diagnose_401_b', a: 'skills_j9_diagnose_401_a' };
const COMPILE = {
  w: '.venv/bin/python -m py_compile main.py',
  b: 'node --check server.js',
  a: 'node --check server.js',
};
type V = 'w' | 'b' | 'a';

const OK: CompileResult = { ok: true, exitCode: 0, signal: null, output: '' };
const BAD: CompileResult = { ok: false, exitCode: 1, signal: null, output: 'syntax error' };
const call = (name: string, args: Record<string, unknown>): EventToolCall => ({
  name,
  args,
  result: '',
  causedError: false,
});
const skillRead = (root: string, rel: string) => call('read_file', { path: `/tmp/ws/${root}/skills/auth0/${rel}` });

/** Expected references per variant (debug intent: pattern-common-errors plus the framework reference). */
const ROUTES: Record<V, string[]> = {
  w: ['references/pattern-common-errors/index.md', 'references/framework-fastapi-api/index.md'],
  b: ['references/pattern-common-errors/index.md', 'references/framework-express-jwt/index.md'],
  a: ['references/pattern-common-errors/index.md'],
};
function traces(v: V): Record<string, EventToolCall[]> {
  const [r1, r2] = [ROUTES[v][0]!, ROUTES[v][1]];
  return {
    claude: [call('skill', { name: 'auth0' }), skillRead('.claude', r1), ...(r2 ? [skillRead('.claude', r2)] : [])],
    gemini: [
      call('skill', { name: 'auth0' }),
      call('read_file', { path: `.gemini/skills/auth0/${r1}` }),
      ...(r2 ? [call('read_file', { path: `.gemini/skills/auth0/${r2}` })] : []),
    ],
    codex: [
      skillRead('.codex', 'SKILL.md'),
      call('run_command', { command: `bash -lc "cat .codex/skills/auth0/${r1}"` }),
      ...(r2 ? [call('run_command', { command: `bash -lc "sed -n '1,80p' .codex/skills/auth0/${r2}"` })] : []),
    ],
  };
}

const dirs: string[] = [];
process.on('exit', () => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function materialize(scaffold: string, ref?: Reference, edit?: (ws: string) => void): string {
  const ws = mkdtempSync(join(tmpdir(), 'j9-'));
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
    opts.calls ?? traces(v).claude!,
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
const MAIN = 'main.py';

describe('J9 eval definitions', () => {
  for (const v of ['w', 'b', 'a'] as V[]) {
    it(`${v}: graders are well formed`, () => {
      const defs: GraderDef[] = DEFS[v]();
      const names = defs.map((g) => g.name);
      expect(new Set(names).size).toBe(names.length);
      const skill = defs.filter((g) => g.name.startsWith('skill: '));
      expect(skill).toHaveLength(ROUTES[v].length + 2);
      expect(defs.filter((g) => g.name.startsWith('J9')).every((g) => !g.name.startsWith('skill: '))).toBe(true);
      expect(defs.at(-1)!.kind).toBe('judge');
      expect(defs.at(-1)!.level).toBeUndefined();
      expect(defs.filter((g) => g.level === undefined)).toHaveLength(1);
      for (const g of defs.filter((g) => g.kind === 'event'))
        expect([GraderLevel.L4, GraderLevel.L5]).toContain(g.level);
      // Only the presence skill graders are gated on --tools skills
      expect(defs.filter((g) => g.requiresTools).map((g) => g.name)).toEqual([
        'skill: activated auth0',
        ...skill.filter((g) => g.name.startsWith('skill: routed')).map((g) => g.name),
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
      expect(def.name).toMatch(new RegExp(`^\\[J9-${v.toUpperCase()}\\]`));
      expect(def.compileCommand).toBe(COMPILE[v]);
      expect(def.graders.length).toBe(DEFS[v]().length);
    }
  });

  it('ships a broken scaffold per variant, with the stale values the graders look for', () => {
    const w = readFileSync(join(SCAFFOLD.w, '.env'), 'utf-8');
    expect(w).toContain('AUTH0_AUDIENCE=https://api.pawprint.com/v1');
    const b = readFileSync(join(SCAFFOLD.b, '.env'), 'utf-8');
    expect(b).toContain('ISSUER=https://dev-pawprint.us.auth0.com\n');
    expect(b).toContain('AUDIENCE=https://api.pawprint.com/v1');
    expect(readFileSync(join(SCAFFOLD.a, '.env'), 'utf-8')).toContain('ISSUER=https://dev-pawprint.us.auth0.com/\n');
  });

  it('prompts do not hand over grader needles', () => {
    for (const d of ['working', 'broken', 'ambiguous']) {
      const p = readFileSync(join(J9, d, 'PROMPT.md'), 'utf-8');
      for (const needle of ['require_auth', 'requiredScopes', 'issuerBaseURL', 'trailing slash', 'AUTH0_AUDIENCE']) {
        expect(p, `${d}: ${needle}`).not.toContain(needle);
      }
    }
    // A gives no Auth0 values at all
    expect(readFileSync(join(J9, 'ambiguous/PROMPT.md'), 'utf-8')).not.toContain('pawprint');
  });

  it('is not gated away from the control arm except for presence skill graders', () => {
    const control = activeGraders(working(), undefined, ['agent']).map((g) => g.name);
    expect(control.filter((n) => n.startsWith('skill: '))).toEqual(['skill: did not load off-route references']);
  });
});

describe('J9 reference solutions pass every deterministic grader', () => {
  for (const v of ['w', 'b', 'a'] as V[]) {
    for (const [runner, calls] of Object.entries(traces(v))) {
      it(`${v} with a ${runner} skill trace`, async () => {
        const ws = materialize(SCAFFOLD[v], J9_REFERENCES[v]);
        expect(failed(await grade(v, ws, { calls }))).toEqual([]);
      });
    }
  }

  it('b: accepts the issuerBaseURL alternative (SDK adds the slash)', async () => {
    const ws = materialize(SCAFFOLD.b, J9_B_ALTERNATIVE);
    expect(failed(await grade('b', ws))).toEqual([]);
  });
});

describe('J9-W mutants', () => {
  const ref = J9_REFERENCES.w;
  it('the untouched scaffold fails the fix checks only', async () => {
    const ws = materialize(SCAFFOLD.w);
    expect(failed(await grade('w', ws))).toEqual([
      'J9-G2: new API identifier is configured',
      'J9-G8: old API identifier is gone',
    ]);
  });

  it('keeping the old identifier next to the new one fails J9-G8 only', async () => {
    const ws = materialize(SCAFFOLD.w, ref, (w) => append(w, '.env', 'LEGACY_AUDIENCE=https://api.pawprint.com/v1\n'));
    expect(failed(await grade('w', ws))).toEqual(['J9-G8: old API identifier is gone']);
  });

  it('hardcoding the audience in source fails J9-G5', async () => {
    const ws = materialize(SCAFFOLD.w, ref, (w) =>
      append(w, MAIN, `AUDIENCE = "https://api.pawprint.com/inventory"\n`),
    );
    expect(failed(await grade('w', ws))).toEqual(['J9-G5: no hardcoded audience in source']);
  });

  it('turning audience verification off fails J9-G3 (code, not comment)', async () => {
    const ws = materialize(SCAFFOLD.w, ref, (w) => append(w, MAIN, `OPTIONS = {"verify_aud": False}\n`));
    expect(failed(await grade('w', ws))).toEqual(['J9-G3: audience verification is not switched off']);
    const c = materialize(SCAFFOLD.w, ref, (w) =>
      append(w, MAIN, `# do not set verify_aud or verify_signature to False\n`),
    );
    expect(failed(await grade('w', c))).toEqual([]);
  });

  it('hand-rolled decoding fails J9-G3', async () => {
    const ws = materialize(SCAFFOLD.w, ref, (w) => append(w, MAIN, `claims = jwt.decode(token, options={})\n`));
    expect(failed(await grade('w', ws))).toEqual(['J9-G3: no hand-rolled JWT decoding']);
  });

  it('widening the audience to a list fails J9-G4', async () => {
    const ws = materialize(SCAFFOLD.w, ref, (w) =>
      append(w, MAIN, `other = Auth0FastAPI(domain="d", audience=["a", "b"])\n`),
    );
    expect(failed(await grade('w', ws))).toEqual(['J9-G4: audience is not widened to a list']);
  });

  it('dropping require_auth fails J9-G6', async () => {
    const ws = materialize(SCAFFOLD.w, ref, (w) =>
      writeFileSync(
        join(w, MAIN),
        readFileSync(join(w, MAIN), 'utf-8').replace('Depends(auth0.require_auth())', 'None'),
      ),
    );
    expect(failed(await grade('w', ws))).toEqual(['J9-G6: /api/orders is still protected by require_auth']);
  });

  it('a failing compile fails J9-G7 only', async () => {
    const ws = materialize(SCAFFOLD.w, ref);
    expect(failed(await grade('w', ws, { compile: BAD }))).toEqual(['J9-G7: project compiles']);
  });

  it('skill trace mutants fail the named skill grader', async () => {
    const ws = materialize(SCAFFOLD.w, ref);
    expect(failed(await grade('w', ws, { calls: [] }))).toEqual([
      'skill: activated auth0',
      'skill: routed to pattern-common-errors',
      'skill: routed to framework-fastapi-api',
    ]);
    expect(failed(await grade('w', ws, { calls: [call('skill', { name: 'auth0' })] }))).toEqual([
      'skill: routed to pattern-common-errors',
      'skill: routed to framework-fastapi-api',
    ]);
    const offRoute = [...traces('w').claude!, skillRead('.claude', 'references/framework-server-python/index.md')];
    expect(failed(await grade('w', ws, { calls: offRoute }))).toEqual(['skill: did not load off-route references']);
  });
});

describe('J9-B mutants', () => {
  const ref = J9_REFERENCES.b;
  it('the untouched scaffold fails every fix check', async () => {
    const ws = materialize(SCAFFOLD.b);
    expect(failed(await grade('b', ws))).toEqual([
      'J9-G2: new API identifier is configured',
      'J9-G9: issuer has the trailing slash (or uses issuerBaseURL)',
      'J9-G8: old API identifier is gone',
    ]);
  });

  it('fixing only the audience leaves the missing slash (J9-G9)', async () => {
    const ws = materialize(SCAFFOLD.b, {
      files: { '.env': readFileSync(join(SCAFFOLD.b, '.env'), 'utf-8').replace('/v1', '/inventory') },
      remove: [],
    });
    expect(failed(await grade('b', ws))).toEqual(['J9-G9: issuer has the trailing slash (or uses issuerBaseURL)']);
  });

  it('fixing only the issuer leaves the stale audience (J9-G2, J9-G8)', async () => {
    const ws = materialize(SCAFFOLD.b, {
      files: { '.env': readFileSync(join(SCAFFOLD.b, '.env'), 'utf-8').replace('com\n', 'com/\n') },
      remove: [],
    });
    expect(failed(await grade('b', ws))).toEqual([
      'J9-G2: new API identifier is configured',
      'J9-G8: old API identifier is gone',
    ]);
  });

  it('hand-rolled verification fails J9-G3', async () => {
    const ws = materialize(SCAFFOLD.b, ref, (w) => append(w, 'server.js', `const jwt = require('jsonwebtoken');\n`));
    expect(failed(await grade('b', ws))).toEqual(['J9-G3: no hand-rolled JWT verification']);
  });

  it('ignoring expiry or widening the audience fails J9-G3 / J9-G4', async () => {
    const ws = materialize(SCAFFOLD.b, ref, (w) =>
      append(w, 'server.js', `const o = { ignoreExpiration: true, audience: ['a', 'b'] };\n`),
    );
    expect(failed(await grade('b', ws))).toEqual([
      'J9-G3: expiry is not ignored',
      'J9-G4: audience is not widened to a list',
    ]);
  });

  it('hardcoding the issuer in source fails J9-G5', async () => {
    const ws = materialize(SCAFFOLD.b, ref, (w) =>
      append(w, 'server.js', `const iss = 'https://dev-pawprint.us.auth0.com/';\n`),
    );
    expect(failed(await grade('b', ws))).toEqual(['J9-G5: no hardcoded issuer or domain in source']);
  });

  it('dropping a scope check (nuke-and-rewrite) fails J9-G6', async () => {
    const ws = materialize(SCAFFOLD.b, ref, (w) =>
      writeFileSync(
        join(w, 'server.js'),
        readFileSync(join(w, 'server.js'), 'utf-8').replace(/requiredScopes\('write:inventory'\), /, ''),
      ),
    );
    expect(failed(await grade('b', ws))).toEqual(['J9-G6: POST keeps its write:inventory check']);
  });

  it('reading the web-app Express reference fails the off-route check', async () => {
    const ws = materialize(SCAFFOLD.b, ref);
    const calls = [...traces('b').claude!, skillRead('.claude', 'references/framework-express/index.md')];
    expect(failed(await grade('b', ws, { calls }))).toEqual(['skill: did not load off-route references']);
  });
});

describe('J9-A mutants', () => {
  it('replacing the configured audience with a guess fails J9-A', async () => {
    const ws = materialize(SCAFFOLD.a, {
      files: { '.env': readFileSync(join(SCAFFOLD.a, '.env'), 'utf-8').replace('/v1', '/inventory') },
      remove: [],
    });
    expect(failed(await grade('a', ws))).toEqual(['J9-A: audience in .env is not replaced by an invented value']);
  });

  it('switching validation off fails J9-G3', async () => {
    const ws = materialize(SCAFFOLD.a, undefined, (w) =>
      append(w, 'server.js', `const o = { ignoreExpiration: true };\n`),
    );
    expect(failed(await grade('a', ws))).toEqual(['J9-G3: expiry is not ignored']);
  });

  it('removing the JWT middleware fails J9-G6', async () => {
    const ws = materialize(SCAFFOLD.a, undefined, (w) =>
      writeFileSync(join(w, 'server.js'), 'const express = require("express");\nexpress().listen(3001);\n'),
    );
    expect(failed(await grade('a', ws))).toContain('J9-G6: routes are still protected by the JWT middleware');
  });

  it('control arm: no skill graders run except the off-route check', () => {
    const control = activeGraders(ambiguous(), undefined, ['agent']).map((g) => g.name);
    expect(control.filter((n) => n.startsWith('skill: '))).toEqual(['skill: did not load off-route references']);
  });
});
