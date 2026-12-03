# 订单批量变更

使用 `ORDERS_PORT=0 node start.mjs` 启动，再用输出的端口访问服务。初始有两笔待处理订单 `order-1`、`order-2`。练习在 `batch.mjs` 完成，单笔状态规则可复用 `order-lifecycle-contract.mjs`。

- `GET /orders/order-1` 返回订单的当前状态和事件。
- `POST /batches/preview` 接收 `{commands}`。每条命令恰有 `id`、`action`、`expectedVersion`。每批允许 1 至 12 个不同的订单，按命令顺序验证。成功返回 `{token,changes}`。
- 每条变更含 `id`、`before`、`after` 和 `event`。用 `JSON.stringify(changes)` 的 UTF-8 字节计算 SHA-256，得到十六进制 `token`。
- `POST /batches/commit` 接收 `{commands,token}`。重新检查当前账本和预览摘要，整批通过后才返回新账本交给启动器保存。摘要缺失或格式错误返回 `INVALID_PREVIEW`，有效但不匹配返回 409 和 `PREVIEW_MISMATCH`。
- 单条命令失败应记录从 0 开始的 `index`，已知订单编号随错误返回。重复编号返回 `DUPLICATE_ORDER`；未知编号返回 `ORDER_NOT_FOUND`。
- 用一个先变更批次最后一笔订单的请求制造过期版本，再尝试提交旧预览，检查批次里其他订单的状态和事件。
