require('dotenv').config();
const express = require('express');
const { auth, requiredScopes } = require('express-oauth2-jwt-bearer');

const app = express();
app.use(express.json());

const checkJwt = auth({
  issuer: process.env.ISSUER,
  jwksUri: process.env.JWKS_URI,
  audience: process.env.AUDIENCE,
});

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.get('/api/inventory', checkJwt, requiredScopes('read:inventory'), (req, res) => {
  res.json({ items: [] });
});

app.post('/api/inventory', checkJwt, requiredScopes('write:inventory'), (req, res) => {
  res.status(201).json({ item: req.body.item });
});

app.get('/api/profile', checkJwt, (req, res) => {
  res.json({ sub: req.auth.payload.sub });
});

const port = process.env.PORT || 3001;
app.listen(port, () => console.log(`Listening on http://localhost:${port}`));
