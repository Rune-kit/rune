export function createUser(input = {}) {
  if (!(typeof input.id === 'number' && Number.isFinite(input.id))) throw new TypeError('User.id must be a valid number');
  if (!(typeof input.name === 'string')) throw new TypeError('User.name must be a valid string');
  return { id: input.id, name: input.name };
}
