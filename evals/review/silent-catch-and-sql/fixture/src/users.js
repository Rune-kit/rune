export async function findUser(db, email) {
  try {
    return await db.query(`SELECT * FROM users WHERE email = '${email}'`);
  } catch {
    return null;
  }
}
