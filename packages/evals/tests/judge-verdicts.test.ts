/**
 * Tests for src/persistence/judge-verdicts.ts
 */

import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { loadJudgeVerdicts } from '../src/persistence/index.js';
import { makeTmpDir } from './tmp.js';

const tmpDir = makeTmpDir('judge_verdicts_');

const H1 = 'a'.repeat(64);
const H2 = 'b'.repeat(64);
const H3 = 'c'.repeat(64);

function judge(hash: string | undefined, passed: boolean, detail = 'because'): Record<string, unknown> {
  return { kind: 'judge', name: 'q', passed, detail, ...(hash !== undefined ? { judge_input_hash: hash } : {}) };
}

function write(dir: string, name: string, content: unknown): string {
  const path = join(dir, name);
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
  return path;
}

describe('loadJudgeVerdicts', () => {
  it('merges verdicts from several files, keeping failed verdicts', () => {
    const dir = tmpDir();
    const a = write(dir, 'a.json', [
      { status: 'success', graders: [judge(H1, true, 'good'), judge(H2, false, 'bad')] },
    ]);
    const b = write(dir, 'b.json', [{ status: 'failure', graders: [judge(H3, true)] }]);
    const out = loadJudgeVerdicts([a, b]);
    expect(out.hashed).toBe(3);
    expect(out.conflicts).toBe(0);
    expect(out.verdicts.get(H1)).toEqual({ passed: true, detail: 'good' });
    expect(out.verdicts.get(H2)).toEqual({ passed: false, detail: 'bad' });
    expect(out.verdicts.get(H3)).toEqual({ passed: true, detail: 'because' });
  });

  it('skips error results, non-judge graders, hashless and malformed entries', () => {
    const dir = tmpDir();
    const file = write(dir, 'r.json', [
      null,
      'text',
      42,
      [],
      { status: 'error', graders: [judge(H1, true)] },
      { status: 'success' },
      { status: 'success', graders: 'nope' },
      {
        status: 'success',
        graders: [
          { kind: 'contains', passed: true, detail: 'x', judge_input_hash: H1 },
          judge(undefined, true),
          judge('', true),
          { kind: 'judge', passed: true, detail: 'x', judge_input_hash: 7 },
          { kind: 'judge', passed: 'yes', detail: 'x', judge_input_hash: H1 },
          { kind: 'judge', passed: true, detail: 5, judge_input_hash: H1 },
          null,
          judge(H2, true, 'kept'),
        ],
      },
    ]);
    const out = loadJudgeVerdicts([file]);
    expect([...out.verdicts.keys()]).toEqual([H2]);
    expect(out.hashed).toBe(1);
  });

  it('reports zero hashed for entries without hashes', () => {
    const file = write(tmpDir(), 'old.json', [{ status: 'success', graders: [judge(undefined, true)] }]);
    expect(loadJudgeVerdicts([file])).toEqual({ verdicts: new Map(), hashed: 0, conflicts: 0 });
  });

  it('keeps the first verdict and counts a conflict when the same hash disagrees', () => {
    const dir = tmpDir();
    const a = write(dir, 'a.json', [{ graders: [judge(H1, true, 'first')] }]);
    const b = write(dir, 'b.json', [{ graders: [judge(H1, false, 'second')] }]);
    const out = loadJudgeVerdicts([a, b]);
    expect(out.verdicts.get(H1)).toEqual({ passed: true, detail: 'first' });
    expect(out.hashed).toBe(1);
    expect(out.conflicts).toBe(1);
  });

  it('does not count a duplicate with the same verdict as a conflict', () => {
    const dir = tmpDir();
    const a = write(dir, 'a.json', [{ graders: [judge(H1, false, 'first')] }]);
    const b = write(dir, 'b.json', [{ graders: [judge(H1, false, 'different wording')] }]);
    const out = loadJudgeVerdicts([a, b]);
    expect(out.verdicts.get(H1)).toEqual({ passed: false, detail: 'first' });
    expect(out.conflicts).toBe(0);
  });

  it('throws for a missing file', () => {
    expect(() => loadJudgeVerdicts([join(tmpDir(), 'missing.json')])).toThrow(/not found/);
  });

  it('throws for invalid JSON', () => {
    expect(() => loadJudgeVerdicts([write(tmpDir(), 'bad.json', '{not json')])).toThrow(/Cannot read previous results/);
  });

  it('throws when the top-level value is not an array', () => {
    expect(() => loadJudgeVerdicts([write(tmpDir(), 'obj.json', { graders: [] })])).toThrow(/JSON array/);
  });
});
