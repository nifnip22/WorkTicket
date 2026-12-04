import { env } from '../config/env';
import { LocalStorage } from './LocalStorage';
import type { StorageAdapter } from './StorageAdapter';

export type { PutObjectInput, StorageAdapter } from './StorageAdapter';
export { LocalStorage } from './LocalStorage';

function createStorage(): StorageAdapter {
  if (env.STORAGE_DRIVER === 'local') {
    return new LocalStorage(env.UPLOAD_DIR);
  }
  throw new Error(`STORAGE_DRIVER="${env.STORAGE_DRIVER}" belum diimplementasikan`);
}

export const storage: StorageAdapter = createStorage();