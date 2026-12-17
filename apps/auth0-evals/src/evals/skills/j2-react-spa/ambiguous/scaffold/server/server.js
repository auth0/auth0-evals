import express from 'express';

const app = express();
app.get('/dogs', (_req, res) => res.json([{ id: 1, name: 'Rex' }]));
app.listen(3001);
