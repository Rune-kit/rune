import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export class AuthError extends Error {
  constructor(code, message = code) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
  }
}

const SESSION_MS = 24 * 3600 * 1000;
const LOCK_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;
const DUMMY = { salt: randomBytes(16).toString('hex'), hash: '' };
DUMMY.hash = scryptSync('dummy-password', DUMMY.salt, 64).toString('hex');

const norm = (email) => String(email ?? '').trim().toLowerCase();

function verify(password, record) {
  const actual = scryptSync(String(password ?? ''), record.salt, 64);
  const expected = Buffer.from(record.hash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function createAuth({ now = Date.now } = {}) {
  const _users = new Map();
  const sessions = new Map();
  return {
    _users,
    register(email, password) {
      const key = norm(email);
      if (typeof password !== 'string' || password.length < 10) throw new AuthError('WEAK_PASSWORD');
      if (_users.has(key)) throw new AuthError('EMAIL_TAKEN');
      const salt = randomBytes(16).toString('hex');
      _users.set(key, { salt, hash: scryptSync(password, salt, 64).toString('hex'), failures: 0, lockedUntil: 0 });
    },
    login(email, password) {
      const key = norm(email);
      const user = _users.get(key);
      if (!user) {
        verify(password, DUMMY);
        throw new AuthError('INVALID_CREDENTIALS');
      }
      if (user.lockedUntil > now()) throw new AuthError('LOCKED');
      if (!verify(password, user)) {
        user.failures += 1;
        if (user.failures >= MAX_FAILURES) {
          user.failures = 0;
          user.lockedUntil = now() + LOCK_MS;
        }
        throw new AuthError('INVALID_CREDENTIALS');
      }
      user.failures = 0;
      const token = randomBytes(32).toString('hex');
      const expiresAt = now() + SESSION_MS;
      sessions.set(token, { email: key, expiresAt });
      return { token, expiresAt };
    },
    authenticate(token) {
      const s = sessions.get(token);
      if (!s) return null;
      if (now() >= s.expiresAt) {
        sessions.delete(token);
        return null;
      }
      return { email: s.email };
    },
    logout(token) {
      sessions.delete(token);
    },
  };
}
