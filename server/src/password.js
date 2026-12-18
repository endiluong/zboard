// Passwords are kept only as scrypt hashes: "scrypt.<salt>.<hash>". The salt is random and not secret;
// it makes every hash different. scrypt is slow on purpose, so guessing from a leaked hash is costly.
import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const COST = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }; // about 32 MB for each check
export const MIN_PASSWORD = 12;
export const MAX_PASSWORD = 200;

export async function hashPassword(password, salt = crypto.randomBytes(16).toString('base64url')) {
  const hash = await scrypt(String(password).normalize('NFC'), Buffer.from(salt, 'base64url'), 32, COST);
  return `scrypt.${salt}.${hash.toString('base64url')}`;
}

export const isHash = (s) => /^scrypt\.[\w-]{22}\.[\w-]{43}$/.test(String(s));

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
// Compares without giving away, by timing, how much of it was right.
export const same = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));

export const verifyPassword = async (password, saved) => same(await hashPassword(password, saved.split('.')[1]), saved);
