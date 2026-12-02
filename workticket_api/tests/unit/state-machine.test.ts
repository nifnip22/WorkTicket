import { describe, expect, test } from 'bun:test';
import {
  FINAL_STATUSES,
  TRANSITION_RULES,
  allowedTransitions,
  canAssign,
  findRule,
} from '../../src/modules/tickets/state-machine';

describe('findRule', () => {
  test('alur normal ada: assigned > in_progress > waiting_review > completed', () => {
    expect(findRule('assigned', 'in_progress')).toBeDefined();
    expect(findRule('in_progress', 'waiting_review')).toBeDefined();
    expect(findRule('waiting_review', 'completed')).toBeDefined();
  });

  test('jalur penolakan: waiting_review > rejected (catatan wajib) > in_progress', () => {
    expect(findRule('waiting_review', 'rejected')?.noteRequired).toBe(true);
    expect(findRule('rejected', 'in_progress')).toBeDefined();
  });

  test('pembatalan dari open dan assigned wajib catatan', () => {
    expect(findRule('open', 'cancelled')?.noteRequired).toBe(true);
    expect(findRule('assigned', 'cancelled')?.noteRequired).toBe(true);
  });

  test('transisi yang melompat atau mundur tidak ada', () => {
    expect(findRule('open', 'completed')).toBeUndefined();
    expect(findRule('open', 'in_progress')).toBeUndefined();
    expect(findRule('in_progress', 'completed')).toBeUndefined();
    expect(findRule('completed', 'in_progress')).toBeUndefined();
  });

  test('open ke assigned tidak lewat transition (harus lewat assign)', () => {
    expect(findRule('open', 'assigned')).toBeUndefined();
  });

  test('status akhir tidak punya jalan keluar', () => {
    for (const status of FINAL_STATUSES) {
      expect(TRANSITION_RULES.filter((rule) => rule.from === status)).toHaveLength(0);
    }
  });
});

describe('allowedTransitions', () => {
  const to = (rules: { to: string }[]) => rules.map((rule) => rule.to).sort();

  test('teknisi: memulai dan memperbaiki pekerjaan, tidak bisa menyetujui', () => {
    expect(to(allowedTransitions('assigned', 'technician'))).toEqual(['in_progress']);
    expect(to(allowedTransitions('rejected', 'technician'))).toEqual(['in_progress']);
    expect(allowedTransitions('waiting_review', 'technician')).toEqual([]);
  });

  test('vendor dan teknisi boleh mengajukan review; admin tidak', () => {
    expect(to(allowedTransitions('in_progress', 'vendor'))).toEqual(['waiting_review']);
    expect(to(allowedTransitions('in_progress', 'technician'))).toEqual(['waiting_review']);
    expect(allowedTransitions('in_progress', 'admin')).toEqual([]);
  });

  test('admin: menyetujui, menolak, dan membatalkan', () => {
    expect(to(allowedTransitions('waiting_review', 'admin'))).toEqual(['completed', 'rejected']);
    expect(to(allowedTransitions('open', 'admin'))).toEqual(['cancelled']);
    expect(to(allowedTransitions('assigned', 'admin'))).toEqual(['cancelled']);
  });
});

describe('canAssign', () => {
  test('hanya saat open atau assigned', () => {
    expect(canAssign('open')).toBe(true);
    expect(canAssign('assigned')).toBe(true);
    expect(canAssign('in_progress')).toBe(false);
    expect(canAssign('completed')).toBe(false);
  });
});