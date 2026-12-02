import type { Prisma } from "../../../generated/prisma/client";
import type { AuthUser } from "./tokens";

// A clause that does not match any row (invalid role or account data).
const MATCH_NOTHING = { id: { in: [] as string[] } };

/** Tickets that users are allowed to view. Tickets that have been soft-deleted never come. */
export function ticketScope(user: AuthUser): Prisma.TicketWhereInput {
  switch (user.role) {
    case "admin":
      return { deletedAt: null };
    case "vendor":
      return user.vendorId
        ? { deletedAt: null, vendorId: user.vendorId }
        : MATCH_NOTHING;
    case "technician":
      return { deletedAt: null, assignedToId: user.id };
    default:
      return MATCH_NOTHING;
  }
}

/** User accounts that can be managed: admins can manage all users; vendors can only manage technicians within their own organization. */
export function userScope(user: AuthUser): Prisma.UserWhereInput {
  switch (user.role) {
    case "admin":
      return {};
    case "vendor":
      return user.vendorId
        ? { vendorId: user.vendorId, role: "technician" }
        : MATCH_NOTHING;
    default:
      return MATCH_NOTHING;
  }
}
