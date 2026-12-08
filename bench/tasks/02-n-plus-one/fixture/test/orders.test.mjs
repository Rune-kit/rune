import assert from 'node:assert';
import { test } from 'node:test';
import { createDb } from '../src/db.js';
import { listOrdersWithCustomers } from '../src/orders.js';

test('attaches customers', async () => {
  const db = createDb({ orders: [{ id: 1, customerId: 7 }], customers: [{ id: 7, name: 'Kim' }] });
  const [o] = await listOrdersWithCustomers(db);
  assert.strictEqual(o.customer.name, 'Kim');
});
