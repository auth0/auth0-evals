/**
 * Unit tests for skills strategy: copySkillsToWorkspace(),
 * CopySkillsStrategy, and SkillsManager.
 *
 * Uses setFrameworkConfig() to initialize the singleton, and mocks external
 * modules (node:fs, node:child_process) for isolation.
 */

import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { EvalDefinition, FrameworkConfig } from '../src/index.js';

vi.mock('node:child_process', () => ({ execFileSync: vi.fn() }));
vi.mock('node:fs', () => ({
  existsSync: vi.fn().mockReturnValue(true),
  mkdirSync: vi.fn(),
  rmSync: vi.fn(),
  copyFileSync: vi.fn(),
  realpathSync: vi.fn((p: string) => p),
  readdirSync: vi.fn(() => []),
}));

// Mock collectFiles since it uses fs internals that don't work with our mocked fs
vi.mock('../src/workspace/index.js', async () => {
  const actual = await vi.importActual('../src/workspace/index.js');
  return {
    ...actual,
    collectFiles: vi.fn().mockReturnValue(['README.md', 'SKILL.md']),
  };
});

// ── Test config ──────────────────────────────────────────────────────────────

const TEST_CONFIG: FrameworkConfig = {
  evalsDir: 'src/evals',
  proxy: { baseUrl: 'https://llm.example.com/v1' },
  mcp: { servers: { 'auth0-docs': { type: 'http', url: 'https://auth0.com/docs/mcp' } } },
  skills: {
    remoteRepos: [
      {
        url: 'https://github.com/auth0/agent-skills.git',
        localPath: 'skills-remote/auth0-skills',
        skillsPath: 'plugins/auth0/skills',
      },
    ],
    localDirs: ['skills'],
  },
  judge: { model: 'claude-opus-4-7', maxTokens: 1024, maxCodeChars: 16384 },
  models: { known: [], default: 'gpt-5.4', modelIds: {} },
};

// ── Helpers ────────────────────────────────────────────────────────────────────

function makeEvalDef(overrides: Partial<EvalDefinition> = {}): EvalDefinition {
  return {
    id: 'test',
    name: 'Test Eval',
    category: 'quickstarts',
    path: '/tmp/test',
    baselineSystemPrompt: '',
    userPrompt: 'Add authentication.',
    graders: [],
    scaffold: {},
    skills: [],
    metadata: {},
    ...overrides,
  };
}

// We need to dynamically import the module under test after mocks are in place
// and after resetting the singleton
async function importSkills() {
  return await import('../src/runners/skills/strategy.js');
}

async function importConfig() {
  return await import('../src/runners/skills/config.js');
}

beforeEach(async () => {
  vi.resetModules();
  vi.unstubAllGlobals();
  // Must import AFTER resetModules to get the fresh singleton
  const { setFrameworkConfig, resetSkillsManager } = await import('../src/index.js');
  setFrameworkConfig(TEST_CONFIG as FrameworkConfig);
  resetSkillsManager();
  // Reset mocked fs functions to defaults (existsSync=true simulates a cloned repo)
  const fs = vi.mocked(await import('node:fs'));
  fs.existsSync.mockReturnValue(true);
  fs.copyFileSync.mockReset();
  fs.mkdirSync.mockReset();
  const cp = vi.mocked(await import('node:child_process'));
  vi.mocked(cp.execFileSync as (...args: unknown[]) => unknown).mockReset();
  // Reset collectFiles mock
  const { collectFiles } = vi.mocked(await import('../src/workspace/index.js'));
  vi.mocked(collectFiles).mockReturnValue(['README.md', 'SKILL.md']);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// ── SkillsManager ─────────────────────────────────────────────────────────────

describe('SkillsManager', () => {
  it('resolves skills from local dirs before remote repos', async () => {
    const fs = vi.mocked(await import('node:fs'));
    // Only the local dir path exists
    fs.existsSync.mockImplementation((p: unknown) => typeof p === 'string' && p.includes('/skills/my-skill'));
    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: ['skills'],
      remoteRepos: [{ url: 'https://example.com/repo.git', localPath: 'remote', skillsPath: '.' }],
    });

    const result = manager.resolveSkillDir('my-skill');

    expect(result).toContain('/skills/my-skill');
    expect(result).not.toContain('remote');
  });

  it('falls back to remote repos when skill not in local dirs', async () => {
    const fs = vi.mocked(await import('node:fs'));
    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: ['skills'],
      remoteRepos: [{ url: 'https://example.com/repo.git', localPath: 'remote', skillsPath: 'plugins' }],
    });

    // Only the remote path exists
    fs.existsSync.mockImplementation((p: unknown) => typeof p === 'string' && p.includes('remote/plugins/my-skill'));

    const result = manager.resolveSkillDir('my-skill');

    expect(result).toContain('remote/plugins/my-skill');
  });

  it('supports multiple local directories in order', async () => {
    const fs = vi.mocked(await import('node:fs'));
    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: ['skills-a', 'skills-b'],
      remoteRepos: [],
    });

    // Only skills-b has the skill
    fs.existsSync.mockImplementation((p: unknown) => typeof p === 'string' && p.includes('skills-b/my-skill'));

    const result = manager.resolveSkillDir('my-skill');

    expect(result).toContain('skills-b/my-skill');
  });

  it('supports multiple remote repos in order', async () => {
    const fs = vi.mocked(await import('node:fs'));
    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: [],
      remoteRepos: [
        { url: 'https://example.com/repo-a.git', localPath: 'remote-a', skillsPath: '.' },
        { url: 'https://example.com/repo-b.git', localPath: 'remote-b', skillsPath: '.' },
      ],
    });

    // Only remote-b has the skill
    fs.existsSync.mockImplementation((p: unknown) => typeof p === 'string' && p.includes('remote-b/my-skill'));

    const result = manager.resolveSkillDir('my-skill');

    expect(result).toContain('remote-b/my-skill');
  });

  it('returns null when skill not found in any location', async () => {
    const fs = vi.mocked(await import('node:fs'));
    fs.existsSync.mockReturnValue(false);
    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: ['skills'],
      remoteRepos: [{ url: 'https://example.com/repo.git', localPath: 'remote', skillsPath: '.' }],
    });

    const result = manager.resolveSkillDir('nonexistent');

    expect(result).toBeNull();
  });

  it('getSearchPaths returns local dirs then remote bases in order', async () => {
    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: ['skills-local-a', 'skills-local-b'],
      remoteRepos: [{ url: 'https://example.com/repo.git', localPath: 'remote-x', skillsPath: 'plugins' }],
    });

    const paths = manager.getSearchPaths();

    expect(paths).toHaveLength(3);
    expect(paths[0]).toContain('skills-local-a');
    expect(paths[1]).toContain('skills-local-b');
    expect(paths[2]).toContain('remote-x');
    expect(paths[2]).toContain('plugins');
  });

  it('ensureAllCloned clones each remote repo', async () => {
    const cp = vi.mocked(await import('node:child_process'));
    const fs = vi.mocked(await import('node:fs'));
    // No existing .git dirs
    fs.existsSync.mockReturnValue(false);

    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: [],
      remoteRepos: [
        { url: 'https://example.com/repo-a.git', localPath: 'remote-a' },
        { url: 'https://example.com/repo-b.git', localPath: 'remote-b' },
      ],
    });

    await manager.ensureAllCloned();

    // Two clone calls
    expect(cp.execFileSync).toHaveBeenCalledTimes(2);
    expect(cp.execFileSync).toHaveBeenCalledWith(
      'git',
      expect.arrayContaining(['clone', '--depth', '1', 'https://example.com/repo-a.git']),
      expect.anything(),
    );
    expect(cp.execFileSync).toHaveBeenCalledWith(
      'git',
      expect.arrayContaining(['clone', '--depth', '1', 'https://example.com/repo-b.git']),
      expect.anything(),
    );
  });

  it('ensureAllCloned fetches and resets when .git already exists', async () => {
    const cp = vi.mocked(await import('node:child_process'));
    const fs = vi.mocked(await import('node:fs'));
    fs.existsSync.mockReturnValue(true); // .git dir exists

    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: [],
      remoteRepos: [{ url: 'https://example.com/repo.git', localPath: 'remote' }],
    });

    await manager.ensureAllCloned();

    expect(cp.execFileSync).toHaveBeenCalledWith('git', ['fetch', '--depth', '1', 'origin'], expect.anything());
    expect(cp.execFileSync).toHaveBeenCalledWith('git', ['reset', '--hard', 'FETCH_HEAD'], expect.anything());
  });

  it('clone includes --branch when branch is configured', async () => {
    const cp = vi.mocked(await import('node:child_process'));
    const fs = vi.mocked(await import('node:fs'));
    fs.existsSync.mockReturnValue(false);

    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: [],
      remoteRepos: [{ url: 'https://example.com/repo.git', localPath: 'remote', branch: 'develop' }],
    });

    await manager.ensureAllCloned();

    expect(cp.execFileSync).toHaveBeenCalledWith(
      'git',
      [
        'clone',
        '--depth',
        '1',
        '--branch',
        'develop',
        'https://example.com/repo.git',
        expect.stringContaining('remote'),
      ],
      expect.anything(),
    );
  });

  it('fetch uses refs/heads/ prefix with -- separator when branch is configured', async () => {
    const cp = vi.mocked(await import('node:child_process'));
    const fs = vi.mocked(await import('node:fs'));
    fs.existsSync.mockReturnValue(true); // .git dir exists

    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: [],
      remoteRepos: [{ url: 'https://example.com/repo.git', localPath: 'remote', branch: 'feature/skills' }],
    });

    await manager.ensureAllCloned();

    expect(cp.execFileSync).toHaveBeenCalledWith(
      'git',
      ['fetch', '--depth', '1', 'origin', '--', 'refs/heads/feature/skills'],
      expect.anything(),
    );
  });

  it('clone omits --branch when branch is not configured', async () => {
    const cp = vi.mocked(await import('node:child_process'));
    const fs = vi.mocked(await import('node:fs'));
    fs.existsSync.mockReturnValue(false);

    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: [],
      remoteRepos: [{ url: 'https://example.com/repo.git', localPath: 'remote' }],
    });

    await manager.ensureAllCloned();

    expect(cp.execFileSync).toHaveBeenCalledWith(
      'git',
      ['clone', '--depth', '1', 'https://example.com/repo.git', expect.stringContaining('remote')],
      expect.anything(),
    );
  });

  it('strips refs/heads/ prefix from branch to avoid double-prefixing', async () => {
    const cp = vi.mocked(await import('node:child_process'));
    const fs = vi.mocked(await import('node:fs'));
    fs.existsSync.mockReturnValue(true);

    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: [],
      remoteRepos: [{ url: 'https://example.com/repo.git', localPath: 'remote', branch: 'refs/heads/main' }],
    });

    await manager.ensureAllCloned();

    expect(cp.execFileSync).toHaveBeenCalledWith(
      'git',
      ['fetch', '--depth', '1', 'origin', '--', 'refs/heads/main'],
      expect.anything(),
    );
  });

  it('rejects branch names starting with -', async () => {
    const cp = vi.mocked(await import('node:child_process'));
    const fs = vi.mocked(await import('node:fs'));
    fs.existsSync.mockReturnValue(false);

    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: [],
      remoteRepos: [{ url: 'https://example.com/repo.git', localPath: 'remote', branch: '--upload-pack=evil' }],
    });

    const result = await manager.ensureAllCloned();

    expect(result).toBe(false);
    expect(cp.execFileSync).not.toHaveBeenCalled();
  });

  it('rejects branch names containing whitespace', async () => {
    const cp = vi.mocked(await import('node:child_process'));
    const fs = vi.mocked(await import('node:fs'));
    fs.existsSync.mockReturnValue(false);

    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: [],
      remoteRepos: [{ url: 'https://example.com/repo.git', localPath: 'remote', branch: 'main --upload-pack=evil' }],
    });

    const result = await manager.ensureAllCloned();

    expect(result).toBe(false);
    expect(cp.execFileSync).not.toHaveBeenCalled();
  });

  it('rejects branch names containing colon (refspec mapping)', async () => {
    const cp = vi.mocked(await import('node:child_process'));
    const fs = vi.mocked(await import('node:fs'));
    fs.existsSync.mockReturnValue(false);

    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: [],
      remoteRepos: [{ url: 'https://example.com/repo.git', localPath: 'remote', branch: 'main:refs/heads/evil' }],
    });

    const result = await manager.ensureAllCloned();

    expect(result).toBe(false);
    expect(cp.execFileSync).not.toHaveBeenCalled();
  });

  it('rejects branch names with non-heads refs/ prefix (e.g. refs/tags/)', async () => {
    const cp = vi.mocked(await import('node:child_process'));
    const fs = vi.mocked(await import('node:fs'));
    fs.existsSync.mockReturnValue(false);

    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: [],
      remoteRepos: [{ url: 'https://example.com/repo.git', localPath: 'remote', branch: 'refs/tags/v1.0' }],
    });

    const result = await manager.ensureAllCloned();

    expect(result).toBe(false);
    expect(cp.execFileSync).not.toHaveBeenCalled();
  });

  it('gracefully handles zero remote repos', async () => {
    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: ['skills'],
      remoteRepos: [],
    });

    // Should not throw
    await manager.ensureAllCloned();
  });

  it('retries clone on failure', async () => {
    const cp = vi.mocked(await import('node:child_process'));
    const fs = vi.mocked(await import('node:fs'));
    fs.existsSync.mockReturnValue(false);
    const execMock = vi.mocked(cp.execFileSync as (...args: unknown[]) => unknown);
    execMock.mockImplementationOnce(() => {
      throw new Error('network error');
    });

    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: [],
      remoteRepos: [{ url: 'https://example.com/repo.git', localPath: 'remote' }],
    });

    await manager.ensureAllCloned(); // fails
    execMock.mockImplementation(() => {}); // succeeds on retry
    await manager.ensureAllCloned(); // retries

    expect(execMock).toHaveBeenCalledTimes(2);
  });

  it('ensureAllCloned returns true when no remote repos configured', async () => {
    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({ localDirs: ['skills'], remoteRepos: [] });

    const result = await manager.ensureAllCloned();

    expect(result).toBe(true);
  });

  it('rejects URLs with disallowed schemes', async () => {
    const cp = vi.mocked(await import('node:child_process'));
    const fs = vi.mocked(await import('node:fs'));
    fs.existsSync.mockReturnValue(false);

    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: [],
      remoteRepos: [{ url: 'git://example.com/repo.git', localPath: 'remote-git' }],
    });

    const result = await manager.ensureAllCloned();

    expect(result).toBe(false);
    expect(cp.execFileSync).not.toHaveBeenCalled();
  });

  it('accepts https://, ssh://, and git@ URL schemes', async () => {
    const cp = vi.mocked(await import('node:child_process'));
    const fs = vi.mocked(await import('node:fs'));
    fs.existsSync.mockReturnValue(false);

    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: [],
      remoteRepos: [
        { url: 'https://github.com/org/repo.git', localPath: 'remote-https' },
        { url: 'ssh://git@github.com/org/repo2.git', localPath: 'remote-ssh' },
        { url: 'git@github.com:org/repo3.git', localPath: 'remote-scp' },
      ],
    });

    await manager.ensureAllCloned();

    // All three should attempt a clone
    expect(cp.execFileSync).toHaveBeenCalledTimes(3);
  });

  it('returns available=true with stale clone when fetch fails on existing checkout', async () => {
    const cp = vi.mocked(await import('node:child_process'));
    const fs = vi.mocked(await import('node:fs'));
    // .git exists (existing clone)
    fs.existsSync.mockReturnValue(true);
    // fetch fails
    vi.mocked(cp.execFileSync as (...args: unknown[]) => unknown).mockImplementation(() => {
      throw new Error('network timeout');
    });

    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: [],
      remoteRepos: [{ url: 'https://example.com/repo.git', localPath: 'remote' }],
    });

    const result = await manager.ensureAllCloned();

    // Stale clone is still usable
    expect(result).toBe(true);
  });

  it('allows retry after stale fallback (promise not cached)', async () => {
    const cp = vi.mocked(await import('node:child_process'));
    const fs = vi.mocked(await import('node:fs'));
    fs.existsSync.mockReturnValue(true); // .git exists
    const execMock = vi.mocked(cp.execFileSync as (...args: unknown[]) => unknown);
    // First call: fetch fails (stale fallback)
    execMock.mockImplementationOnce(() => {
      throw new Error('network timeout');
    });

    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({
      localDirs: [],
      remoteRepos: [{ url: 'https://example.com/repo.git', localPath: 'remote' }],
    });

    await manager.ensureAllCloned(); // stale fallback (fetch throws, 1 call)
    // Second call should retry (promise was cleared)
    execMock.mockImplementation(() => {});
    await manager.ensureAllCloned(); // fetch + reset succeed (2 calls)

    // Total: 1 (failed fetch) + 2 (successful fetch + reset) = 3
    expect(execMock).toHaveBeenCalledTimes(3);
  });

  it('getRepoCloneDir derives unique slug from HTTPS URL', async () => {
    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({ localDirs: [], remoteRepos: [] });

    const dir = manager.getRepoCloneDir({ url: 'https://github.com/auth0/agent-skills.git' });

    expect(dir).toContain('skills-remote/auth0-agent-skills');
  });

  it('getRepoCloneDir derives unique slug from SSH scp-style URL', async () => {
    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({ localDirs: [], remoteRepos: [] });

    const dir = manager.getRepoCloneDir({ url: 'git@github.com:org/my-repo.git' });

    expect(dir).toContain('skills-remote/org-my-repo');
  });

  it('getRepoCloneDir derives unique slug from ssh:// URL', async () => {
    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({ localDirs: [], remoteRepos: [] });

    const dir = manager.getRepoCloneDir({ url: 'ssh://git@github.com/org/my-repo.git' });

    expect(dir).toContain('skills-remote/org-my-repo');
  });

  it('getRepoCloneDir uses explicit localPath when provided', async () => {
    const { SkillsManager } = await importConfig();
    const manager = new SkillsManager({ localDirs: [], remoteRepos: [] });

    const dir = manager.getRepoCloneDir({
      url: 'https://github.com/org/repo.git',
      localPath: 'my-custom-path/repo',
    });

    expect(dir).toContain('my-custom-path/repo');
    expect(dir).not.toContain('skills-remote');
  });

  it('rejects clone dir with fewer than 3 path segments', async () => {
    const cp = vi.mocked(await import('node:child_process'));
    const fs = vi.mocked(await import('node:fs'));
    fs.existsSync.mockReturnValue(false);

    const { SkillsManager } = await importConfig();
    // localPath resolves to something short like /tmp (< 3 segments)
    const manager = new SkillsManager({
      localDirs: [],
      remoteRepos: [{ url: 'https://example.com/repo.git', localPath: '/ab' }],
    });

    const result = await manager.ensureAllCloned();

    expect(result).toBe(false);
    expect(cp.execFileSync).not.toHaveBeenCalled();
  });
});

// ── copySkillsToWorkspace ─────────────────────────────────────────────────────

describe('copySkillsToWorkspace - no skills', () => {
  it('returns original evalDef unchanged when skills list is empty', async () => {
    const { copySkillsToWorkspace } = await importSkills();
    const evalDef = makeEvalDef({ skills: [] });

    const result = await copySkillsToWorkspace(evalDef, '/tmp/workspace');

    expect(result).toBe(evalDef);
  });
});

describe('copySkillsToWorkspace - file copying', () => {
  it('calls copyFileSync for each file returned by collectFiles', async () => {
    const { copySkillsToWorkspace } = await importSkills();
    const fs = vi.mocked(await import('node:fs'));
    const evalDef = makeEvalDef({ skills: ['auth0-react'] });

    await copySkillsToWorkspace(evalDef, '/tmp/workspace');

    expect(fs.copyFileSync).toHaveBeenCalledTimes(2); // README.md and SKILL.md
    expect(fs.copyFileSync).toHaveBeenCalledWith(
      expect.stringContaining('README.md'),
      expect.stringContaining('.claude/skills/auth0-react/README.md'),
    );
    expect(fs.copyFileSync).toHaveBeenCalledWith(
      expect.stringContaining('SKILL.md'),
      expect.stringContaining('.claude/skills/auth0-react/SKILL.md'),
    );
  });

  it('creates destination directories for each file', async () => {
    const { copySkillsToWorkspace } = await importSkills();
    const fs = vi.mocked(await import('node:fs'));
    const evalDef = makeEvalDef({ skills: ['auth0-react'] });

    await copySkillsToWorkspace(evalDef, '/tmp/workspace');

    expect(fs.mkdirSync).toHaveBeenCalledWith(
      expect.stringContaining('.claude/skills'),
      expect.objectContaining({ recursive: true }),
    );
  });

  it('copies files from multiple skills', async () => {
    const { copySkillsToWorkspace } = await importSkills();
    const fs = vi.mocked(await import('node:fs'));
    const evalDef = makeEvalDef({ skills: ['auth0-react', 'auth0-nextjs'] });

    await copySkillsToWorkspace(evalDef, '/tmp/workspace');

    // 2 files per skill × 2 skills = 4 copyFileSync calls
    expect(fs.copyFileSync).toHaveBeenCalledTimes(4);
  });
});

describe('copySkillsToWorkspace - no prompt augmentation', () => {
  it('returns the same evalDef object (no prompt changes needed)', async () => {
    const { copySkillsToWorkspace } = await importSkills();
    const evalDef = makeEvalDef({ skills: ['auth0-react'] });

    const result = await copySkillsToWorkspace(evalDef, '/tmp/workspace');

    expect(result).toBe(evalDef);
  });
});

describe('copySkillsToWorkspace - skill not found', () => {
  it('throws when skill is not found in any configured directory', async () => {
    const fs = vi.mocked(await import('node:fs'));
    // resolveSkillDir will check all paths — none exist
    fs.existsSync.mockReturnValue(false);
    const { copySkillsToWorkspace } = await importSkills();
    const evalDef = makeEvalDef({ skills: ['unknown-skill'] });

    await expect(copySkillsToWorkspace(evalDef, '/tmp/workspace')).rejects.toThrow("Skill 'unknown-skill' not found");
  });
});

// ── Strategy classes ──────────────────────────────────────────────────────────

describe('CopySkillsStrategy', () => {
  it('copies skill files to the configured directory in the workspace', async () => {
    const { CopySkillsStrategy } = await importSkills();
    const fs = vi.mocked(await import('node:fs'));
    const strategy = new CopySkillsStrategy('.claude/skills');
    await strategy.apply(makeEvalDef({ skills: ['auth0-react'] }), '/tmp/workspace');
    expect(fs.copyFileSync).toHaveBeenCalledWith(
      expect.stringContaining('SKILL.md'),
      expect.stringContaining('.claude/skills/auth0-react/SKILL.md'),
    );
  });

  it('respects a custom skills directory', async () => {
    const { CopySkillsStrategy } = await importSkills();
    const fs = vi.mocked(await import('node:fs'));
    const strategy = new CopySkillsStrategy('.gemini/skills');
    await strategy.apply(makeEvalDef({ skills: ['auth0-react'] }), '/tmp/workspace');
    expect(fs.copyFileSync).toHaveBeenCalledWith(
      expect.stringContaining('SKILL.md'),
      expect.stringContaining('.gemini/skills/auth0-react/SKILL.md'),
    );
  });
});

// ── UNIT-59: skill SHA pin ────────────────────────────────────────────────────

describe('UNIT-59 skill pin', () => {
  const SHA = 'c338c2a7c814f4cb500431ff2516179f7e00359f';
  const URL = 'https://example.com/repo.git';

  async function gitCalls() {
    const cp = vi.mocked(await import('node:child_process'));
    return vi.mocked(cp.execFileSync as (...args: unknown[]) => unknown).mock.calls.map((c) => c[1] as string[]);
  }

  async function makeManager(branch: string) {
    const { SkillsManager } = await importConfig();
    return new SkillsManager({ localDirs: [], remoteRepos: [{ url: URL, localPath: 'remote', branch }] });
  }

  it('40-hex branch on a fresh dir uses init/fetch/checkout, not clone --branch', async () => {
    const fs = vi.mocked(await import('node:fs'));
    fs.existsSync.mockReturnValue(false);
    const manager = await makeManager(SHA);

    expect(await manager.ensureAllCloned()).toBe(true);

    expect(await gitCalls()).toEqual([
      ['init'],
      ['remote', 'add', 'origin', URL],
      ['fetch', '--depth', '1', 'origin', SHA],
      ['checkout', '--force', 'FETCH_HEAD'],
    ]);
  });

  it('40-hex branch on an existing clone refreshes with fetch/checkout', async () => {
    const fs = vi.mocked(await import('node:fs'));
    fs.existsSync.mockReturnValue(true);
    const manager = await makeManager(SHA);

    await manager.ensureAllCloned();

    expect(await gitCalls()).toEqual([
      ['fetch', '--depth', '1', 'origin', SHA],
      ['checkout', '--force', 'FETCH_HEAD'],
    ]);
  });

  it('a named branch or a short/uppercase hex still uses clone --branch', async () => {
    const fs = vi.mocked(await import('node:fs'));
    fs.existsSync.mockReturnValue(false);
    for (const branch of ['main', 'c338c2a', SHA.toUpperCase()]) {
      const cp = vi.mocked(await import('node:child_process'));
      vi.mocked(cp.execFileSync as (...args: unknown[]) => unknown).mockClear();
      const manager = await makeManager(branch);
      await manager.ensureAllCloned();
      expect((await gitCalls())[0]).toEqual(['clone', '--depth', '1', '--branch', branch, URL, expect.any(String)]);
    }
  });

  it('a failed pinned clone removes the half-initialised dir and reports unavailable', async () => {
    const cp = vi.mocked(await import('node:child_process'));
    const fs = vi.mocked(await import('node:fs'));
    fs.existsSync.mockReturnValue(false);
    fs.rmSync.mockClear();
    vi.mocked(cp.execFileSync as (...args: unknown[]) => unknown).mockImplementation((_c, args) => {
      if ((args as string[])[0] === 'fetch') throw new Error('not our ref');
      return '';
    });
    const manager = await makeManager(SHA);

    expect(await manager.ensureAllCloned()).toBe(false);
    expect(manager.hasCloneFailure()).toBe(true);
    expect(fs.rmSync).toHaveBeenCalled();
  });

  it('getSkillsCommit returns the rev-parse HEAD of the clone dir', async () => {
    const cp = vi.mocked(await import('node:child_process'));
    vi.mocked(cp.execFileSync as (...args: unknown[]) => unknown).mockReturnValue(Buffer.from(`${SHA}\n`));
    const manager = await makeManager(SHA);

    expect(manager.getSkillsCommit()).toBe(SHA);
    expect(await gitCalls()).toEqual([['rev-parse', 'HEAD']]);
  });

  it('getSkillsCommit is undefined when git fails, prints junk, or no remote is configured', async () => {
    const cp = vi.mocked(await import('node:child_process'));
    const exec = vi.mocked(cp.execFileSync as (...args: unknown[]) => unknown);
    const manager = await makeManager(SHA);
    exec.mockImplementation(() => {
      throw new Error('not a repo');
    });
    expect(manager.getSkillsCommit()).toBeUndefined();
    exec.mockReturnValue('garbage');
    expect(manager.getSkillsCommit()).toBeUndefined();
    const { SkillsManager } = await importConfig();
    expect(new SkillsManager({ localDirs: ['skills'] }).getSkillsCommit()).toBeUndefined();
  });

  describe('clone failure handling', () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    async function failClone() {
      const cp = vi.mocked(await import('node:child_process'));
      const fs = vi.mocked(await import('node:fs'));
      // No .git (so a fresh clone is attempted), but the skill dir resolves.
      fs.existsSync.mockImplementation((p: unknown) => typeof p === 'string' && !p.endsWith('.git'));
      vi.mocked(cp.execFileSync as (...args: unknown[]) => unknown).mockImplementation(() => {
        throw new Error('network down');
      });
    }

    it('throws when CI=true and the remote clone failed', async () => {
      vi.stubEnv('CI', 'true');
      await failClone();
      const { copySkillsToWorkspace } = await importSkills();
      await expect(copySkillsToWorkspace(makeEvalDef({ skills: ['auth0-react'] }), '/tmp/ws')).rejects.toThrow(
        /clone\/pull failed/,
      );
    });

    it('warns and continues locally when CI is not true', async () => {
      vi.stubEnv('CI', '');
      await failClone();
      const { copySkillsToWorkspace } = await importSkills();
      await expect(copySkillsToWorkspace(makeEvalDef({ skills: ['auth0-react'] }), '/tmp/ws')).resolves.toBeDefined();
    });

    it('throws in CI when a pull fails and only a stale checkout remains', async () => {
      vi.stubEnv('CI', 'true');
      const cp = vi.mocked(await import('node:child_process'));
      vi.mocked(cp.execFileSync as (...args: unknown[]) => unknown).mockImplementation(() => {
        throw new Error('fetch failed');
      });
      const { copySkillsToWorkspace } = await importSkills();
      await expect(copySkillsToWorkspace(makeEvalDef({ skills: ['auth0-react'] }), '/tmp/ws')).rejects.toThrow(
        /clone\/pull failed/,
      );
    });
  });
});
