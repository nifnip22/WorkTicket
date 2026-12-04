// Ticket status transition rules (pure functions, no database involved).
//
//   open ─(vendor assigns a technician, via /assign)─> assigned
//   assigned ─(technician begins)─> in_progress ─(submit for review)─> waiting_review
//   waiting_review ─(admin approves)─> completed
//   waiting_review ─(admin rejects, notes required)─> rejected ─(technician makes corrections)─> in_progress
//   open | assigned ─(admin cancels, notes required)─> cancelled
//
// 'completed' and 'cancelled' are terminal states: no further transitions are possible from either.
import type { Role } from '../auth/tokens';

export type TicketStatus =
  | 'open'
  | 'assigned'
  | 'in_progress'
  | 'waiting_review'
  | 'completed'
  | 'rejected'
  | 'cancelled';

export interface TransitionRule {
  from: TicketStatus;
  to: TicketStatus;
  roles: readonly Role[];
  noteRequired: boolean;
  requiresAfterAttachment?: boolean;
}

// 'open' -> 'assigned' is intentionally omitted here: assignment requires a technician, so it must be handled via POST /tickets/{id}/assign.
export const TRANSITION_RULES: readonly TransitionRule[] = [
  { from: 'assigned', to: 'in_progress', roles: ['technician'], noteRequired: false },
  { from: 'in_progress', to: 'waiting_review', roles: ['technician', 'vendor'], noteRequired: false, requiresAfterAttachment: true },
  { from: 'waiting_review', to: 'completed', roles: ['admin'], noteRequired: false },
  { from: 'waiting_review', to: 'rejected', roles: ['admin'], noteRequired: true },
  { from: 'rejected', to: 'in_progress', roles: ['technician'], noteRequired: false },
  { from: 'open', to: 'cancelled', roles: ['admin'], noteRequired: true },
  { from: 'assigned', to: 'cancelled', roles: ['admin'], noteRequired: true },
];

export const FINAL_STATUSES: readonly TicketStatus[] = ['completed', 'cancelled'];

export function findRule(from: TicketStatus, to: TicketStatus): TransitionRule | undefined {
  return TRANSITION_RULES.find((rule) => rule.from === from && rule.to === to);
}

/** Rules that may be executed by specific roles, given the current status. */
export function allowedTransitions(from: TicketStatus, role: Role): TransitionRule[] {
  return TRANSITION_RULES.filter((rule) => rule.from === from && rule.roles.includes(role));
}

/** A technician may be assigned (or replaced) as long as work has not yet begun. */
export function canAssign(status: TicketStatus): boolean {
  return status === 'open' || status === 'assigned';
}