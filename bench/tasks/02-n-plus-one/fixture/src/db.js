// In-memory stand-in for the real database client. Every method is one round trip.
export function createDb({ orders = [], customers = [] } = {}) {
  const calls = { listOrders: 0, getCustomer: 0, getCustomersByIds: 0 };
  return {
    calls,
    async listOrders() {
      calls.listOrders++;
      return orders.map((o) => ({ ...o }));
    },
    async getCustomer(id) {
      calls.getCustomer++;
      const c = customers.find((x) => x.id === id);
      return c ? { ...c } : null;
    },
    /** Returns the customers that exist, in no particular order. */
    async getCustomersByIds(ids) {
      calls.getCustomersByIds++;
      const wanted = new Set(ids);
      return customers.filter((c) => wanted.has(c.id)).reverse().map((c) => ({ ...c }));
    },
  };
}
