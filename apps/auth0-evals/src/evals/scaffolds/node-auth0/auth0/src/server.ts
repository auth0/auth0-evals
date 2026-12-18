import express from 'express';
import type { Request, Response } from 'express';

const app = express();
app.use(express.json());

app.get('/health', (_request: Request, response: Response) => {
  response.json({ ok: true });
});

const port = process.env.PORT ?? 3002;
app.listen(port, () => console.log(`Barkbook admin listening on http://localhost:${port}`));
