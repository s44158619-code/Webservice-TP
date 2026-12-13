import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
const deriveKey = promisify(scrypt);
export const tokenHash = token => createHash('sha256').update(token).digest('hex');
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await deriveKey(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `${salt}:${key.toString('hex')}`;
}
export async function verifyPassword(password, stored) {
  const [salt, hex] = stored.split(':');
  const key = await deriveKey(password, salt, 64, { N: 16384, r: 8, p: 1 });
  const expected = Buffer.from(hex, 'hex');
  return expected.length === key.length && timingSafeEqual(expected, key);
}
export function createSession(db, userId) {
  const token = randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(tokenHash(token), userId, Date.now() + 8 * 60 * 60 * 1000);
  return token;
}
export function sessionUser(db, token) {
  if (!token) return null;
  return db.prepare(`SELECT u.id,u.name,u.email,u.role,u.department_id,d.name department_name
    FROM sessions s JOIN users u ON s.user_id=u.id LEFT JOIN departments d ON u.department_id=d.id
    WHERE s.token_hash=? AND s.expires_at>?`).get(tokenHash(token), Date.now()) || null;
}
