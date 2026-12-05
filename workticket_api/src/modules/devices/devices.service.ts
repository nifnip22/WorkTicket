import type { AuthUser } from "../auth/tokens";
import * as repo from "./devices.repository";
import type { RegisterDeviceInput } from "./devices.schema";

export async function register(actor: AuthUser, input: RegisterDeviceInput) {
  const row = await repo.upsert(actor.id, input.fcm_token, input.platform);
  return {
    id: row.id,
    fcm_token: row.fcmToken,
    platform: row.platform,
    last_seen_at: row.lastSeenAt,
  };
}

/**
 * Called upon logout:
 * - If the client sends an `fcm_token`, only that specific device token is removed (supporting multi-device usage).
 * - If no `fcm_token` is provided, all tokens associated with the user are removed, ensuring that notifications stop immediately.
 */
export async function removeOnLogout(userId: string, fcmToken?: string) {
  if (fcmToken) {
    await repo.deleteByUserAndToken(userId, fcmToken);
  } else {
    await repo.deleteAllForUser(userId);
  }
}
