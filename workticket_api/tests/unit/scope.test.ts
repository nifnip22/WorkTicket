// Testing the data scope helper (scope.ts). Does not use a database.
// Run: bun test tests/unit
import { describe, expect, test } from 'bun:test';
import { ticketScope, userScope } from '../../src/modules/auth/scope';

const V1 = '00000000-0000-4000-8000-000000000001';
const admin = { id: '00000000-0000-4000-8000-000000000011', role: 'admin' as const, vendorId: null };
const vendor = { id: '00000000-0000-4000-8000-000000000012', role: 'vendor' as const, vendorId: V1 };
const technician = { id: '00000000-0000-4000-8000-000000000014', role: 'technician' as const, vendorId: V1 };
const vendorTanpaVendor = { id: vendor.id, role: 'vendor' as const, vendorId: null };

describe('ticketScope', () => {
  test('admin: semua tiket yang belum dihapus', () => {
    expect(ticketScope(admin)).toEqual({ deletedAt: null });
  });

  test('vendor: hanya tiket vendornya', () => {
    expect(ticketScope(vendor)).toEqual({ deletedAt: null, vendorId: V1 });
  });

  test('technician: hanya tiket yang ditugaskan padanya', () => {
    expect(ticketScope(technician)).toEqual({ deletedAt: null, assignedToId: technician.id });
  });

  test('vendor tanpa vendor_id: tidak melihat apa pun', () => {
    expect(ticketScope(vendorTanpaVendor)).toEqual({ id: { in: [] } });
  });
});

describe('userScope', () => {
  test('admin: semua pengguna', () => {
    expect(userScope(admin)).toEqual({});
  });

  test('vendor: hanya teknisi di vendornya', () => {
    expect(userScope(vendor)).toEqual({ vendorId: V1, role: 'technician' });
  });

  test('technician dan vendor tanpa vendor_id: tidak melihat apa pun', () => {
    expect(userScope(technician)).toEqual({ id: { in: [] } });
    expect(userScope(vendorTanpaVendor)).toEqual({ id: { in: [] } });
  });
});