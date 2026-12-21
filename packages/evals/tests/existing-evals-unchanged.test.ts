/**
 * Existing evals must not move when `configs` gating is added. Snapshot of (id, category, grader names)
 * for every eval under apps/auth0-evals, plus a check that none sets `configs` or carries a skill grader.
 */
import './setup-config.js';
import { describe, it, expect } from 'vitest';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverEvals, loadEval } from '@a0/evals-core';
import { isSkillGrader } from '@a0/evals-graders';

const FRAMEWORK_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../apps/auth0-evals');

describe('existing evals (UNIT-64)', () => {
  it('keeps every eval id, category and grader list, and none is gated', async () => {
    const configs = discoverEvals('src/evals', FRAMEWORK_ROOT).sort((a, b) => a.id.localeCompare(b.id));
    expect(configs.length).toBeGreaterThan(0);
    const rows = [];
    for (const cfg of configs) {
      const def = await loadEval(cfg, FRAMEWORK_ROOT);
      expect(def.configs, def.id).toBeUndefined();
      expect(def.graders.filter(isSkillGrader).map((g) => g.name)).toEqual([]);
      rows.push({
        id: def.id,
        category: def.category,
        graders: def.graders.map((g) => `${g.kind}:${g.level ?? '-'}:${g.name}`),
      });
    }
    expect(rows).toMatchSnapshot();
  });
});
