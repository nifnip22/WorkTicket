import type { Readable } from "node:stream";

export interface PutObjectInput {
  key: string;
  body: Buffer;
  contentType: string;
}

export interface StorageAdapter {
  /** Save the file to storage at the location `key`. */
  put(input: PutObjectInput): Promise<void>;

  /** Retrieve the file stream (used when streaming directly from the server in local mode). */
  get(key: string): Promise<Readable>;

  /** Delete a file from storage (safe to call even if the file no longer exists). */
  delete(key: string): Promise<void>;

  /**
   * Create a temporary signed URL (for S3/R2).
   * Returns `null` if the driver does not support signed URLs (e.g., LocalStorage).
   */
  getSignedUrl(key: string, expiresInSeconds?: number): Promise<string | null>;
}
