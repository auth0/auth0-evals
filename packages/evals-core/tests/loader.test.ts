/**
 * Happy path tests for src/loader.ts
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { makeTmpDir } from './tmp.js';
import { fileURLToPath } from 'node:url';
import { loadEval, resolveFixturePath } from '../src/loader.js';
import { EvalConfigError, EvalNotFoundError } from '../src/errors.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
// Absolute path to graders package so dynamically-created graders.ts in tmpdir can import it
const GRADERS_ABS_PATH = resolve(__dirname, '../../evals-graders/dist/index.js');

// ── Helpers ───────────────────────────────────────────────────────────────────

const EVAL_CONFIG = {
  id: 'my_eval',
  name: 'My Eval',
  category: 'quickstarts',
  path: 'my_eval',
};

const MINIMAL_PROMPT = '## Task\nDo the task.\n';

const DEFAULT_GRADERS = `import { contains } from '${GRADERS_ABS_PATH}';
export function defineGraders() {
  return [contains('Auth0Provider')];
}
`;

function makeEvalDir(
  base: string,
  promptText = MINIMAL_PROMPT,
  gradersText = DEFAULT_GRADERS,
  scaffoldFiles?: Record<string, string>,
): string {
  const evalDir = join(base, 'my_eval');
  mkdirSync(evalDir, { recursive: true });
  writeFileSync(join(evalDir, 'PROMPT.md'), promptText);
  writeFileSync(join(evalDir, 'graders.ts'), gradersText);
  if (scaffoldFiles) {
    const scaffold = join(evalDir, 'scaffold');
    mkdirSync(scaffold, { recursive: true });
    for (const [rel, content] of Object.entries(scaffoldFiles)) {
      const dest = join(scaffold, rel);
      mkdirSync(join(dest, '..'), { recursive: true });
      writeFileSync(dest, content);
    }
  }
  return evalDir;
}

const tmpDir = makeTmpDir('loader_test_');
let tmpBase: string;

beforeEach(() => {
  tmpBase = tmpDir();
});

// ── PROMPT.md parsing tests ───────────────────────────────────────────────────

describe('loadEval - PROMPT.md parsing', () => {
  it('parses frontmatter and sections', async () => {
    makeEvalDir(
      tmpBase,
      '---\nskills: auth0-react\nname: React Quickstart\n---\n\n## System\nYou are an expert React developer.\n\n## Task\nAdd Auth0 authentication to the React app.\n',
    );

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(result.baselineSystemPrompt).toContain('expert React developer');
    expect(result.userPrompt).toContain('Add Auth0 authentication');
    expect(result.skills).toEqual(['auth0-react']);
  });

  it('parses sections without frontmatter', async () => {
    makeEvalDir(tmpBase, '## System\nYou are a developer.\n\n## Task\nWrite some code.\n');

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(result.baselineSystemPrompt).toContain('You are a developer');
    expect(result.userPrompt).toContain('Write some code');
    expect(result.skills).toEqual([]);
  });

  it('uses full text as task prompt without sections', async () => {
    makeEvalDir(tmpBase, 'Add Auth0 to the app.');

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(result.baselineSystemPrompt).toContain('official Auth0 SDK');
    expect(result.userPrompt).toContain('Add Auth0 to the app');
  });

  it('exposes frontmatter in metadata', async () => {
    makeEvalDir(tmpBase, '---\nprovider_name: MyProvider\nprovider_url: example.com\n---\n\n## Task\nDo the task.\n');

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(result.metadata.provider_name).toBe('MyProvider');
    expect(result.metadata.provider_url).toBe('example.com');
  });

  it('parses CRLF line endings correctly', async () => {
    const crlf = (s: string) => s.replace(/\n/g, '\r\n');
    makeEvalDir(
      tmpBase,
      crlf('---\nskills: auth0-react\n---\n\n## System\nYou are a developer.\n\n## Task\nAdd Auth0.\n'),
    );

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(result.baselineSystemPrompt).toContain('You are a developer.');
    expect(result.userPrompt).toContain('Add Auth0.');
    expect(result.skills).toEqual(['auth0-react']);
  });

  it('throws EvalConfigError with path when PROMPT.md is missing', async () => {
    const evalDir = join(tmpBase, 'my_eval');
    mkdirSync(evalDir, { recursive: true });
    writeFileSync(join(evalDir, 'graders.ts'), DEFAULT_GRADERS);

    const err = await loadEval(EVAL_CONFIG, tmpBase).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EvalConfigError);
    expect((err as EvalConfigError).message).toContain('PROMPT.md not found');
    expect((err as EvalConfigError).message).toContain(evalDir);
  });
});

// ── setup_command frontmatter tests ──────────────────────────────────────────

describe('loadEval - setupCommand', () => {
  it('parses setup_command from frontmatter', async () => {
    makeEvalDir(tmpBase, '---\nskills: auth0-react\nsetup_command: npm install\n---\n\n## Task\nDo the task.\n');

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(result.setupCommand).toBe('npm install');
  });

  it('returns undefined when setup_command is absent', async () => {
    makeEvalDir(tmpBase, '---\nskills: auth0-react\n---\n\n## Task\nDo the task.\n');

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(result.setupCommand).toBeUndefined();
  });
});

// ── compile_command frontmatter tests ────────────────────────────────────────

describe('loadEval - compileCommand', () => {
  it('parses compile_command from frontmatter', async () => {
    makeEvalDir(tmpBase, '---\nskills: auth0-react\ncompile_command: npm run build\n---\n\n## Task\nDo the task.\n');

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(result.compileCommand).toBe('npm run build');
  });

  it('returns undefined when compile_command is absent', async () => {
    makeEvalDir(tmpBase, '---\nskills: auth0-react\n---\n\n## Task\nDo the task.\n');

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(result.compileCommand).toBeUndefined();
  });
});

// ── provision frontmatter tests ───────────────────────────────────────────────

describe('loadEval - provision', () => {
  it('parses provision from frontmatter', async () => {
    makeEvalDir(tmpBase, '---\nskills: auth0\nprovision: auth0-tenant\n---\n\n## Task\nConfigure the tenant.\n');

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(result.provision).toBe('auth0-tenant');
  });

  it('returns undefined when provision is absent', async () => {
    makeEvalDir(tmpBase, '---\nskills: auth0\n---\n\n## Task\nDo the task.\n');

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(result.provision).toBeUndefined();
  });
});

// ── System prompt tests ───────────────────────────────────────────────────────

describe('loadEval - system prompt', () => {
  it('baselineSystemPrompt is parsed from ## System section', async () => {
    makeEvalDir(tmpBase, '## System\nGeneric system prompt.\n\n## Task\nDo the task.\n');

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(result.baselineSystemPrompt).toContain('Generic system prompt');
  });

  it('always appends the standing SDK instruction to a ## System section', async () => {
    makeEvalDir(tmpBase, '## System\nDomain: dev.example.com\n\n## Task\nDo the task.\n');

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(result.baselineSystemPrompt).toContain('Domain: dev.example.com');
    expect(result.baselineSystemPrompt).toContain('official Auth0 SDK');
  });
});

// ── Scaffold loading tests ────────────────────────────────────────────────────

describe('loadEval - systemContext', () => {
  it('is the ## System text without the standing SDK instruction', async () => {
    makeEvalDir(tmpBase, '## System\nDomain: dev.example.com\n\n## Task\nDo the task.\n');
    const def = await loadEval(EVAL_CONFIG, tmpBase);
    expect(def.systemContext).toBe('Domain: dev.example.com');
  });

  it('is undefined when there is no ## System section', async () => {
    makeEvalDir(tmpBase, '## Task\nDo the task.\n');
    const def = await loadEval(EVAL_CONFIG, tmpBase);
    expect(def.systemContext).toBeUndefined();
  });
});

describe('loadEval - scaffold loading', () => {
  it('loads scaffold files', async () => {
    makeEvalDir(tmpBase, MINIMAL_PROMPT, DEFAULT_GRADERS, {
      'App.js': 'const App = () => <div/>;',
      'index.js': 'ReactDOM.render(<App/>, root);',
    });

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(Object.keys(result.scaffold).length).toBe(2);
    expect(Object.keys(result.scaffold).some((k) => k.includes('App.js'))).toBe(true);
    expect(Object.values(result.scaffold).some((v) => v.includes('const App'))).toBe(true);
  });

  it('returns empty scaffold when no scaffold dir', async () => {
    makeEvalDir(tmpBase);

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(result.scaffold).toEqual({});
  });

  it('preserves subdirectory paths in scaffold', async () => {
    makeEvalDir(tmpBase, MINIMAL_PROMPT, DEFAULT_GRADERS, { 'src/App.js': 'app code' });

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(Object.keys(result.scaffold)).toContain('src/App.js');
    expect(result.scaffold['src/App.js']).toBe('app code');
  });

  it('loads single scaffold file correctly', async () => {
    makeEvalDir(tmpBase, MINIMAL_PROMPT, DEFAULT_GRADERS, { 'main.swift': 'import Auth0' });

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(result.scaffold['main.swift']).toBe('import Auth0');
  });

  it('excludes scaffold files that escape via symlink', async () => {
    // Create an eval with a normal scaffold file
    makeEvalDir(tmpBase, MINIMAL_PROMPT, DEFAULT_GRADERS, { 'safe.txt': 'ok' });

    // Create an outside directory with a secret file
    const outside = join(tmpBase, 'outside');
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, 'secret.txt'), 'sensitive data');

    // Add a symlink inside the scaffold pointing outside
    const scaffoldDir = join(tmpBase, 'my_eval', 'scaffold');
    symlinkSync(outside, join(scaffoldDir, 'escaped'));

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    // The safe file should be loaded
    expect(result.scaffold['safe.txt']).toBe('ok');
    // The symlinked file should NOT be loaded (resolveInside rejects it)
    expect(result.scaffold['escaped/secret.txt']).toBeUndefined();
  });

  it('skips unreadable scaffold files and loads the rest', async () => {
    makeEvalDir(tmpBase, MINIMAL_PROMPT, DEFAULT_GRADERS, {
      'readable.txt': 'this is fine',
      'unreadable.txt': 'you cannot read me',
    });

    // Make one file unreadable
    chmodSync(join(tmpBase, 'my_eval', 'scaffold', 'unreadable.txt'), 0o000);

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(result.scaffold['readable.txt']).toBe('this is fine');
    expect(result.scaffold['unreadable.txt']).toBeUndefined();
  });
});

// ── frontmatter scaffold field tests ─────────────────────────────────────────

function makePromptWithScaffold(scaffoldPath: string): string {
  return `---\nid: my_eval\nname: My Eval\nscaffold: ${scaffoldPath}\n---\n\n## Task\nDo something.\n`;
}

function makeScaffoldVariant(base: string, relPath: string, files: Record<string, string>): void {
  const dir = join(base, relPath);
  mkdirSync(dir, { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    const dest = join(dir, rel);
    mkdirSync(join(dest, '..'), { recursive: true });
    writeFileSync(dest, content);
  }
}

describe('loadEval - frontmatter scaffold field', () => {
  it('uses scaffold path from frontmatter', async () => {
    makeScaffoldVariant(tmpBase, 'src/evals/scaffolds/react/auth0', { 'App.jsx': 'auth0 wired' });
    const evalDir = join(tmpBase, 'my_eval');
    mkdirSync(evalDir, { recursive: true });
    writeFileSync(join(evalDir, 'PROMPT.md'), makePromptWithScaffold('src/evals/scaffolds/react/auth0'));
    writeFileSync(join(evalDir, 'graders.ts'), DEFAULT_GRADERS);

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(result.scaffold['App.jsx']).toBe('auth0 wired');
  });

  it('falls back to local scaffold/ when no scaffold field in frontmatter', async () => {
    makeEvalDir(tmpBase, MINIMAL_PROMPT, DEFAULT_GRADERS, { 'local.js': 'local scaffold' });

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(result.scaffold['local.js']).toBe('local scaffold');
  });

  it('throws EvalConfigError when scaffold path escapes project root', async () => {
    const evalDir = join(tmpBase, 'my_eval');
    mkdirSync(evalDir, { recursive: true });
    writeFileSync(join(evalDir, 'PROMPT.md'), makePromptWithScaffold('../../../etc/passwd'));
    writeFileSync(join(evalDir, 'graders.ts'), DEFAULT_GRADERS);

    const err = await loadEval(EVAL_CONFIG, tmpBase).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EvalConfigError);
    expect((err as EvalConfigError).message).toContain('scaffold path is invalid');
  });

  it('throws EvalConfigError when scaffold path does not exist', async () => {
    const evalDir = join(tmpBase, 'my_eval');
    mkdirSync(evalDir, { recursive: true });
    writeFileSync(join(evalDir, 'PROMPT.md'), makePromptWithScaffold('scaffolds/does-not-exist'));
    writeFileSync(join(evalDir, 'graders.ts'), DEFAULT_GRADERS);

    const err = await loadEval(EVAL_CONFIG, tmpBase).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EvalConfigError);
    expect((err as EvalConfigError).message).toContain('does not exist');
  });
});

// ── Graders loading tests ─────────────────────────────────────────────────────

describe('loadEval - graders loading', () => {
  it('loads graders from graders.ts', async () => {
    makeEvalDir(tmpBase);

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(result.graders.length).toBe(1);
    expect(result.graders[0].kind).toBe('contains');
    expect(result.graders[0].needle).toBe('Auth0Provider');
  });

  it('loads multiple graders', async () => {
    makeEvalDir(
      tmpBase,
      MINIMAL_PROMPT,
      `import { contains, matches } from '${GRADERS_ABS_PATH}';
export function defineGraders() {
  return [contains('Auth0Provider'), matches('useAuth0')];
}
`,
    );

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(result.graders.length).toBe(2);
    expect(new Set(result.graders.map((g) => g.kind))).toEqual(new Set(['contains', 'matches']));
  });

  it('throws EvalConfigError with path when graders.ts is missing', async () => {
    const evalDir = join(tmpBase, 'my_eval');
    mkdirSync(evalDir, { recursive: true });
    writeFileSync(join(evalDir, 'PROMPT.md'), MINIMAL_PROMPT);

    const err = await loadEval(EVAL_CONFIG, tmpBase).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EvalConfigError);
    expect((err as EvalConfigError).message).toContain('graders file not found');
    expect((err as EvalConfigError).message).toContain(evalDir);
  });

  it('throws EvalConfigError with path when defineGraders is missing from graders.ts', async () => {
    const evalDir = makeEvalDir(tmpBase, MINIMAL_PROMPT, '// no defineGraders function here\n');

    const err = await loadEval(EVAL_CONFIG, tmpBase).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EvalConfigError);
    expect((err as EvalConfigError).message).toContain('graders.ts missing defineGraders()');
    expect((err as EvalConfigError).message).toContain(evalDir);
  });
});

describe('loadEval - skipGraders', () => {
  it('returns no graders and does not require a graders file', async () => {
    const evalDir = join(tmpBase, 'my_eval');
    mkdirSync(evalDir, { recursive: true });
    writeFileSync(join(evalDir, 'PROMPT.md'), MINIMAL_PROMPT);

    const result = await loadEval(EVAL_CONFIG, tmpBase, { skipGraders: true });
    expect(result.graders).toEqual([]);
    expect(result.userPrompt).toBe('Do the task.');
  });

  it('does not import graders.ts even when it would throw on import', async () => {
    makeEvalDir(tmpBase, MINIMAL_PROMPT, "throw new Error('graders must not be imported');\n");

    const result = await loadEval(EVAL_CONFIG, tmpBase, { skipGraders: true });
    expect(result.graders).toEqual([]);
    await expect(loadEval(EVAL_CONFIG, tmpBase)).rejects.toThrow();
  });

  it('still loads graders by default', async () => {
    makeEvalDir(tmpBase);
    const result = await loadEval(EVAL_CONFIG, tmpBase, { skipGraders: false });
    expect(result.graders).toHaveLength(1);
  });
});

// ── Integration tests ─────────────────────────────────────────────────────────

describe('loadEval - integration', () => {
  it('returns a fully populated EvalDefinition', async () => {
    const evalDir = join(tmpBase, 'my_eval');
    mkdirSync(evalDir, { recursive: true });
    writeFileSync(
      join(evalDir, 'PROMPT.md'),
      '---\nskills: auth0-react\nname: My Eval\nprovider_name: Auth0\n---\n\n## System\nYou are an expert.\n\n## Task\nAdd authentication.\n',
    );
    writeFileSync(join(evalDir, 'graders.ts'), DEFAULT_GRADERS);
    const scaffoldDir = join(evalDir, 'scaffold');
    mkdirSync(scaffoldDir, { recursive: true });
    writeFileSync(join(scaffoldDir, 'App.js'), '// starter');

    const result = await loadEval(EVAL_CONFIG, tmpBase);

    expect(result.id).toBe('my_eval');
    expect(result.name).toBe('My Eval');
    expect(result.graders.length).toBe(1);
    expect(result.graders[0].kind).toBe('contains');
    expect('App.js' in result.scaffold).toBe(true);
    expect(result.skills).toEqual(['auth0-react']);
  });

  it('throws EvalNotFoundError when eval directory is missing', async () => {
    const evalConfig = { id: 'nonexistent', name: 'None', category: 'x', path: 'nonexistent' };
    const err = await loadEval(evalConfig, tmpBase).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EvalNotFoundError);
    expect((err as EvalNotFoundError).message).toContain('nonexistent');
  });
});

// ── fixture.ts loading ────────────────────────────────────────────────────────

describe('loadEval - fixture.ts', () => {
  it('leaves fixture undefined when there is no fixture.ts', async () => {
    makeEvalDir(tmpBase);
    const result = await loadEval(EVAL_CONFIG, tmpBase);
    expect(result.fixture).toBeUndefined();
  });

  it('loads the default export of fixture.ts', async () => {
    const evalDir = makeEvalDir(tmpBase);
    writeFileSync(join(evalDir, 'fixture.ts'), 'export default { seed: async () => ({ a: 1 }) };\n');
    const result = await loadEval(EVAL_CONFIG, tmpBase);
    expect(typeof result.fixture?.seed).toBe('function');
    await expect(result.fixture!.seed!({} as never)).resolves.toEqual({ a: 1 });
  });

  it('throws EvalConfigError mentioning defineFixture when there is no default export', async () => {
    const evalDir = makeEvalDir(tmpBase);
    writeFileSync(join(evalDir, 'fixture.ts'), 'export const notDefault = {};\n');
    const err = await loadEval(EVAL_CONFIG, tmpBase).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EvalConfigError);
    expect((err as Error).message).toContain('defineFixture');
  });

  it('throws EvalConfigError naming a hook that is not a function', async () => {
    const evalDir = makeEvalDir(tmpBase);
    writeFileSync(join(evalDir, 'fixture.ts'), "export default { cleanup: 'nope' };\n");
    const err = await loadEval(EVAL_CONFIG, tmpBase).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EvalConfigError);
    expect((err as Error).message).toContain('cleanup');
  });
});

describe('loadEval - fixture graders need a fixture.ts', () => {
  const FIXTURE_TS = 'export default { seed: async () => ({ a: 1 }) };\n';
  const gradersUsing = (call: string, names: string) => `import { ${names}, GraderLevel } from '${GRADERS_ABS_PATH}';
export function defineGraders() {
  return [${call}];
}
`;
  const TENANT_STATE = gradersUsing("tenantState('state ok', GraderLevel.L4, () => true)", 'tenantState');
  const SECRET_NOT_EXPOSED = gradersUsing('secretNotExposed()', 'secretNotExposed');

  it.each([
    ['tenantState', TENANT_STATE],
    ['secretNotExposed', SECRET_NOT_EXPOSED],
  ])('rejects a %s grader when there is no fixture.ts', async (_name, graders) => {
    makeEvalDir(tmpBase, MINIMAL_PROMPT, graders);
    const err = await loadEval(EVAL_CONFIG, tmpBase).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EvalConfigError);
    expect((err as Error).message).toContain('fixture.ts');
  });

  it.each([
    ['tenantState', TENANT_STATE],
    ['secretNotExposed', SECRET_NOT_EXPOSED],
  ])('loads a %s grader when fixture.ts exists', async (_name, graders) => {
    const evalDir = makeEvalDir(tmpBase, MINIMAL_PROMPT, graders);
    writeFileSync(join(evalDir, 'fixture.ts'), FIXTURE_TS);
    const result = await loadEval(EVAL_CONFIG, tmpBase);
    expect(result.graders).toHaveLength(1);
    expect(result.fixture).toBeDefined();
  });

  it('loads graders without fixture kinds when there is no fixture.ts', async () => {
    makeEvalDir(tmpBase);
    const result = await loadEval(EVAL_CONFIG, tmpBase);
    expect(result.graders).toHaveLength(1);
    expect(result.fixture).toBeUndefined();
  });

  it.each([
    ['tenantState', TENANT_STATE],
    ['secretNotExposed', SECRET_NOT_EXPOSED],
  ])('does not check %s graders when skipGraders is set', async (_name, graders) => {
    makeEvalDir(tmpBase, MINIMAL_PROMPT, graders);
    const result = await loadEval(EVAL_CONFIG, tmpBase, { skipGraders: true });
    expect(result.graders).toEqual([]);
  });
});

describe('resolveFixturePath', () => {
  const makeRoot = makeTmpDir('fixture_path_');
  let root: string;
  const config = { id: 'x_y', name: 'XY', category: 'c', path: 'src/evals/x/y' };

  beforeEach(() => {
    root = makeRoot();
  });

  function touch(rel: string): string {
    const full = join(root, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, '');
    return full;
  }

  it('returns undefined when fixture.ts is missing, even if a stale dist fixture.js exists', () => {
    touch('dist/evals/x/y/fixture.js');
    expect(resolveFixturePath(config, root)).toBeUndefined();
  });

  it('returns the dist path when both src and dist exist', () => {
    touch('src/evals/x/y/fixture.ts');
    const dist = touch('dist/evals/x/y/fixture.js');
    expect(resolveFixturePath(config, root)).toBe(dist);
  });

  it('returns the src path when only src exists', () => {
    const src = touch('src/evals/x/y/fixture.ts');
    expect(resolveFixturePath(config, root)).toBe(src);
  });
});

// ── configs frontmatter and skill grader gating ───────────────────────────────

describe('loadEval - configs frontmatter', () => {
  const SKILL_GRADERS = `import { skillActivated } from '${GRADERS_ABS_PATH}';
export function defineGraders() {
  return [skillActivated('auth0', 'skill: activated')];
}
`;

  it('parses configs from frontmatter', async () => {
    makeEvalDir(tmpBase, '---\nconfigs: [agent+skills]\n---\n## Task\nGo.\n');
    expect((await loadEval(EVAL_CONFIG, tmpBase)).configs).toEqual(['agent+skills']);
  });

  it('leaves configs undefined when absent', async () => {
    makeEvalDir(tmpBase);
    expect((await loadEval(EVAL_CONFIG, tmpBase)).configs).toBeUndefined();
  });

  it('throws naming the eval for an unknown config', async () => {
    makeEvalDir(tmpBase, '---\nconfigs: [agent+skils]\n---\n## Task\nGo.\n');
    await expect(loadEval(EVAL_CONFIG, tmpBase)).rejects.toThrow(/my_eval.*agent\+skils/);
  });

  it('allows skill graders when configs is exactly [agent+skills]', async () => {
    makeEvalDir(tmpBase, '---\nconfigs: [agent+skills]\n---\n## Task\nGo.\n', SKILL_GRADERS);
    expect((await loadEval(EVAL_CONFIG, tmpBase)).graders).toHaveLength(1);
  });

  it.each([
    ['no configs', '## Task\nGo.\n'],
    ['agent only', '---\nconfigs: [agent]\n---\n## Task\nGo.\n'],
    ['agent+mcp+skills', '---\nconfigs: [agent+mcp+skills]\n---\n## Task\nGo.\n'],
    ['agent+skills and agent', '---\nconfigs: [agent+skills, agent]\n---\n## Task\nGo.\n'],
  ])('throws naming eval and grader for a skill grader with %s', async (_label, prompt) => {
    makeEvalDir(tmpBase, prompt, SKILL_GRADERS);
    await expect(loadEval(EVAL_CONFIG, tmpBase)).rejects.toThrow(/my_eval.*skill: activated/);
  });

  it.each(['skillNotActivated', 'readSkillReference', 'notReadSkillReference'])('also gates %s', async (fn) => {
    const arg = fn === 'skillNotActivated' ? '' : "'references/x/index.md'";
    makeEvalDir(
      tmpBase,
      MINIMAL_PROMPT,
      `import { ${fn} } from '${GRADERS_ABS_PATH}';\nexport function defineGraders() { return [${fn}(${arg})]; }\n`,
    );
    await expect(loadEval(EVAL_CONFIG, tmpBase)).rejects.toThrow(/my_eval/);
  });
});
