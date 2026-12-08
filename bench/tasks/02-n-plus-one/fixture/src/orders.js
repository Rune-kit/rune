export async function listOrdersWithCustomers(db) {
  const orders = await db.listOrders();
  const result = [];
  for (const order of orders) {
    const customer = await db.getCustomer(order.customerId);
    result.push({ ...order, customer });
  }
  return result;
}
