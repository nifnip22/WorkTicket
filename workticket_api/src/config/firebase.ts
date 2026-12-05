import { readFileSync } from 'node:fs';
import path from 'node:path';
import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';
import { env } from './env';
import { logger } from './logger';

export interface FcmMulticastMessage {
  tokens: string[];
  title: string;
  body: string;
  data: Record<string, string>;
}

export interface FcmMulticastResult {
  successCount: number;
  failureCount: number;
  invalidTokens: string[];
}

export type FcmSender = (message: FcmMulticastMessage) => Promise<FcmMulticastResult>;

const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

let cachedMessaging: Messaging | null | undefined;
let testSenderOverride: FcmSender | null = null;

function parseServiceAccount(raw: string): ServiceAccount {
  const content = raw.startsWith('{') ? raw : readFileSync(path.resolve(raw), 'utf8');
  return JSON.parse(content) as ServiceAccount;
}

function getMessagingClient(): Messaging | null {
  if (cachedMessaging !== undefined) return cachedMessaging;
  if (!env.FIREBASE_SERVICE_ACCOUNT) {
    logger.info('FCM dinonaktifkan: FIREBASE_SERVICE_ACCOUNT tidak diatur');
    cachedMessaging = null;
    return null;
  }

  try {
    const app =
      getApps()[0] ??
      initializeApp({
        credential: cert(parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT)),
      });
    cachedMessaging = getMessaging(app);
    return cachedMessaging;
  } catch (err) {
    logger.error({ err }, 'Gagal inisialisasi Firebase Admin SDK; FCM dinonaktifkan');
    cachedMessaging = null;
    return null;
  }
}

/** Used in integration tests to mock FCM delivery without contacting Google's servers. */
export function setFcmSenderForTest(sender: FcmSender | null) {
  testSenderOverride = sender;
}

export async function sendFcmMulticast(message: FcmMulticastMessage): Promise<FcmMulticastResult> {
  if (message.tokens.length === 0) {
    return { successCount: 0, failureCount: 0, invalidTokens: [] };
  }
  if (testSenderOverride) {
    return testSenderOverride(message);
  }

  const messaging = getMessagingClient();
  if (!messaging) {
    return { successCount: 0, failureCount: 0, invalidTokens: [] };
  }

  const response = await messaging.sendEachForMulticast({
    tokens: message.tokens,
    notification: {
      title: message.title,
      body: message.body,
    },
    data: message.data,
  });

  const invalidTokens: string[] = [];
  response.responses.forEach((res, idx) => {
    if (!res.success && res.error) {
      if (INVALID_TOKEN_CODES.has(res.error.code)) {
        const badToken = message.tokens[idx];
        if (badToken) invalidTokens.push(badToken);
      } else {
        logger.warn({ code: res.error.code, msg: res.error.message }, 'Gagal mengirim FCM ke satu perangkat');
      }
    }
  });

  return {
    successCount: response.successCount,
    failureCount: response.failureCount,
    invalidTokens,
  };
}