// `Bun.password` is specific to Bun. If you ever switch to Node, simply replace
// the contents of these two functions (for example, using the `argon2` package); the callers remain unchanged.

/** Generates an Argon2id hash (includes a random salt and parameters). */
export async function hashPassword(plain: string): Promise<string> {
  return Bun.password.hash(plain, { algorithm: 'argon2id' });
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  try {
    return await Bun.password.verify(plain, hash);
  } catch {
    return false;
  }
}