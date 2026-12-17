const express = require('express');
const jwt = require('jsonwebtoken');

const app = express();
app.use(express.json());

function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'missing token' });
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    next();
  } catch (err) {
    res.status(401).json({ error: 'invalid token' });
  }
}

function requireScope(scope) {
  return (req, res, next) => {
    const scopes = (req.user.scope || '').split(' ');
    if (!scopes.includes(scope)) return res.status(403).json({ error: 'insufficient scope' });
    next();
  };
}

app.get('/api/messages', authenticate, requireScope('read:messages'), (req, res) => {
  res.json({ messages: ['hello'] });
});

app.post('/api/messages', authenticate, requireScope('write:messages'), (req, res) => {
  res.status(201).json({ message: req.body.message });
});

app.get('/api/profile', authenticate, (req, res) => {
  res.json({ sub: req.user.sub, scope: req.user.scope });
});

const port = process.env.PORT || 3001;
app.listen(port, () => console.log(`Listening on http://localhost:${port}`));
