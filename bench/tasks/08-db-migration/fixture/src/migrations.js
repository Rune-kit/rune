export const migrations = [
  {
    version: 1,
    up(db) {
      db.tables.users = db.tables.users || [];
    },
    down(db) {
      delete db.tables.users;
    },
  },
  {
    version: 2,
    up(db) {
      for (const u of db.tables.users) u.active = u.active ?? true;
    },
    down(db) {
      for (const u of db.tables.users) delete u.active;
    },
  },
];

export function migrate(db, target = migrations.length) {
  while (db.version < target) {
    const m = migrations[db.version];
    m.up(db);
    db.version = m.version;
  }
  while (db.version > target) {
    const m = migrations[db.version - 1];
    m.down(db);
    db.version = m.version - 1;
  }
  return db;
}
