export async function listOrdersWithCustomers(db) {
  const orders = await db.listOrders();
  if (orders.length === 0) return [];
  const ids = [...new Set(orders.map((o) => o.customerId))];
  const customers = await db.getCustomersByIds(ids);
  const byId = new Map(customers.map((c) => [c.id, c]));
  return orders.map((order) => ({ ...order, customer: byId.get(order.customerId) ?? null }));
}
