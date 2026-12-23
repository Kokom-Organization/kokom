import { Router } from 'express';

export function publicRoutes() {
  const router = Router();
  router.get('/health', (_request, response) => {
    response.json({ status: 'ok', service: 'location' });
  });
  return router;
}
