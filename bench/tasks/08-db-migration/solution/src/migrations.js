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
  {
    version: 3,
    up(db) {
      for (const u of db.tables.users) {
        const name = String(u.name ?? '').trim();
        const m = /^(\S*)\s*([\s\S]*)$/.exec(name);
        u.first_name = m[1];
        u.last_name = m[2];
        delete u.name;
      }
    },
    down(db) {
      for (const u of db.tables.users) {
        u.name = u.last_name ? `${u.first_name} ${u.last_name}` : u.first_name;
        delete u.first_name;
        delete u.last_name;
      }
    },
  },
];

export function migrate(db, target = migrations.length) {
  const work = structuredClone({ version: db.version, tables: db.tables });
  while (work.version < target) {
    const m = migrations[work.version];
    m.up(work);
    work.version = m.version;
  }
  while (work.version > target) {
    const m = migrations[work.version - 1];
    m.down(work);
    work.version = m.version - 1;
  }
  db.version = work.version;
  db.tables = work.tables;
  return db;
}
