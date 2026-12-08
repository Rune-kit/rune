export class AuthError extends Error {
  constructor(code, message = code) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
  }
}

export function createAuth({ now = Date.now } = {}) {
  const _users = new Map();
  return {
    _users,
    register() {
      throw new Error('not implemented');
    },
    login() {
      throw new Error('not implemented');
    },
    authenticate() {
      return null;
    },
    logout() {},
  };
}
