import type { PrismaClient } from '@prisma/client';

export type InviteRecord = {
  id: string;
  groupId: string;
  token: string;
  createdBy: string;
  email: string | null;
  phone: string | null;
  expiresAt: Date;
  maxUses: number;
  useCount: number;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export interface InviteRepository {
  createInvite(input: {
    groupId: string;
    token: string;
    createdBy: string;
    email?: string | null;
    phone?: string | null;
    expiresAt: Date;
    maxUses: number;
  }): Promise<InviteRecord>;
  findInviteByToken(token: string): Promise<InviteRecord | null>;
}

export function createInviteRepository(prisma: PrismaClient): InviteRepository {
  return {
    async createInvite(input) {
      return prisma.invite.create({
        data: {
          groupId: input.groupId,
          token: input.token,
          createdBy: input.createdBy,
          email: input.email ?? null,
          phone: input.phone ?? null,
          expiresAt: input.expiresAt,
          maxUses: input.maxUses,
        },
      });
    },

    async findInviteByToken(token) {
      return prisma.invite.findUnique({ where: { token } });
    },
  };
}
