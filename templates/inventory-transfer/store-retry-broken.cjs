function createInventory(initial) {
  const stock = { ...initial };
  const reservations = new Map();
  return {
    reserve(id, lines) {
      const signature = JSON.stringify(lines.map(({ sku, quantity }) => [sku, quantity]).sort());
      const existing = reservations.get(id);
      if (existing) return !existing.released && existing.signature === signature ? 201 : 409;
      if (lines.some(({ sku, quantity }) => !Object.hasOwn(stock, sku) || stock[sku] < quantity)) {
        reservations.set(id, { lines: [], signature, released: true });
        return 409;
      }
      for (const { sku, quantity } of lines) stock[sku] -= quantity;
      reservations.set(id, { lines, signature, released: false });
      return 201;
    },
    release(id) {
      const reservation = reservations.get(id);
      if (!reservation) return 404;
      if (!reservation.released) {
        for (const { sku, quantity } of reservation.lines) stock[sku] += quantity;
        reservation.released = true;
      }
      return 200;
    },
    snapshot() {
      return { ...stock };
    }
  };
}

module.exports = { createInventory };
