import { AppError, ErrorCode } from "../../errors";
import type { AuthUser } from "../auth/tokens";
import * as commentsService from "../comments/comments.service";
import * as ticketsService from "../tickets/tickets.service";
import * as repo from "./sync.repository";
import type {
  SyncOperationInput,
  SyncPullQuery,
  SyncPushInput,
} from "./sync.schema";

function slicePage<T extends { updatedAt: Date }>(rows: T[], limit: number) {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const lastUpdatedAt = hasMore ? items.at(-1)?.updatedAt : undefined;
  return { items, hasMore, lastUpdatedAt };
}

export async function pull(actor: AuthUser, q: SyncPullQuery) {
  const snapshotTime = new Date();
  const raw = await repo.pullChanges({
    actor,
    since: q.since,
    until: snapshotTime,
    limit: q.limit,
  });

  const ticketsPage = slicePage(raw.tickets, q.limit);
  const commentsPage = slicePage(raw.comments, q.limit);
  const attachmentsPage = slicePage(raw.attachments, q.limit);
  const notificationsPage = slicePage(raw.notifications, q.limit);

  const hasMore =
    ticketsPage.hasMore ||
    commentsPage.hasMore ||
    attachmentsPage.hasMore ||
    notificationsPage.hasMore;

  // If a table is truncated by a `limit`, use the smallest cursor from the cutoff point
  // so that the subsequent `since` request does not skip any rows.
  const truncatedCursors = [
    ticketsPage.lastUpdatedAt,
    commentsPage.lastUpdatedAt,
    attachmentsPage.lastUpdatedAt,
    notificationsPage.lastUpdatedAt,
  ].filter((d): d is Date => Boolean(d));

  const nextCursor =
    hasMore && truncatedCursors.length > 0
      ? new Date(Math.min(...truncatedCursors.map((d) => d.getTime())))
      : snapshotTime;

  return {
    server_time: nextCursor.toISOString(),
    has_more: hasMore,
    changes: {
      tickets: ticketsPage.items.map((t) => ({
        id: t.id,
        ticket_number: t.ticketNumber,
        title: t.title,
        description: t.description,
        category: t.category,
        priority: t.priority,
        status: t.status,
        location_text: t.locationText,
        due_at: t.dueAt,
        created_by: t.createdById,
        vendor_id: t.vendorId,
        assigned_to: t.assignedToId,
        version: t.version,
        created_at: t.createdAt,
        updated_at: t.updatedAt,
        deleted_at: t.deletedAt,
      })),
      comments: commentsPage.items.map((c) => ({
        id: c.id,
        ticket_id: c.ticketId,
        user_id: c.userId,
        body: c.body,
        created_at: c.createdAt,
        updated_at: c.updatedAt,
        deleted_at: c.deletedAt,
      })),
      attachments: attachmentsPage.items.map((a) => ({
        id: a.id,
        ticket_id: a.ticketId,
        uploaded_by: a.uploadedById,
        file_name: a.fileName,
        mime_type: a.mimeType,
        size_bytes: a.sizeBytes,
        kind: a.kind,
        download_url: `/api/v1/attachments/${a.id}/download`,
        created_at: a.createdAt,
        updated_at: a.updatedAt,
        deleted_at: a.deletedAt,
      })),
      notifications: notificationsPage.items.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        body: n.body,
        data: n.data,
        read_at: n.readAt,
        created_at: n.createdAt,
        updated_at: n.updatedAt,
        deleted_at: n.deletedAt,
      })),
    },
  };
}

export type SyncPushItemResult =
  | {
      client_op_id: string;
      type: SyncOperationInput["type"];
      status: "applied";
      data: unknown;
    }
  | {
      client_op_id: string;
      type: SyncOperationInput["type"];
      status: "duplicate";
      original_result: string;
    }
  | {
      client_op_id: string;
      type: SyncOperationInput["type"];
      status: "conflict" | "rejected";
      error: { code: string; message: string; details: unknown };
    };

async function recordOperation(
  userId: string,
  op: SyncOperationInput,
  result: "applied" | "conflict" | "rejected",
): Promise<void> {
  try {
    await repo.createSyncOperation({
      userId,
      clientOpId: op.client_op_id,
      type: op.type,
      result,
    });
  } catch (err) {
    if ((err as { code?: string })?.code !== "P2002") throw err;
  }
}

export async function push(actor: AuthUser, input: SyncPushInput) {
  const results: SyncPushItemResult[] = [];

  for (const op of input.operations) {
    const existing = await repo.findSyncOperation(actor.id, op.client_op_id);
    if (existing) {
      results.push({
        client_op_id: op.client_op_id,
        type: op.type,
        status: "duplicate",
        original_result: existing.result,
      });
      continue;
    }

    try {
      let data: unknown;
      if (op.type === "add_comment") {
        data = await commentsService.create(actor, op.payload.ticket_id, {
          body: op.payload.body,
        });
      } else {
        data = await ticketsService.transition(actor, op.payload.ticket_id, {
          to: op.payload.to,
          note: op.payload.note,
          version: op.payload.version,
        });
      }

      await recordOperation(actor.id, op, "applied");
      results.push({
        client_op_id: op.client_op_id,
        type: op.type,
        status: "applied",
        data,
      });
    } catch (err) {
      if (err instanceof AppError && err.status >= 400 && err.status < 500) {
        const status: "conflict" | "rejected" =
          err.code === ErrorCode.VERSION_CONFLICT ? "conflict" : "rejected";
        await recordOperation(actor.id, op, status);
        results.push({
          client_op_id: op.client_op_id,
          type: op.type,
          status,
          error: {
            code: err.code,
            message: err.message,
            details: err.details ?? [],
          },
        });
        continue;
      }
      throw err;
    }
  }

  return {
    server_time: new Date().toISOString(),
    results,
  };
}
