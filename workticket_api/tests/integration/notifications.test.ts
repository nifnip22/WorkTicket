import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { setFcmSenderForTest, type FcmMulticastMessage } from '../../src/config/firebase';
import { prisma } from '../../src/config/prisma';
import { runDueSoonReminder } from '../../src/jobs/dueSoonReminder';
import { as, createTicket, createWorld, resetDb, startServer, stopServer, tokensFor, type World } from '../helpers/testkit';

type Client = ReturnType<typeof as>;

let W: World;
let S: { admin: Client; mgrA: Client; techA1: Client; techB1: Client };
let sentPushes: FcmMulticastMessage[] = [];
let invalidTokensToReport: string[] = [];

const clientOf = async (email: string) => as((await tokensFor(email)).access_token);

beforeAll(() => startServer());
afterAll(async () => {
  setFcmSenderForTest(null);
  await stopServer();
});

beforeEach(async () => {
  await resetDb();
  W = await createWorld();
  S = {
    admin: await clientOf(W.admin.email),
    mgrA: await clientOf(W.mgrA.email),
    techA1: await clientOf(W.techA1.email),
    techB1: await clientOf(W.techB1.email),
  };

  sentPushes = [];
  invalidTokensToReport = [];
  setFcmSenderForTest(async (msg) => {
    sentPushes.push(msg);
    const bad = msg.tokens.filter((t) => invalidTokensToReport.includes(t));
    return {
      successCount: msg.tokens.length - bad.length,
      failureCount: bad.length,
      invalidTokens: bad,
    };
  });
});

describe('notifikasi & FCM (skenario 7)', () => {
  test('penugasan tiket menghasilkan notifikasi in-app dan memanggil FCM dengan payload yang benar', async () => {
    const devRes = await S.techA1.post('/devices', {
      fcm_token: 'fcm-token-tech-a1-valid-0001',
      platform: 'android',
    });
    expect(devRes.status).toBe(200);

    const created = await S.admin.post('/tickets', { title: 'Perbaiki panel', vendor_id: W.vendorA.id });
    const ticketId = created.body.data.id as string;

    // Vendor A must receive a notification for a new ticket
    const vendorNotifs = await S.mgrA.get('/notifications');
    expect(vendorNotifs.status).toBe(200);
    expect(vendorNotifs.body.data.some((n: any) => n.type === 'ticket_created' && n.data.ticket_id === ticketId)).toBe(true);

    // Assignment to techA1 -> in-app + FCM call
    const assignRes = await S.mgrA.post(`/tickets/${ticketId}/assign`, {
      technician_id: W.techA1.id,
      version: 1,
    });
    expect(assignRes.status).toBe(200);

    const techNotifs = await S.techA1.get('/notifications?unread_only=true');
    expect(techNotifs.status).toBe(200);
    expect(techNotifs.body.data.length).toBe(1);
    const notif = techNotifs.body.data[0];
    expect(notif.type).toBe('ticket_assigned');
    expect(notif.read_at).toBeNull();
    expect(techNotifs.body.meta.unread_count).toBe(1);

    // Ensure the FCM mock is called with the payload { type, ticket_id, notification_id }
    expect(sentPushes.length).toBe(1);
    expect(sentPushes[0]).toMatchObject({
      tokens: ['fcm-token-tech-a1-valid-0001'],
      data: {
        type: 'ticket_assigned',
        ticket_id: ticketId,
        notification_id: notif.id,
      },
    });

    // Other users cannot mark techA1 notifications as read
    expect((await S.techB1.patch(`/notifications/${notif.id}/read`, {})).status).toBe(404);

    // techA1 marks as read
    const readRes = await S.techA1.patch(`/notifications/${notif.id}/read`, {});
    expect(readRes.status).toBe(200);
    expect(readRes.body.data.read_at).not.toBeNull();

    const unreadAfter = await S.techA1.get('/notifications?unread_only=true');
    expect(unreadAfter.body.data.length).toBe(0);
    expect(unreadAfter.body.meta.unread_count).toBe(0);
  });

  test('token FCM yang dilaporkan tidak valid otomatis dihapus dari database', async () => {
    const staleToken = 'fcm-token-tech-a1-expired-999';
    invalidTokensToReport = [staleToken];

    await S.techA1.post('/devices', { fcm_token: staleToken, platform: 'ios' });
    const t = await createTicket({ createdById: W.admin.id, vendorId: W.vendorA.id, status: 'open', version: 1 });

    await S.mgrA.post(`/tickets/${t.id}/assign`, { technician_id: W.techA1.id, version: 1 });

    const remaining = await prisma.deviceToken.findMany({ where: { userId: W.techA1.id } });
    expect(remaining.length).toBe(0);
  });

  test('logout menghapus fcm_token perangkat dan read-all menandai semua notifikasi', async () => {
    const tokens = await tokensFor(W.techA1.email);
    const client = as(tokens.access_token);
    await client.post('/devices', { fcm_token: 'fcm-token-logout-test-1234', platform: 'android' });

    const logoutRes = await client.post('/auth/logout', {
      refresh_token: tokens.refresh_token,
      fcm_token: 'fcm-token-logout-test-1234',
    });
    expect(logoutRes.status).toBe(204);
    expect(await prisma.deviceToken.count({ where: { userId: W.techA1.id } })).toBe(0);

    // Read-all test for two notifications belonging to mgrA
    await S.admin.post('/tickets', { title: 'Tiket 1', vendor_id: W.vendorA.id });
    await S.admin.post('/tickets', { title: 'Tiket 2', vendor_id: W.vendorA.id });
    const allRead = await S.mgrA.post('/notifications/read-all', {});
    expect(allRead.status).toBe(200);
    expect(allRead.body.data.updated_count).toBe(2);
  });

  test('job dueSoonReminder mengirim pengingat jatuh tempo dan tidak menggandakan notifikasi', async () => {
    await S.techA1.post('/devices', { fcm_token: 'fcm-token-due-soon-1234', platform: 'android' });

    const inTwoHours = new Date(Date.now() + 2 * 60 * 60 * 1000);
    await prisma.ticket.create({
      data: {
        title: 'Tiket mendekati jatuh tempo',
        createdById: W.admin.id,
        vendorId: W.vendorA.id,
        assignedToId: W.techA1.id,
        status: 'in_progress',
        dueAt: inTwoHours,
        version: 3,
      },
    });

    const firstRun = await runDueSoonReminder();
    expect(firstRun).toBe(1);
    expect(sentPushes.length).toBe(1);
    expect(sentPushes[0]!.data.type).toBe('due_soon');

    // Executed a second time -> 0 new notifications (idempotent)
    const secondRun = await runDueSoonReminder();
    expect(secondRun).toBe(0);
    expect(sentPushes.length).toBe(1);
  });
});