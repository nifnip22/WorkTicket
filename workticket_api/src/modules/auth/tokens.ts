import { createHash, randomUUID } from 'node:crypto';
import { SignJWT, decodeJwt, jwtVerify } from 'jose';
import { env } from '../../config/env';

const ISSUER = 'workticket-api';
const ALGORITHM = 'HS256'; // only this algorithm is accepted during verification

export type Role = 'admin' | 'vendor' | 'technician';
const ROLES: readonly string[] = ['admin', 'vendor', 'technician'];

export interface AuthUser {
  id: string;
  role: Role;
  vendorId: string | null;
}

const accessKey = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
const refreshKey = new TextEncoder().encode(env.JWT_REFRESH_SECRET);

function isRole(value: unknown): value is Role {
  return typeof value === 'string' && ROLES.includes(value);
}

// ------------------------------ Access token ------------------------------
// Claim: sub (id pengguna), role, vendor_id, iss, iat, exp.

export async function signAccessToken(user: AuthUser): Promise<string> {
  return new SignJWT({ role: user.role, vendor_id: user.vendorId })
    .setProtectedHeader({ alg: ALGORITHM })
    .setSubject(user.id)
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime(env.JWT_ACCESS_EXPIRES_IN)
    .sign(accessKey);
}

export async function verifyAccessToken(token: string): Promise<AuthUser> {
  const { payload } = await jwtVerify(token, accessKey, {
    algorithms: [ALGORITHM],
    issuer: ISSUER,
  });
  if (typeof payload.sub !== 'string' || !isRole(payload.role)) {
    throw new Error('Payload access token tidak valid');
  }
  return {
    id: payload.sub,
    role: payload.role,
    vendorId: typeof payload.vendor_id === 'string' ? payload.vendor_id : null,
  };
}

// ------------------------------ Refresh token ------------------------------
// Claim: sub (id pengguna), jti (ID unik tiap token), iss, iat, exp.
// The `jti` makes each refresh token unique, allowing for the tracking of token rotation.

export interface IssuedRefreshToken {
  token: string;
  jti: string;
  expiresAt: Date;
}

export async function signRefreshToken(userId: string): Promise<IssuedRefreshToken> {
  const jti = randomUUID();
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: ALGORITHM })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(env.JWT_REFRESH_EXPIRES_IN)
    .sign(refreshKey);

  const { exp } = decodeJwt(token);
  if (exp === undefined) throw new Error('Refresh token tanpa waktu kedaluwarsa');
  return { token, jti, expiresAt: new Date(exp * 1000) };
}

export async function verifyRefreshToken(
  token: string,
): Promise<{ userId: string; jti: string }> {
  const { payload } = await jwtVerify(token, refreshKey, {
    algorithms: [ALGORITHM],
    issuer: ISSUER,
  });
  if (typeof payload.sub !== 'string' || typeof payload.jti !== 'string') {
    throw new Error('Payload refresh token tidak valid');
  }
  return { userId: payload.sub, jti: payload.jti };
}

/** SHA-256 hex. This is what is stored in the database, not the original token. */
export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}