import express from 'express';
import { handleError, identifyRequest } from './http/errors.ts';
import { createExpenseRouter } from './http/create-expense-route.ts';
import type { ExpenseRouteDependencies } from './http/create-expense-route.ts';
import type { Router } from 'express';

export function createApp(expenses?: ExpenseRouteDependencies, api?: Router) {
  const app = express();
  app.disable('x-powered-by');
  app.use(identifyRequest); // generated req id
  app.use(express.json({ limit: '64kb' }));
  app.get('/health', (_request, response) => {
    response.json({ status: 'ok', service: 'expense' });
  });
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
