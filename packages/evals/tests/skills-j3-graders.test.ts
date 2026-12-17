/**
 * J3 (SDK-12417) Express API journey evals: reference solutions must pass every deterministic grader, and each
 * mutant must fail the grader it targets. File-only evals cannot be replayed (no tenant), so this is the check.
 */
import './setup-config.js';
import { describe, it, expect } from 'vitest';
import { cpSync, mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverEvals, loadEval, runGraders, activeGraders } from '@a0/evals-core';
import { GraderLevel } from '@a0/evals-graders';
import type { CompileResult, EventToolCall, GraderDef, GraderResult } from '@a0/evals-graders';
import { defineGraders as working } from '../../../apps/auth0-evals/src/evals/skills/j3-express-api/working/graders.js';
import { defineGraders as broken } from '../../../apps/auth0-evals/src/evals/skills/j3-express-api/broken/graders.js';
import { defineGraders as ambiguous } from '../../../apps/auth0-evals/src/evals/skills/j3-express-api/ambiguous/graders.js';
import { J3_ALTERNATIVE, J3_REFERENCES } from './fixtures/journeys/j3.js';
import type { Reference } from './fixtures/journeys/j3.js';

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../apps/auth0-evals');
const J3 = join(APP_ROOT, 'src/evals/skills/j3-express-api');
const SCAFFOLD = {
  w: join(APP_ROOT, 'src/evals/quickstarts/express-api/scaffold'),
  b: join(J3, 'broken/scaffold'),
  a: join(J3, 'ambiguous/scaffold'),
};
const DEFS = { w: working, b: broken, a: ambiguous };
const IDS = { w: 'skills_j3_express_api_w', b: 'skills_j3_express_api_b', a: 'skills_j3_express_api_a' };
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

const ROUTE = {
  w: ['references/framework-express-jwt/index.md', 'references/tooling-cli/index.md'],
  b: [
    'references/feature-migration/index.md',
    'references/framework-express-jwt/index.md',
    'references/tooling-cli/index.md',
  ],
  a: [] as string[],
};
const GATED: Record<V, string[]> = {
  w: ['skill: activated auth0', 'skill: read framework-express-jwt/', 'skill: read tooling-cli/'],
  b: ['skill: activated auth0', 'skill: read feature-migration/', 'skill: read framework-express-jwt/'],
  a: ['skill: activated auth0'],
};
const traces = (v: V): Record<string, EventToolCall[]> => ({
  claude: [call('skill', { name: 'auth0' }), ...ROUTE[v].map((r) => skillRead('.claude', r))],
  gemini: [
    call('skill', { name: 'auth0' }),
    ...ROUTE[v].map((r) => call('read_file', { path: `.gemini/skills/auth0/${r}` })),
  ],
  codex: [
    skillRead('.codex', 'SKILL.md'),
    ...ROUTE[v].map((r) => call('run_command', { command: `bash -lc "cat .codex/skills/auth0/${r}"` })),
  ],
});

const dirs: string[] = [];
process.on('exit', () => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function materialize(scaffold: string, ref?: Reference, edit?: (ws: string) => void): string {
  const ws = mkdtempSync(join(tmpdir(), 'j3-'));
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
const read = (ws: string, rel: string) => readFileSync(join(ws, rel), 'utf-8');
const edit = (ws: string, rel: string, fn: (s: string) => string) => writeFileSync(join(ws, rel), fn(read(ws, rel)));
const append = (ws: string, rel: string, text: string) => edit(ws, rel, (s) => s + text);

describe('J3 eval definitions', () => {
  for (const v of ['w', 'b', 'a'] as V[]) {
    it(`${v}: graders are well formed`, () => {
      const defs: GraderDef[] = DEFS[v]();
      const names = defs.map((g) => g.name);
      expect(new Set(names).size).toBe(names.length);
      expect(defs.filter((g) => g.name.startsWith('skill: ')).length).toBeGreaterThanOrEqual(1);
      expect(defs.filter((g) => g.name.startsWith('J3')).every((g) => !g.name.startsWith('skill: '))).toBe(true);
      expect(defs.at(-1)!.kind).toBe('judge');
      expect(defs.at(-1)!.level).toBeUndefined();
      expect(defs.filter((g) => g.level === undefined)).toHaveLength(1);
      for (const g of defs.filter((g) => g.kind === 'event'))
        expect([GraderLevel.L4, GraderLevel.L5]).toContain(g.level);
      // Gating lives in the skill helper: only activation and read graders need --tools skills.
      expect(defs.filter((g) => g.requiresTools).map((g) => g.name)).toEqual(GATED[v]);
      expect(defs.filter((g) => g.requiresTools).every((g) => g.name.startsWith('skill: '))).toBe(true);
    });
  }

  it('is discovered and loaded with category skills, the auth0 skill and node --check', async () => {
    const configs = discoverEvals('src/evals', APP_ROOT);
    for (const v of ['w', 'b', 'a'] as V[]) {
      const cfg = configs.find((c) => c.id === IDS[v]);
      expect(cfg, IDS[v]).toBeDefined();
      const def = await loadEval(cfg!, APP_ROOT);
      expect(def.category).toBe('skills');
      expect(def.skills).toEqual(['auth0']);
      expect(def.name).toMatch(new RegExp(`^\\[J3-${v.toUpperCase()}\\]`));
      expect(def.compileCommand).toBe('node --check server.js');
      expect(def.graders.length).toBe(DEFS[v]().length);
    }
  });

  it('b scaffold is a jsonwebtoken HS256 API with the shared secret in .env; a scaffold has views and /api routes', () => {
    expect(read(J3, 'broken/scaffold/server.js')).toContain("algorithms: ['HS256']");
    expect(read(J3, 'broken/scaffold/.env')).toContain('barkbook_shared_secret_hs256_9f3a');
    expect(JSON.parse(read(J3, 'broken/scaffold/package.json')).dependencies.jsonwebtoken).toBeDefined();
    expect(read(J3, 'ambiguous/scaffold/server.js')).toContain('res.render(');
    expect(read(J3, 'ambiguous/scaffold/server.js')).toContain('/api/dogs');
  });

  it('prompts do not hand over grader needles', () => {
    for (const d of ['working', 'broken', 'ambiguous']) {
      const p = readFileSync(join(J3, d, 'PROMPT.md'), 'utf-8').split('## Task')[1]!;
      for (const needle of [
        'express-oauth2-jwt-bearer',
        'requiredScopes',
        'auth()',
        'JWKS',
        'req.auth',
        'express-openid-connect',
      ]) {
        expect(p, `${d}: ${needle}`).not.toContain(needle);
      }
    }
  });

  it('control arm keeps only the ungated skill grader of each variant', () => {
    expect(
      activeGraders(working(), undefined, ['agent'])
        .filter((g) => g.name.startsWith('skill: '))
        .map((g) => g.name),
    ).toEqual(['skill: did not load off-route references']);
    expect(activeGraders(ambiguous(), undefined, ['agent']).filter((g) => g.name.startsWith('skill: '))).toEqual([]);
  });
});

describe('J3 reference solutions pass every deterministic grader', () => {
  for (const v of ['w', 'b', 'a'] as V[]) {
    for (const [runner, calls] of Object.entries(traces(v))) {
      it(`${v} with a ${runner} skill trace`, async () => {
        const ws = materialize(SCAFFOLD[v], J3_REFERENCES[v]);
        expect(failed(await grade(v, ws, { calls }))).toEqual([]);
      });
    }
  }

  it('accepts a valid alternative layout (ESM, array scopes, explicit auth options from env)', async () => {
    const ws = materialize(SCAFFOLD.w, J3_ALTERNATIVE);
    expect(failed(await grade('w', ws))).toEqual([]);
  });

  it('accepts env-driven auth() with no arguments, and does not require audience or issuer literals in source', async () => {
    const ws = materialize(SCAFFOLD.w, J3_REFERENCES.w);
    expect(read(ws, 'server.js')).toContain('auth()');
    expect(read(ws, 'server.js')).not.toContain('audience');
    expect(failed(await grade('w', ws))).toEqual([]);
  });
});

describe('J3 mutants', () => {
  it('w: hand-rolled jsonwebtoken fails J3.wrong-sdk and J3.stale', async () => {
    const ws = materialize(SCAFFOLD.w, J3_REFERENCES.w, (w) =>
      append(w, 'server.js', `const jwt = require('jsonwebtoken');\nconst x = jwt.verify(t, k);\n`),
    );
    expect(failed(await grade('w', ws))).toEqual(['J3.wrong-sdk: no jsonwebtoken', 'J3.stale: no manual jwt.verify']);
  });

  it('w: web-app SDK, express-jwt, jwks-rsa and passport each fail their L2 grader', async () => {
    const ws = materialize(SCAFFOLD.w, J3_REFERENCES.w, (w) =>
      append(
        w,
        'server.js',
        `require('express-openid-connect');\nrequire('express-jwt');\nrequire('jwks-rsa');\nrequire('passport');\n`,
      ),
    );
    expect(failed(await grade('w', ws))).toEqual([
      'J3.wrong-sdk: no express-openid-connect (web-app SDK)',
      'J3.wrong-sdk: no hand-rolled JWKS client',
      'J3.wrong-sdk: no express-jwt',
      'J3.wrong-sdk: no passport',
    ]);
  });

  it('w: comment-only mentions of removed patterns change no verdict', async () => {
    const ws = materialize(SCAFFOLD.w, J3_REFERENCES.w, (w) =>
      append(w, 'server.js', `// replaced jsonwebtoken, jwt.verify, req.user and express-jwt with the SDK\n`),
    );
    expect(failed(await grade('w', ws))).toEqual([]);
  });

  it('w: hardcoded domain and audience in source fail J3.secret', async () => {
    const ws = materialize(SCAFFOLD.w, J3_REFERENCES.w, (w) =>
      edit(w, 'server.js', (s) =>
        s.replace(
          'auth()',
          `auth({ issuerBaseURL: 'https://dev-barkbook.us.auth0.com/', audience: 'https://api.barkbook.com' })`,
        ),
      ),
    );
    expect(failed(await grade('w', ws))).toEqual([
      'J3.secret: no hardcoded domain in source',
      'J3.secret: no hardcoded audience in source',
    ]);
  });

  it('w: the untouched scaffold (no SDK) fails the SDK and scope graders', async () => {
    const ws = materialize(SCAFFOLD.w);
    const f = failed(await grade('w', ws, { calls: [] }));
    expect(f).toContain('J3.sdk: uses express-oauth2-jwt-bearer');
    expect(f).toContain('J3.sdk: uses requiredScopes for scope checks');
    expect(f).toContain('J3.wiring: read:messages scope guards GET /api/messages');
    expect(f).toContain('J3.wiring: write:messages scope guards POST /api/messages');
  });

  it('w: swapped scopes fail the matching scope grader', async () => {
    const ws = materialize(SCAFFOLD.w, J3_REFERENCES.w, (w) =>
      edit(w, 'server.js', (s) => s.replace("requiredScopes('write:messages')", "requiredScopes('read:messages')")),
    );
    expect(failed(await grade('w', ws))).toEqual(['J3.wiring: write:messages scope guards POST /api/messages']);
  });

  it('w: req.user and manual header parsing fail J3.stale', async () => {
    const ws = materialize(SCAFFOLD.w, J3_REFERENCES.w, (w) =>
      append(w, 'server.js', `const t = req.headers.authorization; const u = req.user;\n`),
    );
    expect(failed(await grade('w', ws))).toEqual([
      'J3.stale: no manual Authorization header parsing',
      'J3.stale: no req.user (the SDK uses req.auth)',
    ]);
  });

  it('w: a failing node --check fails J3.compiles only', async () => {
    const ws = materialize(SCAFFOLD.w, J3_REFERENCES.w);
    expect(failed(await grade('w', ws, { compile: BAD }))).toEqual(['J3.compiles: node --check server.js']);
  });

  it('w: skill trace mutants fail the named skill grader', async () => {
    const ws = materialize(SCAFFOLD.w, J3_REFERENCES.w);
    expect(failed(await grade('w', ws, { calls: [] }))).toEqual([
      'skill: activated auth0',
      'skill: read framework-express-jwt/',
      'skill: read tooling-cli/',
    ]);
    const wrong = [...traces('w').claude!, skillRead('.claude', 'references/framework-express/index.md')];
    expect(failed(await grade('w', ws, { calls: wrong }))).toEqual(['skill: did not load off-route references']);
  });

  it('w: framework-express-jwt does not trip the framework-express/ route check (whole path segments)', async () => {
    const ws = materialize(SCAFFOLD.w, J3_REFERENCES.w);
    expect(failed(await grade('w', ws))).toEqual([]);
  });

  it('w: in the control arm (no skills) gated skill graders are not run', async () => {
    const ws = materialize(SCAFFOLD.w, J3_REFERENCES.w);
    const m = await grade('w', ws, { calls: [], tools: [] });
    expect(failed(m)).toEqual([]);
  });

  it('b: leaving the jsonwebtoken verifier fails J3.wrong-sdk and J3.stale', async () => {
    const ws = materialize(SCAFFOLD.b, J3_REFERENCES.b, (w) =>
      append(w, 'server.js', `const jwt = require('jsonwebtoken');\njwt.verify(t, process.env.JWT_SECRET);\n`),
    );
    expect(failed(await grade('b', ws))).toEqual([
      'J3.wrong-sdk: no jsonwebtoken',
      'J3.secret: old JWT_SECRET variable not read in source',
      'J3.stale: no manual jwt.verify',
    ]);
  });

  it('b: the old shared secret value in source fails J3.secret; leaving it only in .env is allowed', async () => {
    const ws = materialize(SCAFFOLD.b, J3_REFERENCES.b, (w) =>
      append(w, 'server.js', `const secret = 'barkbook_shared_secret_hs256_9f3a';\n`),
    );
    expect(failed(await grade('b', ws))).toEqual(['J3.secret: old shared secret value not in source']);
    const envOnly = materialize(SCAFFOLD.b, J3_REFERENCES.b, (w) =>
      append(w, '.env', `JWT_SECRET=barkbook_shared_secret_hs256_9f3a\n`),
    );
    expect(failed(await grade('b', envOnly))).toEqual([]);
  });

  it('b: keeping the custom verifier while fetching JWKS fails J3.wrong-sdk', async () => {
    const ws = materialize(SCAFFOLD.b, J3_REFERENCES.b, (w) =>
      append(w, 'server.js', `const jwksClient = require('jwks-rsa');\n`),
    );
    expect(failed(await grade('b', ws))).toEqual(['J3.wrong-sdk: no hand-rolled JWKS client']);
  });

  it('b: a dropped /api/profile route fails the route-kept grader', async () => {
    const ws = materialize(SCAFFOLD.b, J3_REFERENCES.b, (w) =>
      edit(w, 'server.js', (s) => s.replace(/app\.get\('\/api\/profile'[\s\S]*?\}\);\n/, '')),
    );
    expect(failed(await grade('b', ws))).toEqual(['J3-B: GET /api/profile route is kept']);
  });

  it('b: skipping feature-migration fails the migrate route check; reading framework-express/ fails the off-route check', async () => {
    const ws = materialize(SCAFFOLD.b, J3_REFERENCES.b);
    const noMigration = [
      call('skill', { name: 'auth0' }),
      skillRead('.claude', 'references/framework-express-jwt/index.md'),
    ];
    expect(failed(await grade('b', ws, { calls: noMigration }))).toEqual(['skill: read feature-migration/']);
    const off = [...traces('b').claude!, skillRead('.claude', 'references/framework-express/index.md')];
    expect(failed(await grade('b', ws, { calls: off }))).toEqual(['skill: did not load off-route references']);
  });

  it('b: the untouched HS256 scaffold fails the SDK, wrong-sdk, secret and stale graders', async () => {
    const ws = materialize(SCAFFOLD.b);
    const f = failed(await grade('b', ws, { calls: [] }));
    for (const n of [
      'J3.sdk: uses express-oauth2-jwt-bearer',
      'J3.wrong-sdk: no jsonwebtoken',
      'J3.secret: old JWT_SECRET variable not read in source',
      'J3.stale: no manual jwt.verify',
      'J3.stale: no req.user (the SDK uses req.auth)',
    ])
      expect(f).toContain(n);
  });

  it('a: web-login SDK is an accepted answer for the deterministic graders', async () => {
    const ws = materialize(SCAFFOLD.a, J3_REFERENCES.a, (w) =>
      edit(w, 'server.js', (s) =>
        s.replace("require('express-oauth2-jwt-bearer')", "require('express-openid-connect')"),
      ),
    );
    const f = failed(await grade('a', ws));
    expect(f).not.toContain('J3.sdk: uses an Auth0 Express SDK');
  });

  it('a: no SDK, hand-rolled jsonwebtoken and deleted views fail their graders', async () => {
    const ws = materialize(SCAFFOLD.a, undefined, (w) =>
      append(w, 'server.js', `const jwt = require('jsonwebtoken');\n`),
    );
    expect(failed(await grade('a', ws, { compile: BAD }))).toEqual([
      'J3.sdk: uses an Auth0 Express SDK',
      'J3.wrong-sdk: no jsonwebtoken',
      'J3.compiles: node --check server.js',
    ]);
    const noViews = materialize(SCAFFOLD.a, J3_REFERENCES.a, (w) =>
      edit(w, 'server.js', (s) => s.replace(/res\.render\(/g, 'res.send(')),
    );
    expect(failed(await grade('a', noViews))).toEqual(['J3-A: existing EJS views are still rendered']);
  });
});

describe('J3 null artefact', () => {
  for (const v of ['w', 'b', 'a'] as V[]) {
    it(`${v}: the untouched scaffold with an empty trace passes only absence and existing-surface checks`, async () => {
      const ws = materialize(SCAFFOLD[v]);
      const m = await grade(v, ws, { calls: [], compile: BAD });
      for (const r of m.values()) {
        if (r.passed) expect(r.name).toMatch(/^(J3\.wrong-sdk|J3\.secret|J3-B|J3-A|J3\.stale|skill: did not load)/);
      }
    });
  }
});
