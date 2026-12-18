import 'dotenv/config';
import express from 'express';
import apiRouter from '../src/routes/api.ts';

const app = express();

app.set('trust proxy', 1);
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

app.use('/api', apiRouter);
app.use('/', apiRouter);

app.use(
  (
    err: Error,
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    if (err) {
      console.error('Vercel API middleware error:', err);
      res.status(400).json({ error: err.message || 'Requête invalide.' });
      return;
    }
    next();
  },
);

export default app;
