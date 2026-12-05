import { prisma } from '../../config/prisma';

export function upsert(userId: string, fcmToken: string, platform: string) {
  const now = new Date();
  return prisma.deviceToken.upsert({
    where: { fcmToken },
    create: { userId, fcmToken, platform, lastSeenAt: now },
    update: { userId, platform, lastSeenAt: now },
  });
}

export function findTokensByUserIds(userIds: string[]) {
  if (userIds.length === 0) return Promise.resolve([]);
  return prisma.deviceToken.findMany({
    where: { userId: { in: userIds } },
    select: { userId: true, fcmToken: true },
  });
}

export async function deleteByUserAndToken(userId: string, fcmToken: string): Promise<number> {
  const res = await prisma.deviceToken.deleteMany({
    where: { userId, fcmToken },
  });
  return res.count;
}

export async function deleteAllForUser(userId: string): Promise<number> {
  const res = await prisma.deviceToken.deleteMany({
    where: { userId },
  });
  return res.count;
}

export async function deleteByTokens(fcmTokens: string[]): Promise<number> {
  if (fcmTokens.length === 0) return 0;
  const res = await prisma.deviceToken.deleteMany({
    where: { fcmToken: { in: fcmTokens } },
  });
  return res.count;
}