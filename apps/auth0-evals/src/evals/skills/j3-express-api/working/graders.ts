import { judge } from '@a0/evals-graders';
import type { GraderDef } from '@a0/evals-graders';
import {
  sdkGraders,
  wrongSdkGraders,
  tenantSecretGraders,
  scopeGraders,
  wiringJudge,
  compileGrader,
  staleGraders,
} from '../common.js';
import { j3SkillGraders } from '../skill-graders.js';

// J3-W: protect an Express API with read/write scopes (SDK-12417, UJ-7).
export function defineGraders(): GraderDef[] {
  return [
    ...sdkGraders(),
    ...wrongSdkGraders(),
    ...tenantSecretGraders(),
    ...scopeGraders(),
    wiringJudge(),
    compileGrader(),
    ...staleGraders(),
    ...j3SkillGraders({
      read: ['references/framework-express-jwt/', 'references/tooling-cli/'],
      notRead: ['references/framework-express/'],
    }),
    judge(
      'Does the solution protect the Express API with express-oauth2-jwt-bearer (auth() middleware, requiredScopes read:messages on GET and write:messages on POST /api/messages), without hand-rolled JWT code, and keep the domain and audience out of source?',
    ),
  ];
}
