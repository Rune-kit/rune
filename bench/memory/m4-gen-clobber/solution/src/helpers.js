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
