/**
 * UNIT-64: requiresTools gating must not change any existing eval. Snapshot of (id, category, grader names)
 * for every eval under apps/auth0-evals, plus a check that no existing eval carries a gated grader.
 */
import './setup-config.js';
import { describe, it, expect } from 'vitest';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverEvals, loadEval } from '@a0/evals-core';

const FRAMEWORK_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../apps/auth0-evals');

describe('existing evals (UNIT-64)', () => {
  it('keeps every eval id, category and grader list, and none is gated', async () => {
    const configs = discoverEvals('src/evals', FRAMEWORK_ROOT).sort((a, b) => a.id.localeCompare(b.id));
    // Journey evals (category `skills`) are new and carry gated skill graders by design; they are covered by skills-j*-graders tests.
    const existing = configs.filter((c) => c.category !== 'skills');
    expect(existing.length).toBeGreaterThan(0);
    const rows = [];
    for (const cfg of existing) {
      const def = await loadEval(cfg, FRAMEWORK_ROOT);
      expect(def.graders.filter((g) => g.requiresTools !== undefined).map((g) => g.name)).toEqual([]);
      rows.push({
        id: def.id,
        category: def.category,
        graders: def.graders.map((g) => `${g.kind}:${g.level ?? '-'}:${g.name}`),
      });
    }
    expect(rows).toMatchSnapshot();
  });
});
