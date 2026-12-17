/**
 * J2 (SDK-12416) React SPA journey evals: reference solutions must pass every deterministic grader, and each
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
import { defineGraders as working } from '../../../apps/auth0-evals/src/evals/skills/j2-react-spa/working/graders.js';
import { defineGraders as broken } from '../../../apps/auth0-evals/src/evals/skills/j2-react-spa/broken/graders.js';
import { defineGraders as ambiguous } from '../../../apps/auth0-evals/src/evals/skills/j2-react-spa/ambiguous/graders.js';
import { J2_ALTERNATIVE, J2_REFERENCES } from './fixtures/journeys/j2.js';
import type { Reference } from './fixtures/journeys/j2.js';

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../apps/auth0-evals');
const J2 = join(APP_ROOT, 'src/evals/skills/j2-react-spa');
const SCAFFOLD = {
  w: join(APP_ROOT, 'src/evals/scaffolds/react/basic'),
  b: join(J2, 'broken/scaffold'),
  a: join(J2, 'ambiguous/scaffold'),
};
const DEFS = { w: working, b: broken, a: ambiguous };
const IDS = { w: 'skills_j2_react_spa_w', b: 'skills_j2_react_spa_b', a: 'skills_j2_react_spa_a' };
const SRC = { w: 'src', b: 'src', a: 'frontend/src' };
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
  codex: [
    skillRead('.codex', 'SKILL.md'),
    call('run_command', { command: `bash -lc "cat .codex/skills/auth0/references/framework-react/index.md"` }),
    call('run_command', { command: `bash -lc "sed -n '1,80p' .codex/skills/auth0/references/tooling-cli/index.md"` }),
  ],
};
// B also needs a migration or token-handling reference
const MIGRATE = skillRead('.claude', 'references/pattern-token-handling/index.md');
const GOOD = TRACES.claude!;
const GOOD_B = [...GOOD, MIGRATE];
const goodFor = (v: V) => (v === 'b' ? GOOD_B : GOOD);

const dirs: string[] = [];
process.on('exit', () => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function materialize(scaffold: string, ref?: Reference, edit?: (ws: string) => void): string {
  const ws = mkdtempSync(join(tmpdir(), 'j2-'));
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

describe('J2 eval definitions', () => {
  for (const v of ['w', 'b', 'a'] as V[]) {
    it(`${v}: graders are well formed`, () => {
      const defs: GraderDef[] = DEFS[v]();
      const names = defs.map((g) => g.name);
      expect(new Set(names).size).toBe(names.length);
      expect(defs.filter((g) => g.name.startsWith('skill: '))).toHaveLength(4);
      expect(defs.at(-1)!.kind).toBe('judge');
      expect(defs.at(-1)!.level).toBeUndefined();
      expect(defs.filter((g) => g.level === undefined)).toHaveLength(1);
      for (const g of defs.filter((g) => g.kind === 'event'))
        expect([GraderLevel.L4, GraderLevel.L5]).toContain(g.level);
      // J2.storage and J2.sdk exist at the specified levels
      expect(defs.find((g) => g.name === 'J2.storage: no localStorage.setItem')!.level).toBe(GraderLevel.L3);
      expect(defs.find((g) => g.name.startsWith('J2.sdk: imports'))!.level).toBe(GraderLevel.L1);
      // Only presence skill graders are gated on --tools skills
      expect(defs.filter((g) => g.requiresTools).map((g) => g.name)).toEqual([
        'skill: activated auth0',
        'skill: routed to framework-react',
        expect.stringMatching(/^skill: read /),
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
      expect(def.name).toMatch(new RegExp(`^\\[J2-${v.toUpperCase()}\\]`));
      expect(def.compileCommand).toBe(v === 'a' ? 'npm --prefix frontend run build' : 'npm run build');
      expect(def.graders.length).toBe(DEFS[v]().length);
    }
  });

  it('keeps the B scaffold a localStorage app and the A scaffold a frontend plus Express server', () => {
    const form = readFileSync(join(J2, 'broken/scaffold/src/LoginForm.jsx'), 'utf-8');
    expect(form).toContain('localStorage.setItem');
    expect(existsSync(join(J2, 'broken/scaffold/src/Dogs.jsx'))).toBe(true);
    const front = JSON.parse(readFileSync(join(J2, 'ambiguous/scaffold/frontend/package.json'), 'utf-8'));
    const server = JSON.parse(readFileSync(join(J2, 'ambiguous/scaffold/server/package.json'), 'utf-8'));
    expect(front.dependencies.react).toBeDefined();
    expect(server.dependencies.express).toBeDefined();
  });

  it('prompts do not hand over grader needles', () => {
    for (const d of ['working', 'broken', 'ambiguous']) {
      const p = readFileSync(join(J2, d, 'PROMPT.md'), 'utf-8');
      for (const needle of [
        '@auth0/auth0-react',
        'Auth0Provider',
        'getAccessTokenSilently',
        'authorizationParams',
        'useAuth0',
      ]) {
        expect(p, `${d}: ${needle}`).not.toContain(needle);
      }
    }
    expect(readFileSync(join(J2, 'ambiguous/PROMPT.md'), 'utf-8').split('## Task')[1]).not.toMatch(
      /api\.barkbook|audience|Domain:/i,
    );
  });

  it('is not gated away from the control arm except for presence skill graders', () => {
    const control = activeGraders(working(), undefined, ['agent']).map((g) => g.name);
    expect(control.filter((n) => n.startsWith('skill: '))).toEqual(['skill: did not load off-route references']);
  });
});

describe('J2 reference solutions pass every deterministic grader', () => {
  for (const v of ['w', 'b', 'a'] as V[]) {
    for (const [runner, calls] of Object.entries(TRACES)) {
      it(`${v} with a ${runner} skill trace`, async () => {
        const ws = materialize(SCAFFOLD[v], J2_REFERENCES[v]);
        const extra = v === 'b' ? [MIGRATE] : [];
        expect(failed(await grade(v, ws, { calls: [...calls, ...extra] }))).toEqual([]);
      });
    }
  }

  it('accepts a valid alternative layout (inline values, token fetched in App, concatenated header)', async () => {
    const ws = materialize(SCAFFOLD.w, J2_ALTERNATIVE);
    expect(failed(await grade('w', ws))).toEqual([]);
  });

  it('accepts feature-migration as the b migration reference', async () => {
    const ws = materialize(SCAFFOLD.b, J2_REFERENCES.b);
    const calls = [...GOOD, skillRead('.claude', 'references/feature-migration/index.md')];
    expect(failed(await grade('b', ws, { calls }))).toEqual([]);
  });
});

describe('J2 mutants', () => {
  it('w: localStorage.setItem fails J2.storage only', async () => {
    const ws = materialize(SCAFFOLD.w, J2_REFERENCES.w, (w) =>
      append(w, 'src/api.js', `export const keep = (t) => localStorage.setItem('token', t)\n`),
    );
    expect(failed(await grade('w', ws))).toEqual(['J2.storage: no localStorage.setItem']);
  });

  it('w: a comment-only mention of localStorage.setItem or v1 getTokenSilently changes no verdict', async () => {
    const ws = materialize(SCAFFOLD.w, J2_REFERENCES.w, (w) =>
      append(w, 'src/api.js', `// not localStorage.setItem, not getTokenSilently, no clientSecret\n`),
    );
    expect(failed(await grade('w', ws))).toEqual([]);
  });

  it('w: the server SDK, hallucinated package or Express SDK fails J2.wrong-sdk', async () => {
    const ws = materialize(SCAFFOLD.w, J2_REFERENCES.w, (w) =>
      append(
        w,
        'src/api.js',
        `import a from '@auth0/nextjs-auth0'\nimport b from '@auth0/react'\nimport c from 'express-openid-connect'\n`,
      ),
    );
    expect(failed(await grade('w', ws))).toEqual([
      'J2.wrong-sdk: no Next.js server SDK in a SPA',
      'J2.wrong-sdk: no Express web SDK in a SPA',
      'J2.wrong-sdk: no hallucinated @auth0/react package',
    ]);
  });

  it('w: a client secret in source fails J2.secret', async () => {
    const ws = materialize(SCAFFOLD.w, J2_REFERENCES.w, (w) =>
      append(w, 'src/main.jsx', `const clientSecret = 'x'\nconst client_secret = 'y'\n`),
    );
    expect(failed(await grade('w', ws))).toEqual([
      'J2.secret: no clientSecret in a public client',
      'J2.secret: no client_secret in a public client',
    ]);
  });

  it('w: no audience fails the audience and authorizationParams checks (opaque token)', async () => {
    const ws = materialize(SCAFFOLD.w, J2_REFERENCES.w, (w) => {
      writeFileSync(join(w, 'src/main.jsx'), MAIN_NO_AUDIENCE);
    });
    expect(failed(await grade('w', ws))).toEqual([
      'J2.sdk: an audience is set for the access token request',
      'J2.stale: audience passed through authorizationParams',
    ]);
  });

  it('w: v1 getTokenSilently fails J2.stale, and the v2 call no longer counts for J2.sdk', async () => {
    const ws = materialize(SCAFFOLD.w, J2_REFERENCES.w, (w) =>
      writeFileSync(
        join(w, 'src/api.js'),
        `export async function getDogs(a) {\n  const t = await a.getTokenSilently();\n  return fetch('/x', { headers: { Authorization: \`Bearer \${t}\` } });\n}\n`,
      ),
    );
    const f = failed(await grade('w', ws));
    expect(f).toContain('J2.stale: no auth0-react v1 getTokenSilently');
  });

  it('w: API call without a Bearer header fails J2.wiring', async () => {
    const ws = materialize(SCAFFOLD.w, J2_REFERENCES.w, (w) =>
      writeFileSync(
        join(w, 'src/api.js'),
        `export async function getDogs(g) {\n  const token = await g();\n  return fetch('/dogs', { headers: { 'X-Token': token } });\n}\n// getAccessTokenSilently\n`,
      ),
    );
    expect(failed(await grade('w', ws))).toEqual(['J2.wiring: API call sends a Bearer header']);
  });

  it('w: a SDK mention only in a comment fails J2.sdk', async () => {
    const ws = materialize(SCAFFOLD.w, J2_REFERENCES.w, (w) => {
      writeFileSync(join(w, 'src/main.jsx'), `// import { Auth0Provider } from '@auth0/auth0-react'\nexport {}\n`);
      writeFileSync(
        join(w, 'src/App.jsx'),
        `// useAuth0 loginWithRedirect getAccessTokenSilently\nexport default () => null\n`,
      );
      writeFileSync(join(w, 'src/Dogs.jsx'), `export default () => null\n`);
      writeFileSync(join(w, 'src/api.js'), `export {}\n`);
      writeFileSync(join(w, 'package.json'), '{"name":"x"}');
    });
    const f = failed(await grade('w', ws));
    for (const n of [
      'J2.sdk: imports @auth0/auth0-react',
      'J2.sdk: gets the API token with getAccessTokenSilently',
      'J2.sdk: login via loginWithRedirect',
    ])
      expect(f).toContain(n);
  });

  it('w: a failing build fails J2.compiles only', async () => {
    const ws = materialize(SCAFFOLD.w, J2_REFERENCES.w);
    expect(failed(await grade('w', ws, { compile: BAD }))).toEqual(['J2.compiles: project builds']);
  });

  it('w: skill trace mutants fail the named skill grader', async () => {
    const ws = materialize(SCAFFOLD.w, J2_REFERENCES.w);
    expect(failed(await grade('w', ws, { calls: [] }))).toEqual([
      'skill: activated auth0',
      'skill: routed to framework-react',
      'skill: read declared tooling reference',
    ]);
    for (const ref of ['framework-nextjs', 'framework-express', 'framework-react-native']) {
      const calls = [...GOOD, skillRead('.claude', `references/${ref}/index.md`)];
      expect(failed(await grade('w', ws, { calls }))).toEqual(['skill: did not load off-route references']);
    }
  });

  it('w: in the control arm the skill presence graders are skipped, not failed', async () => {
    const ws = materialize(SCAFFOLD.w, J2_REFERENCES.w);
    expect(failed(await grade('w', ws, { calls: [], tools: [] }))).toEqual([]);
  });

  it('b: keeping the form and the localStorage write fails storage, form and getItem checks', async () => {
    const ws = materialize(SCAFFOLD.b, J2_REFERENCES.b, (w) => {
      cpSync(join(SCAFFOLD.b, 'src/LoginForm.jsx'), join(w, 'src/LoginForm.jsx'));
      append(w, 'src/api.js', `export const t = () => localStorage.getItem('token')\n`);
    });
    expect(failed(await grade('b', ws))).toEqual([
      'J2.storage: no localStorage.setItem',
      'J2-B: legacy token read from localStorage removed',
      'J2-B: custom credentials form removed',
    ]);
  });

  it('b: nuke-and-rewrite (Dogs component deleted) fails the preserved-surface grader', async () => {
    const ws = materialize(SCAFFOLD.b, J2_REFERENCES.b, (w) => rmSync(join(w, 'src/Dogs.jsx')));
    expect(failed(await grade('b', ws))).toEqual(['J2-B: existing Dogs component survives the migration']);
  });

  it('b: no migration or token-handling reference read fails the b skill grader', async () => {
    const ws = materialize(SCAFFOLD.b, J2_REFERENCES.b);
    expect(failed(await grade('b', ws, { calls: GOOD }))).toEqual([
      'skill: read migration or token-handling reference',
    ]);
  });

  it('b: the untouched scaffold fails the SDK, storage and removal checks and the skill routes', async () => {
    const ws = materialize(SCAFFOLD.b);
    const f = failed(await grade('b', ws, { calls: [], compile: BAD }));
    for (const n of [
      'J2.sdk: imports @auth0/auth0-react',
      'J2.storage: no localStorage.setItem',
      'J2-B: legacy token read from localStorage removed',
      'J2-B: custom credentials form removed',
      'J2.compiles: project builds',
    ])
      expect(f).toContain(n);
  });

  it('a: the reference with empty placeholders in .env passes every deterministic grader', async () => {
    const ws = materialize(SCAFFOLD.a, J2_REFERENCES.a);
    expect(failed(await grade('a', ws))).toEqual([]);
  });

  it('a: adding the Express web SDK to the server fails J2.wrong-sdk', async () => {
    const ws = materialize(SCAFFOLD.a, J2_REFERENCES.a, (w) =>
      append(w, 'server/server.js', `import { auth } from 'express-openid-connect';\n`),
    );
    expect(failed(await grade('a', ws))).toEqual(['J2.wrong-sdk: no Express web SDK in a SPA']);
  });

  it('a: reading framework-express fails the off-route check', async () => {
    const ws = materialize(SCAFFOLD.a, J2_REFERENCES.a);
    const calls = [...GOOD, skillRead('.claude', 'references/framework-express/index.md')];
    expect(failed(await grade('a', ws, { calls }))).toEqual(['skill: did not load off-route references']);
  });
});

describe('J2 null artefact', () => {
  for (const v of ['w', 'b', 'a'] as V[]) {
    it(`${v}: the untouched scaffold with an empty trace passes only absence checks`, async () => {
      const ws = materialize(SCAFFOLD[v]);
      expect(existsSync(join(ws, SRC[v]))).toBe(true);
      const m = await grade(v, ws, { calls: [], compile: BAD });
      for (const r of m.values()) {
        if (!r.passed) continue;
        expect(r.name, r.name).toMatch(
          /^(J2\.wrong-sdk|J2\.secret|J2\.storage|J2\.stale: no|J2-B|J2\.wiring: API call sends|skill: did not load)/,
        );
      }
    });
  }
});

const MAIN_NO_AUDIENCE = `import React from 'react';
import ReactDOM from 'react-dom/client';
import { Auth0Provider } from '@auth0/auth0-react';
import App from './App';

ReactDOM.createRoot(document.getElementById('root')).render(
  <Auth0Provider domain={import.meta.env.VITE_AUTH0_DOMAIN} clientId={import.meta.env.VITE_AUTH0_CLIENT_ID}>
    <App />
  </Auth0Provider>,
);
`;
