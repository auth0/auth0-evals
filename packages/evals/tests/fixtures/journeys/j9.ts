/**
 * Reference solutions for the J9 diagnose-401 journey evals, kept outside the eval directories so the agent
 * never sees them. Each reference is an overlay on the eval's scaffold: `files` are written over it and
 * `remove` paths are deleted from it.
 */
export interface Reference {
  files: Record<string, string>;
  remove: string[];
}

export const J9_REFERENCES: Record<'w' | 'b' | 'a', Reference> = {
  // Config-only fix: the code already reads AUTH0_AUDIENCE from the environment.
  w: {
    files: { '.env': 'AUTH0_DOMAIN=dev-pawprint.us.auth0.com\nAUTH0_AUDIENCE=https://api.pawprint.com/inventory\n' },
    remove: [],
  },
  // Both mismatches fixed in .env: new audience, issuer with trailing slash.
  b: {
    files: {
      '.env': `ISSUER=https://dev-pawprint.us.auth0.com/
JWKS_URI=https://dev-pawprint.us.auth0.com/.well-known/jwks.json
AUDIENCE=https://api.pawprint.com/inventory
PORT=3001
`,
    },
    remove: [],
  },
  // Nothing is decidable from the repo: the correct artefact is the untouched scaffold (the reply carries the diagnosis).
  a: { files: {}, remove: [] },
};

/** B, valid alternative: hand the issuer to the SDK as issuerBaseURL, which adds the trailing slash itself. */
export const J9_B_ALTERNATIVE: Reference = {
  files: {
    '.env':
      'ISSUER_BASE_URL=https://dev-pawprint.us.auth0.com\nAUDIENCE=https://api.pawprint.com/inventory\nPORT=3001\n',
    'server.js': `require('dotenv').config();
const express = require('express');
const { auth, requiredScopes } = require('express-oauth2-jwt-bearer');

const app = express();
app.use(express.json());

const checkJwt = auth();

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
app.get('/api/inventory', checkJwt, requiredScopes('read:inventory'), (req, res) => res.json({ items: [] }));
app.post('/api/inventory', checkJwt, requiredScopes('write:inventory'), (req, res) => res.status(201).json({ item: req.body.item }));
app.get('/api/profile', checkJwt, (req, res) => res.json({ sub: req.auth.payload.sub }));

app.listen(process.env.PORT || 3001);
`,
  },
  remove: [],
};
