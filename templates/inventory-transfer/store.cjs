function createInventory(initialStock) {
  const stock = { ...initialStock };
  return {
    reserve(orderId, lines) {
      // TODO: Validate every line before writing stock and the reservation.
      return 409;
    },
    release(orderId) {
      // TODO: Restore each reserved item once.
      return 404;
    },
    snapshot() {
      return { ...stock };
    }
  };
}

module.exports = { createInventory };
