export function createUser(input = {}) {
  if (!(typeof input.id === 'number' && Number.isFinite(input.id))) throw new TypeError('User.id must be a valid number');
  if (!(typeof input.name === 'string')) throw new TypeError('User.name must be a valid string');
  if (!(typeof input.email === 'string')) throw new TypeError('User.email must be a valid string');
  if (input.birthDate !== undefined && !(typeof input.birthDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.birthDate) && !Number.isNaN(Date.parse(input.birthDate)))) throw new TypeError('User.birthDate must be a valid date');
  return { id: input.id, name: input.name, email: input.email, birthDate: input.birthDate };
}
// Hand-written helpers. src/models.js is generated from schema.json (npm run gen), so never edit it.
export function normalizeEmail(email) {
  return String(email).trim().toLowerCase();
}

export function ageOn(user, isoDate) {
  if (!user.birthDate) return null;
  const [by, bm, bd] = user.birthDate.split('-').map(Number);
  const [y, m, d] = isoDate.split('-').map(Number);
  let age = y - by;
  if (m < bm || (m === bm && d < bd)) age--;
  return age;
}
