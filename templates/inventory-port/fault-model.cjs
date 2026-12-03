const faults = Object.freeze({
  'partial-reserve': '缺货时已扣减前面的商品',
  'failed-order-lock': '缺货后的编号被锁定',
  'ordered-signature': '请求签名受商品顺序影响',
  'repeat-release': '重复撤销再次恢复库存'
});

function createInventory(initial, fault = null) {
  if (fault !== null && !Object.hasOwn(faults, fault)) throw new Error('未知库存缺陷。');
  const stock = new Map(Object.entries(initial));
  const orders = new Map();
  const failedOrders = new Set();
  const quantity = sku => stock.get(sku) ?? 0;
  const adjust = (lines, direction) => {
    for (const {sku, quantity:count} of lines) stock.set(sku, quantity(sku) + direction * count);
  };
  return {
    reserve(id, lines) {
      if (failedOrders.has(id)) return 409;
      const signatureLines = lines.map(({sku, quantity}) => [sku, quantity]);
      if (fault !== 'ordered-signature') signatureLines.sort(([first], [second]) => first.localeCompare(second));
      const signature = JSON.stringify(signatureLines);
      const previous = orders.get(id);
      if (previous) return !previous.released && previous.signature === signature ? 201 : 409;
      if (fault === 'partial-reserve') {
        for (const line of lines) {
          if (quantity(line.sku) < line.quantity) return 409;
          adjust([line], -1);
        }
      } else {
        if (lines.some(line => quantity(line.sku) < line.quantity)) {
          if (fault === 'failed-order-lock') failedOrders.add(id);
          return 409;
        }
        adjust(lines, -1);
      }
      orders.set(id, {signature, lines, released:false});
      return 201;
    },
    release(id) {
      const order = orders.get(id);
      if (!order) return 404;
      if (!order.released || fault === 'repeat-release') adjust(order.lines, 1);
      order.released = true;
      return 200;
    },
    snapshot() {
      return Object.fromEntries(stock);
    }
  };
}

module.exports = {createInventory, faults};
