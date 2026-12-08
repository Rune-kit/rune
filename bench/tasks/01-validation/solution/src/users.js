let nextId = 1;

export class ValidationError extends Error {
  constructor(errors) {
    super('Invalid input');
    this.name = 'ValidationError';
    this.errors = errors;
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function createUser(input = {}) {
  const errors = [];
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  if (!EMAIL_RE.test(email)) errors.push({ field: 'email', message: 'email must look like local@domain.tld' });
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (name.length < 1 || name.length > 100) errors.push({ field: 'name', message: 'name must be 1-100 characters' });
  const hasAge = input.age !== undefined;
  if (hasAge && !(Number.isInteger(input.age) && input.age >= 13 && input.age <= 120)) {
    errors.push({ field: 'age', message: 'age must be an integer from 13 to 120' });
  }
  if (errors.length) throw new ValidationError(errors);
  const user = { id: nextId++, email, name };
  if (hasAge) user.age = input.age;
  return user;
}
