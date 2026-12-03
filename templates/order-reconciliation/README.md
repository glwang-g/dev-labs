# 订单对账快照

使用 `ORDERS_PORT=0 node start.mjs` 启动，向输出的本机端口请求服务。

- `data/orders.json` 和 `data/payments.json` 为双输入，格式分别是 `{version:1,orders:[{id,amount,status}]}` 和 `{version:1,payments:[{id,orderId,amount}]}`。缺少任意一份时，该份使用随练习附带的演示样本。
- 标识最多 60 个 ASCII 字母、数字、点、下划线和连字符。金额为非负安全整数，单位为分。订单支持 pending、paid、cancelled、refunded，只有 paid 预期有一笔结算。两侧各不超过 2000 行，同一输入内重复标识须报错。
- 差异按订单号排序。付款找不到订单为 missing-order，未结算状态有付款为 unexpected-payment，已支付订单缺少付款为 missing-payment，有多笔付款为 multiple-payments，单笔金额不同为 amount-mismatch。
- 报告使用 `{version:1,inputs,totals,differences}`。摘要是各侧按标识排序、只保留定义字段的数组 JSON 的 SHA-256。金额用字符串保存十进制整数，`totals` 含 `expected`、`actual` 和 `difference`。差异含 `orderId`、`kind`、`orderStatus`、`expected`、`actual` 和排序后的 `paymentIds`。
- 使用 `GET /reconciliation/preview` 预览；`POST /reconciliation/report` 保存报告；`GET /reconciliation/latest` 回读。保存的报告含原始文件的摘要 `source`。实现 `reportFreshness` 区分摘要相同、变化、输入不可用，分别返回 current、stale、unavailable。损坏快照应保留上次报告。
