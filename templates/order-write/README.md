# 订单写入与安全重试

使用 `ORDERS_PORT=0 node start.mjs` 启动，使用输出的实际端口请求服务。

- `GET /orders` 返回 `{orders: [...]}`。每笔订单含 `id`、`customer` 和 `amount`。
- `POST /orders` 要求 `Idempotency-Key` 和含 `customer`、`amount` 两个字段的 JSON。首次成功返回 201，含订单及 `Idempotency-Replayed: false`。
- 键允许 1 至 80 个 ASCII 字母、数字、点、下划线和连字符。客户名去除首尾空白后为 1 至 100 个字符，金额为非负安全整数。分别用 `INVALID_KEY` 和 `INVALID_ORDER` 报告输入错误。
- 同键同内容返回原订单和 `Idempotency-Replayed: true`。同键不同内容返回 409 和 `KEY_CONFLICT`。
- `submission.mjs` 使用 `read` 读取账本，使用 `save(ledger)` 原子保存整份账本。账本为 `{version: 1, orders: [], receipts: []}`。回执含请求 `key` 和订单下标 `index`，订单编号从 `order-1` 开始。
- 用不同键及重复键发起并行请求，并在服务重启及一次写入失败后重新试验。每个订单与对应回执应一同保存。
