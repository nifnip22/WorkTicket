import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'bun:test';
import { parse } from 'yaml';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const doc: any = parse(readFileSync(new URL('../../openapi.yaml', import.meta.url), 'utf8'));
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

function operations() {
  const result: { path: string; method: string; op: any }[] = [];
  for (const [path, item] of Object.entries<any>(doc.paths)) {
    for (const method of METHODS) {
      if (item[method]) result.push({ path, method, op: item[method] });
    }
  }
  return result;
}

function collectRefs(node: unknown, found: string[] = []): string[] {
  if (Array.isArray(node)) {
    node.forEach((child) => collectRefs(child, found));
  } else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === '$ref' && typeof value === 'string') found.push(value);
      else collectRefs(value, found);
    }
  }
  return found;
}

function resolve(ref: string): unknown {
  let current: any = doc;
  for (const part of ref.replace(/^#\//, '').split('/')) {
    current = current?.[part.replace(/~1/g, '/').replace(/~0/g, '~')];
  }
  return current;
}

describe('openapi.yaml', () => {
  test('versi OpenAPI 3.0.x dengan info dan server', () => {
    expect(String(doc.openapi)).toMatch(/^3\.0\./);
    expect(doc.info.title).toBeTruthy();
    expect(doc.servers[0].url).toBe('/api/v1');
  });

  test('semua $ref menunjuk target yang ada', () => {
    const rusak = collectRefs(doc).filter((ref) => resolve(ref) === undefined);
    expect(rusak).toEqual([]);
  });

  test('operationId ada dan unik', () => {
    const ids = operations().map(({ op }) => op.operationId);
    expect(ids.every((id) => typeof id === 'string' && id.length > 0)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('setiap operasi punya respons sukses (2xx)', () => {
    for (const { path, method, op } of operations()) {
      const hasSuccess = Object.keys(op.responses).some((code) => code.startsWith('2'));
      expect([path, method, hasSuccess]).toEqual([path, method, true]);
    }
  });

  test('endpoint inti terdaftar', () => {
    const daftar = operations().map(({ path, method }) => `${method.toUpperCase()} ${path}`);
    for (const wajib of [
      'POST /auth/login',
      'POST /auth/refresh',
      'GET /users',
      'GET /vendors',
      'GET /tickets',
      'POST /tickets/{id}/assign',
      'POST /tickets/{id}/transition',
      'POST /tickets/{id}/comments',
    ]) {
      expect(daftar).toContain(wajib);
    }
  });
});