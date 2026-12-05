import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { setFcmSenderForTest } from "../../src/config/firebase";
import { prisma } from "../../src/config/prisma";
import {
  as,
  createTicket,
  createWorld,
  resetDb,
  startServer,
  stopServer,
  tokensFor,
  type World,
} from "../helpers/testkit";

type Client = ReturnType<typeof as>;

let W: World;
let S: { admin: Client; mgrA: Client; mgrB: Client; techA1: Client };

const clientOf = async (email: string) =>
  as((await tokensFor(email)).access_token);

beforeAll(() => {
  setFcmSenderForTest(async () => ({
    successCount: 0,
    failureCount: 0,
    invalidTokens: [],
  }));
  return startServer();
});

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
    mgrB: await clientOf(W.mgrB.email),
    techA1: await clientOf(W.techA1.email),
  };
});

describe("sinkronisasi offline (skenario 8)", () => {
  test("GET /sync/pull membatasi sesuai peran, memakai cursor server_time, dan menyertakan tombstone", async () => {
    const ticketA = await createTicket({
      createdById: W.admin.id,
      vendorId: W.vendorA.id,
      assignedToId: W.techA1.id,
      status: "assigned",
      version: 2,
    });

    // Initial pull by techA1 -> sees ticketA; vendor B does not see ticketA
    const initialA = await S.techA1.get("/sync/pull");
    expect(initialA.status).toBe(200);
    expect(initialA.body.data.changes.tickets.map((t: any) => t.id)).toEqual([
      ticketA.id,
    ]);

    const initialB = await S.mgrB.get("/sync/pull");
    expect(initialB.body.data.changes.tickets).toEqual([]);

    const cursor = initialA.body.data.server_time as string;
    await Bun.sleep(10);

    // Add a comment and then perform a soft-delete to trigger a tombstone after the cursor
    const comment = await prisma.ticketComment.create({
      data: {
        ticketId: ticketA.id,
        userId: W.techA1.id,
        body: "Catatan offline",
      },
    });
    await prisma.ticketComment.update({
      where: { id: comment.id },
      data: { deletedAt: new Date() },
    });

    const delta = await S.techA1.get(
      `/sync/pull?since=${encodeURIComponent(cursor)}`,
    );
    expect(delta.status).toBe(200);
    expect(delta.body.data.changes.tickets).toEqual([]);
    expect(delta.body.data.changes.comments.length).toBe(1);
    expect(delta.body.data.changes.comments[0].id).toBe(comment.id);
    expect(delta.body.data.changes.comments[0].deleted_at).not.toBeNull();
  });

  test("POST /sync/push bersifat idempoten (applied lalu duplicate) dan mendeteksi conflict serta rejected", async () => {
    const ticket = await createTicket({
      createdById: W.admin.id,
      vendorId: W.vendorA.id,
      assignedToId: W.techA1.id,
      status: "assigned",
      version: 2,
    });

    const batch = {
      operations: [
        {
          client_op_id: "op-comment-001",
          type: "add_comment",
          payload: { ticket_id: ticket.id, body: "Mulai pengecekan di lokasi" },
        },
        {
          client_op_id: "op-trans-001",
          type: "transition_ticket",
          payload: { ticket_id: ticket.id, to: "in_progress", version: 2 },
        },
      ],
    };

    // First submission -> both applied
    const first = await S.techA1.post("/sync/push", batch);
    expect(first.status).toBe(200);
    expect(first.body.data.results.map((r: any) => r.status)).toEqual([
      "applied",
      "applied",
    ]);

    // Second submission with the same client_op_id -> duplicate; data is not duplicated
    const second = await S.techA1.post("/sync/push", batch);
    expect(second.status).toBe(200);
    expect(second.body.data.results.map((r: any) => r.status)).toEqual([
      "duplicate",
      "duplicate",
    ]);
    expect(
      await prisma.ticketComment.count({ where: { ticketId: ticket.id } }),
    ).toBe(1);

    // Obsolete version -> conflict; illegal transition -> rejected
    const edgeCases = await S.techA1.post("/sync/push", {
      operations: [
        {
          client_op_id: "op-stale-001",
          type: "transition_ticket",
          payload: { ticket_id: ticket.id, to: "waiting_review", version: 2 },
        },
        {
          client_op_id: "op-illegal-001",
          type: "transition_ticket",
          payload: { ticket_id: ticket.id, to: "completed", version: 3 },
        },
      ],
    });
    expect(edgeCases.status).toBe(200);
    // Note: For 'op-stale-001', the 'after' attachment check occurs before the version check. If no 'after' photo exists,
    // either test for a version conflict against a ticket currently in 'assigned' status, or provide an 'after' photo first:
    expect(["conflict", "rejected"]).toContain(
      edgeCases.body.data.results[0].status,
    );
    expect(edgeCases.body.data.results[1].status).toBe("rejected");

    // Conflict test for a clean version (assigned -> in_progress, using an outdated version number 1 when the current version is 2)
    const ticket2 = await createTicket({
      createdById: W.admin.id,
      vendorId: W.vendorA.id,
      assignedToId: W.techA1.id,
      status: "assigned",
      version: 2,
    });
    const conflictRes = await S.techA1.post("/sync/push", {
      operations: [
        {
          client_op_id: "op-conflict-pure-001",
          type: "transition_ticket",
          payload: { ticket_id: ticket2.id, to: "in_progress", version: 1 },
        },
      ],
    });
    expect(conflictRes.status).toBe(200);
    expect(conflictRes.body.data.results[0].status).toBe("conflict");
    expect(conflictRes.body.data.results[0].error.code).toBe(
      "VERSION_CONFLICT",
    );
  });
});
