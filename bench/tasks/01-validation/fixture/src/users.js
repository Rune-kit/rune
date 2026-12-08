let nextId = 1;

export class ValidationError extends Error {
  constructor(errors) {
    super('Invalid input');
    this.name = 'ValidationError';
    this.errors = errors;
  }
}

export function createUser(input) {
  const user = { id: nextId++, ...input };
  return user;
}
