import crypto from 'crypto';
import { promisify } from 'util';

const scrypt = promisify(crypto.scrypt) as (p: string, s: Buffer, len: number) => Promise<Buffer>;
const LEGACY = /^[0-9a-f]{64}$/i;

/** Format : scrypt$<sel base64>$<empreinte base64> */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

/** Ancien format : SHA-256 sans sel. Accepté une dernière fois, puis remplacé. */
export function isLegacyHash(stored: string): boolean {
  return LEGACY.test(stored);
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (isLegacyHash(stored)) {
    const actual = crypto.createHash('sha256').update(password).digest();
    return crypto.timingSafeEqual(actual, Buffer.from(stored, 'hex'));
  }
  const [scheme, salt, key] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !key) return false;
  const expected = Buffer.from(key, 'base64');
  const actual = await scrypt(password, Buffer.from(salt, 'base64'), 64);
  return expected.length === actual.length && crypto.timingSafeEqual(actual, expected);
}

/** Mot de passe temporaire imprévisible, sans caractères ambigus (0/O, 1/I/L). */
export function generateTempPassword(): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const chars = Array.from({ length: 12 }, () => alphabet[crypto.randomInt(alphabet.length)]).join('');
  return chars.replace(/(.{4})(?=.)/g, '$1-');
}
