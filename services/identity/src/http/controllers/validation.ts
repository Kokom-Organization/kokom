import { z } from 'zod';
import { AppError } from '../errors.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import type { AuthenticatedUser } from '../../types.ts';

export const uuidSchema = z.string().uuid();

export const pageQuerySchema = z.object({
  limit: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(100))
    .default('20'),
  cursor: z.string().uuid().optional(),
});

export function getRequestUser(request: unknown): AuthenticatedUser {
  const user = (request as AuthenticatedRequest).user;
  if (!user) throw new AppError('UNAUTHORIZED', 'Authentication required');
  return user;
}
