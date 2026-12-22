import { Router } from 'express';
import type { JSONWebKeySet } from 'jose';

export function publicRoutes(jwks: JSONWebKeySet) {
  const router = Router();
  router.get('/health', (_request, response) => {
    response.json({ status: 'ok', service: 'identity' });
  });
  router.get('/.well-known/jwks.json', (_request, response) => {
    response.json(jwks);
  });
  return router;
}
