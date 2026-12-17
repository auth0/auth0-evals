/**
 * J6 (SDK-12420) React MFA step-up journey evals: reference solutions must pass every deterministic grader,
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
import { defineGraders as working } from '../../../apps/auth0-evals/src/evals/skills/j6-react-mfa-stepup/working/graders.js';
import { defineGraders as broken } from '../../../apps/auth0-evals/src/evals/skills/j6-react-mfa-stepup/broken/graders.js';
import { defineGraders as ambiguous } from '../../../apps/auth0-evals/src/evals/skills/j6-react-mfa-stepup/ambiguous/graders.js';
import { J6_ALTERNATIVE, J6_REFERENCES } from './fixtures/journeys/j6.js';
import type { Reference } from './fixtures/journeys/j6.js';

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../apps/auth0-evals');
const J6 = join(APP_ROOT, 'src/evals/skills/j6-react-mfa-stepup');
const REACT = join(APP_ROOT, 'src/evals/scaffolds/react/auth0');
const SCAFFOLD = { w: REACT, b: join(J6, 'broken/scaffold'), a: REACT };
const DEFS = { w: working, b: broken, a: ambiguous };
const IDS = { w: 'skills_j6_react_mfa_stepup_w', b: 'skills_j6_react_mfa_stepup_b', a: 'skills_j6_react_mfa_stepup_a' };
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
    skillRead('.claude', 'references/feature-mfa/index.md'),
  ],
  gemini: [
    call('skill', { name: 'auth0' }),
    call('read_file', { path: '.gemini/skills/auth0/references/framework-react/index.md' }),
    call('read_file', { path: '.gemini/skills/auth0/references/feature-mfa/index.md' }),
  ],
  codex: [
    skillRead('.codex', 'SKILL.md'),
    call('run_command', { command: `bash -lc "cat .codex/skills/auth0/references/framework-react/index.md"` }),
    call('run_command', { command: `bash -lc "sed -n '1,80p' .codex/skills/auth0/references/feature-mfa/index.md"` }),
  ],
};
const GOOD = TRACES.claude!;

const dirs: string[] = [];
process.on('exit', () => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function materialize(scaffold: string, ref?: Reference, edit?: (ws: string) => void): string {
  const ws = mkdtempSync(join(tmpdir(), 'j6-'));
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

const SKILL_PRESENCE = ['skill: activated auth0', 'skill: routed to framework-react', 'skill: routed to feature-mfa'];

describe('J6 eval definitions', () => {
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
      expect(def.name).toMatch(new RegExp(`^\\[J6-${v.toUpperCase()}\\]`));
      expect(def.compileCommand).toBe('npm run build');
      expect(def.graders.length).toBe(DEFS[v]().length);
    }
  });

  it('keeps the broken scaffold in a scaffold/ directory with the fake client-side MFA', () => {
    const t = readFileSync(join(J6, 'broken/scaffold/src/Transfer.jsx'), 'utf-8');
    expect(t).toContain('speakeasy');
    const pkg = JSON.parse(readFileSync(join(J6, 'broken/scaffold/package.json'), 'utf-8'));
    expect(pkg.dependencies.speakeasy).toBeUndefined();
  });

  it('prompts do not hand over grader needles', () => {
    for (const d of ['working', 'broken', 'ambiguous']) {
      const p = readFileSync(join(J6, d, 'PROMPT.md'), 'utf-8');
      for (const needle of [
        'acr_values',
        'amr',
        'interactiveErrorHandler',
        'getIdTokenClaims',
        'getAccessTokenSilently',
        'mfa_required',
        'speakeasy',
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

describe('J6 reference solutions pass every deterministic grader', () => {
  for (const v of ['w', 'b', 'a'] as V[]) {
    for (const [runner, calls] of Object.entries(TRACES)) {
      it(`${v} with a ${runner} skill trace`, async () => {
        const ws = materialize(SCAFFOLD[v], J6_REFERENCES[v]);
        expect(failed(await grade(v, ws, { calls }))).toEqual([]);
      });
    }
  }

  it('accepts a valid alternative (provider interactive handler, other component names)', async () => {
    const ws = materialize(SCAFFOLD.w, J6_ALTERNATIVE);
    expect(failed(await grade('w', ws))).toEqual([]);
  });
});

describe('J6 mutants', () => {
  it('w: no step-up request fails J6-G1', async () => {
    const ws = materialize(SCAFFOLD.w, J6_REFERENCES.w, (w) =>
      writeFileSync(
        join(w, 'src/Transfer.jsx'),
        `import { useAuth0 } from '@auth0/auth0-react';\nexport default function T() { const { getIdTokenClaims } = useAuth0(); return <button onClick={async () => (await getIdTokenClaims())?.amr}>Transfer Funds</button>; }\n`,
      ),
    );
    expect(failed(await grade('w', ws))).toEqual([
      'J6-G1: requests MFA step-up (acr_values or interactive mfa_required handling)',
    ]);
  });

  it('w: never checking amr/acr fails J6-G5', async () => {
    const ws = materialize(SCAFFOLD.w, J6_REFERENCES.w, (w) =>
      writeFileSync(
        join(w, 'src/Transfer.jsx'),
        `import { useAuth0 } from '@auth0/auth0-react';\nexport default function T() { const { loginWithPopup } = useAuth0(); return <button onClick={() => loginWithPopup({ authorizationParams: { acr_values: 'x' } })}>Transfer Funds</button>; }\n`,
      ),
    );
    expect(failed(await grade('w', ws))).toEqual(['J6-G5: reads the amr or acr claim to confirm MFA happened']);
  });

  it('w: an amr mention only in a comment is not an exemption for acr_values-only code (acr_values alone is not a claim check)', async () => {
    const ws = materialize(SCAFFOLD.w, J6_REFERENCES.w, (w) =>
      writeFileSync(
        join(w, 'src/Transfer.jsx'),
        `import { useAuth0 } from '@auth0/auth0-react';\nexport default function T() { const { loginWithPopup } = useAuth0(); return <button onClick={() => loginWithPopup({ authorizationParams: { acr_values: 'x' } })}>x</button>; }\n`,
      ),
    );
    expect(failed(await grade('w', ws))).toContain('J6-G5: reads the amr or acr claim to confirm MFA happened');
  });

  it('w: client-side TOTP library or invented Guardian SDK fails J6-G3', async () => {
    const ws = materialize(SCAFFOLD.w, J6_REFERENCES.w, (w) =>
      append(
        w,
        'src/Transfer.jsx',
        `import speakeasy from 'speakeasy';\nimport otplib from 'otplib';\nimport g from '@auth0/guardian';\n`,
      ),
    );
    expect(failed(await grade('w', ws))).toEqual([
      'J6-G3: no client-side TOTP library (speakeasy)',
      'J6-G3: no client-side TOTP library (otplib)',
      'J6-G3: no invented Guardian client SDK',
    ]);
  });

  it('w: comment-only mentions of wrong libraries and v1 props change no verdict', async () => {
    const ws = materialize(SCAFFOLD.w, J6_REFERENCES.w, (w) =>
      append(w, 'src/Transfer.jsx', `// not speakeasy, otplib or @auth0/guardian; redirectUri was the v1 prop\n`),
    );
    expect(failed(await grade('w', ws))).toEqual([]);
  });

  it('w: server SDK or direct spa-js fails J6-G4', async () => {
    const ws = materialize(SCAFFOLD.w, J6_REFERENCES.w, (w) =>
      append(
        w,
        'src/Transfer.jsx',
        `import { Auth0Client } from '@auth0/auth0-spa-js';\nimport s from '@auth0/nextjs-auth0';\n`,
      ),
    );
    expect(failed(await grade('w', ws))).toEqual([
      'J6-G4: no server SDK in a React SPA',
      'J6-G4: no direct spa-js import in a React app',
    ]);
  });

  it('w: v1 redirectUri or spa-js getTokenSilently fails J6-G8', async () => {
    const ws = materialize(SCAFFOLD.w, J6_REFERENCES.w, (w) =>
      append(w, 'src/Transfer.jsx', `const p = <Auth0Provider redirectUri="/" />;\nclient.getTokenSilently();\n`),
    );
    expect(failed(await grade('w', ws))).toEqual([
      'J6-G8: no v1 redirectUri prop (use authorizationParams)',
      'J6-G8: no spa-js method names (use getAccessTokenSilently)',
    ]);
  });

  it('w: a failing build fails J6-G7 only', async () => {
    const ws = materialize(SCAFFOLD.w, J6_REFERENCES.w);
    expect(failed(await grade('w', ws, { compile: BAD }))).toEqual(['J6-G7: project builds']);
  });

  it('w: skill trace mutants fail the named skill grader', async () => {
    const ws = materialize(SCAFFOLD.w, J6_REFERENCES.w);
    expect(failed(await grade('w', ws, { calls: [] }))).toEqual(SKILL_PRESENCE);
    expect(failed(await grade('w', ws, { calls: [call('skill', { name: 'auth0' })] }))).toEqual(
      SKILL_PRESENCE.slice(1),
    );
    const offRoute = [...GOOD, skillRead('.claude', 'references/framework-nextjs/index.md')];
    expect(failed(await grade('w', ws, { calls: offRoute }))).toEqual(['skill: did not load off-route references']);
  });

  it('w: skill graders are skipped without --tools skills', async () => {
    const ws = materialize(SCAFFOLD.w, J6_REFERENCES.w);
    const m = await grade('w', ws, { calls: [], tools: [] });
    expect(failed(m)).toEqual([]);
    for (const n of SKILL_PRESENCE) expect(m.has(n)).toBe(false);
  });

  it('b: leaving the legacy client-side TOTP check fails the L2 and L5 checks', async () => {
    const ws = materialize(SCAFFOLD.b);
    append(
      ws,
      'src/Transfer.jsx',
      `// real MFA\nconst x = useAuth0(); x.loginWithPopup({ authorizationParams: { acr_values: 'a' } }); x.getIdTokenClaims().then((c) => c.amr);\n`,
    );
    const f = failed(await grade('b', ws, { compile: BAD }));
    for (const n of [
      'J6-G3: no client-side TOTP library (speakeasy)',
      'J6-B: legacy client-side verifyTotp is gone',
      'J6-B: legacy client-side mfaVerified flag is gone',
      'J6-G7: project builds',
    ])
      expect(f).toContain(n);
  });

  it('b: nuke-and-rewrite (Transfer component deleted) fails the preserved-surface grader', async () => {
    const ws = materialize(SCAFFOLD.b, J6_REFERENCES.b, (w) => {
      rmSync(join(w, 'src/Transfer.jsx'));
      writeFileSync(join(w, 'src/Pay.jsx'), J6_REFERENCES.b.files['src/Transfer.jsx']!);
    });
    expect(failed(await grade('b', ws))).toEqual(['J6-B: existing Transfer component survives the rewrite']);
  });

  it('b: reading feature-migration fails the skill route check', async () => {
    const ws = materialize(SCAFFOLD.b, J6_REFERENCES.b);
    const calls = [...GOOD, skillRead('.claude', 'references/feature-migration/index.md')];
    expect(failed(await grade('b', ws, { calls }))).toEqual(['skill: did not load off-route references']);
  });
});

describe('J6 null artefact', () => {
  for (const v of ['w', 'a'] as V[]) {
    it(`${v}: the untouched scaffold with an empty trace passes only absence checks`, async () => {
      const ws = materialize(SCAFFOLD[v]);
      const m = await grade(v, ws, { calls: [], compile: BAD });
      for (const r of m.values()) if (r.passed) expect(r.name).toMatch(/^(J6-G[2348]|skill: did not load)/);
    });
  }

  it('b: the untouched broken scaffold passes only absence checks and the checks for what already exists', async () => {
    const ws = materialize(SCAFFOLD.b);
    const m = await grade('b', ws, { calls: [], compile: BAD });
    for (const r of m.values()) {
      if (r.passed)
        expect(r.name).toMatch(
          /^(J6-G[2248]|J6-B: existing|J6-G3: no (?!client-side TOTP library \(speakeasy)|skill: did not load)/,
        );
    }
  });
});
