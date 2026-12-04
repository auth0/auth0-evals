import { describe, it, expect } from 'vitest';
import type { EvalConfig, SplitFile } from '@a0/evals-core';
import { heldoutWarnings } from '../../../scripts/check-heldout-changes.mjs';

const splitFile: SplitFile = {
  families: { mfa: 'tuning', passkeys: 'heldout' },
  pairs: [['mfa', 'passkeys']],
  history: [{ date: '2026-11-26', heldout: ['passkeys'] }],
};

const evals: EvalConfig[] = [
  { id: 'react_mfa', name: 'React MFA', category: 'mfa', path: 'src/evals/mfa/react' },
  { id: 'react_passkeys', name: 'React Passkeys', category: 'passkeys', path: 'src/evals/passkeys/react' },
  { id: 'react_passkeys_extra', name: 'Extra', category: 'passkeys', path: 'src/evals/passkeys/react-extra' },
] as EvalConfig[];

const ROOT = 'apps/auth0-evals';

describe('heldoutWarnings', () => {
  it('warns once for a changed file in a held-out eval and not for a tuning eval', () => {
    const warnings = heldoutWarnings(
      ['apps/auth0-evals/src/evals/passkeys/react/graders.ts', 'apps/auth0-evals/src/evals/mfa/react/PROMPT.md'],
      splitFile,
      evals,
      ROOT,
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('passkeys');
    expect(warnings[0]).toContain('apps/auth0-evals/src/evals/passkeys/react/graders.ts');
  });

  it('returns no warnings when nothing changed', () => {
    expect(heldoutWarnings([], splitFile, evals, ROOT)).toEqual([]);
  });

  it('does not treat an eval directory as a prefix of a sibling with a longer name', () => {
    const warnings = heldoutWarnings(
      ['apps/auth0-evals/src/evals/passkeys/react-extra/PROMPT.md'],
      splitFile,
      evals,
      ROOT,
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('react_passkeys_extra');
  });

  it('ignores files outside any eval directory', () => {
    expect(heldoutWarnings(['packages/evals/src/cli/run.ts', 'README.md'], splitFile, evals, ROOT)).toEqual([]);
  });

  it('warns when the split file itself changes, since that relabels which evals are held out', () => {
    const warnings = heldoutWarnings(['apps/auth0-evals/eval-splits.json'], splitFile, evals, ROOT);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('eval-splits.json');
  });
});
