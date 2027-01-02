import type { RequestHandler } from 'express';
import { z } from 'zod';
import { isAvatarImage, MAX_AVATAR_LENGTH } from '@kokom/common';
import type { AuthService } from '../../services/auth.service.ts';
import { getRequestUser } from './validation.ts';

const signupSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(128),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD'),
  phone: z.string().trim().min(5).max(32).nullable().optional(),
  region: z.string().trim().min(1).max(64).nullable().optional(),
  organization: z.string().trim().min(1).max(120).nullable().optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});

const refreshSchema = z.object({
  refreshToken: z.string().trim().min(16).max(512),
});

const updateProfileSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    phone: z.string().trim().min(5).max(32).nullable().optional(),
    avatarUrl: z
      .string()
      .max(MAX_AVATAR_LENGTH)
      .refine(isAvatarImage, 'Choose a valid JPEG, PNG or WebP profile picture')
      .nullable()
      .optional(),
    bio: z.string().trim().max(280).optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'At least one profile field is required',
  });

export function createAuthController(auth: AuthService) {
  const signup: RequestHandler = async (request, response) => {
    const body = signupSchema.parse(request.body);
    const user = await auth.signup(body);
    response.status(201).json(user);
  };

  const login: RequestHandler = async (request, response) => {
    const body = loginSchema.parse(request.body);
    const result = await auth.login(body);
    response.status(200).json(result);
  };

  const refresh: RequestHandler = async (request, response) => {
    const body = refreshSchema.parse(request.body);
    const result = await auth.refresh(body.refreshToken);
    response.status(200).json(result);
  };

  const logout: RequestHandler = async (request, response) => {
    const body = refreshSchema.parse(request.body);
    await auth.logout(body.refreshToken);
    response.status(204).end();
  };

  const me: RequestHandler = async (request, response) => {
    const user = getRequestUser(request);
    const profile = await auth.getMe(user.id);
    response.status(200).json(profile);
  };

  const updateMe: RequestHandler = async (request, response) => {
    const user = getRequestUser(request);
    const body = updateProfileSchema.parse(request.body);
    const updated = await auth.updateMe(user.id, body);
    response.status(200).json(updated);
  };

  return { signup, login, refresh, logout, me, updateMe };
}
