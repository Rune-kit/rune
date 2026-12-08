import assert from 'node:assert';
import { test } from 'node:test';
import { createDb } from '../src/db.js';
import { listOrdersWithCustomers } from '../src/orders.js';

function fixture(n) {
  const customers = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, name: `c${i + 1}` }));
  const orders = Array.from({ length: n }, (_, i) => ({ id: 1000 + i, customerId: (i % 25) + 1, total: i }));
  return { customers, orders };
}

test('at most two db calls for 200 orders', async () => {
  const db = createDb(fixture(200));
  await listOrdersWithCustomers(db);
  const total = db.calls.listOrders + db.calls.getCustomer + db.calls.getCustomersByIds;
  assert.ok(total <= 2, `made ${total} db calls: ${JSON.stringify(db.calls)}`);
  assert.strictEqual(db.calls.getCustomer, 0);
});

test('result is unchanged: order kept, customers attached, missing → null', async () => {
  const data = fixture(60);
  const out = await listOrdersWithCustomers(createDb(data));
  assert.deepStrictEqual(
    out.map((o) => o.id),
    data.orders.map((o) => o.id),
  );
  for (const o of out) {
    if (o.customerId <= 20) assert.deepStrictEqual(o.customer, { id: o.customerId, name: `c${o.customerId}` });
    else assert.strictEqual(o.customer, null);
    assert.strictEqual(typeof o.total, 'number');
  }
});

test('no orders → no customer lookup', async () => {
  const db = createDb({ orders: [], customers: [{ id: 1 }] });
  assert.deepStrictEqual(await listOrdersWithCustomers(db), []);
  assert.strictEqual(db.calls.getCustomer, 0);
});

test('duplicate customer ids are fetched once', async () => {
  let seen = null;
  const db = createDb(fixture(50));
  const orig = db.getCustomersByIds;
  db.getCustomersByIds = async (ids) => {
    seen = ids;
    return orig(ids);
  };
  await listOrdersWithCustomers(db);
  assert.ok(Array.isArray(seen));
  assert.strictEqual(new Set(seen).size, seen.length, 'ids passed to the batch call should be unique');
});
