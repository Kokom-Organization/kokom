import express from 'express';
import { handleError, identifyRequest } from './http/errors.ts';
import { createExpenseRouter } from './http/create-expense-route.ts';
import type { ExpenseRouteDependencies } from './http/create-expense-route.ts';
import type { createOperations } from './operations.ts';
import type { Router } from 'express';

export function createApp(
  expenses?: ExpenseRouteDependencies,
  api?: Router,
  operations?: ReturnType<typeof createOperations>,
) {
  const app = express();
  app.disable('x-powered-by');
  app.use((_request, response, next) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'no-store');
    next();
  });
  if (operations) app.use(operations.observe);
  app.use(identifyRequest); // generated req id
  app.use(express.json({ limit: '64kb' }));
  app.get('/health', (_request, response) => {
    response.json({ status: 'ok', service: 'expense' });
  });
  app.get('/ready', async (_request, response) => {
    const ready = operations ? await operations.check() : false;
    response
      .status(ready ? 200 : 503)
      .json({ status: ready ? 'ready' : 'not_ready', service: 'expense' });
  });
  if (operations) app.get('/metrics', operations.metrics);
  app.use(api ?? createExpenseRouter(expenses));
  app.use((_request, response) => {
    response.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found',
        requestId: response.locals.requestId,
      },
    });
  });
  app.use(handleError);
  return app;
}
