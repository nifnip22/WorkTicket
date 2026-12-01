import { prisma } from "../../config/prisma";

export function findUserByEmail(email: string) {
  return prisma.user.findUnique({ where: { email } });
}

export function findUserById(id: string) {
  return prisma.user.findUnique({
    where: { id },
    include: { vendor: { select: { id: true, name: true } } },
  });
}

export function touchLastLogin(userId: string) {
  return prisma.user.update({
    where: { id: userId },
    data: { lastLoginAt: new Date() },
  });
}

export function createRefreshToken(data: {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  deviceInfo: string | null;
}) {
  return prisma.refreshToken.create({ data });
}

export function findRefreshTokenByHash(tokenHash: string) {
  return prisma.refreshToken.findUnique({ where: { tokenHash } });
}

/**
 * Atomic rotation: revoking an old token AND creating a new one within a single transaction.
 * Returns false if the old token has already been revoked (for example, if it was used
 * by two simultaneous requests); in such a case, no new token is created.
 */
export function rotateRefreshToken(args: {
  oldId: string;
  userId: string;
  newTokenHash: string;
  newExpiresAt: Date;
  deviceInfo: string | null;
}): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const revoked = await tx.refreshToken.updateMany({
      where: { id: args.oldId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (revoked.count === 0) return false;

    await tx.refreshToken.create({
      data: {
        userId: args.userId,
        tokenHash: args.newTokenHash,
        expiresAt: args.newExpiresAt,
        deviceInfo: args.deviceInfo,
      },
    });
    return true;
  });
}

export function revokeRefreshToken(userId: string, tokenHash: string) {
  return prisma.refreshToken.updateMany({
    where: { userId, tokenHash, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export function revokeAllRefreshTokensForUser(userId: string) {
  return prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
