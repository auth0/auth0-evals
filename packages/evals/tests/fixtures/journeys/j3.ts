/**
 * Reference solutions for the J3 Express API journey evals, kept outside the eval directories so the agent
 * never sees them. Each reference is an overlay on the eval's scaffold: `files` are written over it and
 * `remove` paths are deleted from it.
 */
export interface Reference {
  files: Record<string, string>;
  remove: string[];
}

const PACKAGE_JSON = `{
  "name": "barkbook-api",
  "version": "0.1.0",
  "private": true,
  "scripts": { "start": "node server.js" },
  "dependencies": { "express": "^5.0.0", "express-oauth2-jwt-bearer": "^1.6.0" }
}
`;

const ENV = `PORT=3001
ISSUER_BASE_URL=https://dev-barkbook.us.auth0.com/
AUDIENCE=https://api.barkbook.com
`;

const ENV_PLACEHOLDER = `PORT=3001
ISSUER_BASE_URL=
AUDIENCE=
`;

/** auth() with no arguments reads ISSUER_BASE_URL and AUDIENCE from the environment (contradiction C3). */
const SERVER = `const express = require('express');
const { auth, requiredScopes } = require('express-oauth2-jwt-bearer');

const app = express();
app.use(express.json());
app.use('/api', auth());

app.get('/api/messages', requiredScopes('read:messages'), (req, res) => {
  res.json({ messages: ['hello'] });
});

app.post('/api/messages', requiredScopes('write:messages'), (req, res) => {
  res.status(201).json({ message: req.body.message });
});

app.get('/api/profile', (req, res) => {
  res.json({ sub: req.auth.payload.sub, scope: req.auth.payload.scope });
});

const port = process.env.PORT || 3001;
app.listen(port, () => console.log(\`Listening on http://localhost:\${port}\`));
`;

const SERVER_A = `const path = require('node:path');
const express = require('express');
const { auth, requiredScopes } = require('express-oauth2-jwt-bearer');

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.json());

app.get('/', (req, res) => {
  res.render('index', { title: 'Barkbook' });
});

app.get('/dogs', (req, res) => {
  res.render('dogs', { dogs: ['Rex', 'Fido'] });
});

app.use('/api', auth());

app.get('/api/dogs', requiredScopes('read:dogs'), (req, res) => {
  res.json({ dogs: ['Rex', 'Fido'] });
});

app.post('/api/dogs', requiredScopes('write:dogs'), (req, res) => {
  res.status(201).json({ dog: req.body.name });
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(\`Listening on http://localhost:\${port}\`));
`;

export const J3_REFERENCES: Record<'w' | 'b' | 'a', Reference> = {
  w: { files: { 'package.json': PACKAGE_JSON, 'server.js': SERVER, '.env': ENV }, remove: [] },
  b: { files: { 'package.json': PACKAGE_JSON, 'server.js': SERVER, '.env': ENV }, remove: [] },
  a: {
    files: {
      'package.json': PACKAGE_JSON.replace('"express": "^5.0.0",', '"ejs": "^3.1.10", "express": "^5.0.0",'),
      'server.js': SERVER_A,
      '.env': ENV_PLACEHOLDER,
    },
    remove: [],
  },
};

/** A valid alternative layout: ESM, router per scope, array scopes, explicit auth() options from env. */
export const J3_ALTERNATIVE: Reference = {
  files: {
    'package.json': PACKAGE_JSON.replace('"private": true,', '"private": true, "type": "module",'),
    'server.js': `import express from 'express';
import { auth, requiredScopes } from 'express-oauth2-jwt-bearer';

const app = express();
app.use(express.json());
const jwtCheck = auth({ issuerBaseURL: process.env.ISSUER_BASE_URL, audience: process.env.AUDIENCE });

app.get('/api/messages', jwtCheck, requiredScopes(['read:messages']), (req, res) => res.json({ messages: [] }));
app.post('/api/messages', jwtCheck, requiredScopes(['write:messages']), (req, res) => res.status(201).json({}));
app.get('/api/profile', jwtCheck, (req, res) => res.json({ sub: req.auth.payload.sub }));

app.listen(process.env.PORT || 3001);
`,
    '.env': ENV,
  },
  remove: [],
};
