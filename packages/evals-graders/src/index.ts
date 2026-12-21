/** @a0/evals-graders — Grader primitives and type definitions for eval frameworks. */

// Types
export { GraderLevel, isSkillGrader } from './types.js';
export type {
  GraderResult,
  GraderDef,
  GraderOptions,
  GraderSource,
  JudgeInput,
  TraceCommands,
  TraceTools,
  EventToolCall,
  EventGraderLevel,
  NotRanCommandLevel,
  CompileResult,
  FixtureState,
  TenantStateLevel,
} from './types.js';

// Tenant fixtures
export { defineFixture, MIN_SECRET_LENGTH } from './fixture.js';
export type { FixtureDef, FixtureContext, ManagementApi } from './fixture.js';

// Before/after comparison helpers for tenant-state graders and fixtures
export { canonical, sameValue, changedKeys, addedPaths, changedPaths, restorePatch, unchanged } from './compare.js';

// Grader factory functions
export {
  contains,
  notContains,
  notContainsInSource,
  matches,
  notMatches,
  judge,
  ranCommand,
  ranCommandWithFlags,
  notRanCommand,
  ranCommandOneOf,
  ranCommandsInOrder,
  wroteFile,
  compiles,
  calledTool,
  calledToolOneOf,
  tenantState,
  secretNotExposed,
} from './primitives.js';

// Graders that read shell calls as parsed commands
export { ranCliCommand, notRanCliCommand, noInventedCliInput, flagArg, positionalArg } from './cli-graders.js';
export type { CliBinding } from './cli-graders.js';

// Skill grader primitives
export { skillActivated, skillNotActivated, readSkillReference, notReadSkillReference } from './skill-primitives.js';
export type { SkillReferenceOptions } from './skill-primitives.js';
