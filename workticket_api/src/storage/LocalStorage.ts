import { createReadStream } from 'node:fs';
import { access, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import type { PutObjectInput, StorageAdapter } from './StorageAdapter';

export class LocalStorage implements StorageAdapter {
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
  }

  private resolvePath(key: string): string {
    const target = path.resolve(this.baseDir, key);
    const prefix = this.baseDir.endsWith(path.sep) ? this.baseDir : `${this.baseDir}${path.sep}`;
    if (!target.startsWith(prefix)) {
      throw new Error(`Invalid storage key: ${key}`);
    }
    return target;
  }

  async put({ key, body }: PutObjectInput): Promise<void> {
    const fullPath = this.resolvePath(key);
    await mkdir(path.dirname(fullPath), { recursive: true });
    await writeFile(fullPath, body);
  }

  async get(key: string): Promise<Readable> {
    const fullPath = this.resolvePath(key);
    await access(fullPath);
    return createReadStream(fullPath);
  }

  async delete(key: string): Promise<void> {
    const fullPath = this.resolvePath(key);
    await rm(fullPath, { force: true });
  }

  async getSignedUrl(): Promise<null> {
    return null;
  }
}