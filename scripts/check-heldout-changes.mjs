#!/usr/bin/env node
/**
 * Warns on a pull request that changes a held-out eval.
 *
 * Held-out evals only stay a fair test while nobody tunes against them, so a PR
 * that edits one should get a second look from its reviewer. Reads changed file
 * paths (repo-relative, one per line) on stdin and prints a GitHub `::warning::`
 * line for each file inside a held-out eval's directory. Always exits 0: this
 * flags the change for the reviewer, it does not block it.
 *
 * Usage: git diff --name-only origin/main...HEAD | node scripts/check-heldout-changes.mjs
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const FRAMEWORK_ROOT = 'apps/auth0-evals';
const SPLITS_FILE = 'eval-splits.json';
const EVALS_DIR = 'src/evals';

/**
 * Returns one warning per changed path that sits inside a held-out eval's directory, and one when
 * the split file itself changes.
 *
 * @param {string[]} changedPaths - Repo-relative paths, e.g. `apps/auth0-evals/src/evals/passkeys/react/graders.ts`.
 * @param {import('@a0/evals-core').SplitFile} splitFile - The parsed split file.
 * @param {import('@a0/evals-core').EvalConfig[]} evals - Discovered evals; `path` is relative to `frameworkRoot`.
 * @param {string} frameworkRoot - Repo-relative app root, e.g. `apps/auth0-evals`.
 * @returns {string[]}
 */
export function heldoutWarnings(changedPaths, splitFile, evals, frameworkRoot) {
  const heldoutDirs = evals
    .filter((e) => splitFile.families[e.category] === 'heldout')
    .map((e) => ({ eval: e, dir: `${join(frameworkRoot, e.path)}/` }));

  const warnings = [];
  const splitFilePath = `${frameworkRoot}/${SPLITS_FILE}`;
  for (const path of changedPaths) {
    if (path === splitFilePath) {
      warnings.push(`${path} decides which evals are held out. Check that no family was relabelled to fit a result.`);
      continue;
    }
    const match = heldoutDirs.find(({ dir }) => path.startsWith(dir));
    if (match) {
      warnings.push(
        `${path} is in held-out eval ${match.eval.id} (family "${match.eval.category}"). ` +
          'Held-out evals must not be tuned against: check this change is not fitting a skill, prompt or grader to it.',
      );
    }
  }
  return warnings;
}

async function main() {
  const repoRoot = fileURLToPath(new URL('..', import.meta.url));
  const appRoot = join(repoRoot, FRAMEWORK_ROOT);
  const { discoverEvals, loadSplitFile } = await import('@a0/evals-core');

  const changedPaths = readFileSync(0, 'utf-8')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const splitFile = loadSplitFile(join(appRoot, SPLITS_FILE));
  const evals = discoverEvals(EVALS_DIR, appRoot);

  const warnings = heldoutWarnings(changedPaths, splitFile, evals, FRAMEWORK_ROOT);
  for (const warning of warnings) console.log(`::warning::${warning}`);
  console.log(`Held-out check: ${warnings.length} changed file(s) in held-out evals.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
