# 订单事件投递与去重

建议先做订单安全重试和状态流转练习，熟悉稳定请求编号、版本和本地持久化。此练习使用两个真实的回环 HTTP 监听器。只编辑 `outbox.mjs`。启动器托管 HTTP、故障注入和文件的原子替换。

1. **事件身份与重复消费（identity）**。事件包含 `id`、`orderId`、`orderVersion` 和 `kind`。两个编号由字母、数字、点、下划线或连字符组成，长度 1 至 60。版本必须为正安全整数。事件类型为 `order.paid`、`order.cancelled` 或 `order.refunded`。新事件返回 201，完全相同的重放返回 200，编号与内容冲突返回 409。发送方还拒绝同订单向后或相同的版本。无效输入返回 400。
2. **按订单投递与退避重试（dispatch）**。队列形状为 `{version:1,items:[]}`，每项包含 `event`、`attempts`、`nextAt` 和 `deliveredAt`。新事件从 0 次、0 时点可用，且未交付。每次只尝试一个到期事件，同一订单的后续版本需等待之前版本交付，其他订单可以前进。失败按 1、2、4 秒倍增，最多 60 秒。用自己设计的时点和另一订单验证。
3. **重启恢复与 Git 交付（recover）**。设计一个反例，区分接收方已保存、发送方已确认这两个状态。保留 `data/` 并重启，用 HTTP 返回和落盘文件验证你的判断。完成后保存本 Lab，再运行独立验收及交付。

发送方的 `enqueueOrderEvent` 返回 `{status,event,replayed,outbox}`，错误时以 `error` 代替 `event` 与 `replayed`。接收方的 `acceptOrderEvent` 返回 `{status,replayed,receipts}` 或 `{status,error,receipts}`，为每个事件编号保存一条规范化回执。无需写入时返回传入的队列或回执数组。

`dispatchOrderEvent(outbox,now,send)` 接收当前毫秒时点和发送函数。`send(event)` 返回 `{status,eventId}` 或 `null`。只有收到匹配事件的 200 或 201 回执才记录交付。返回 `{status:200,eventId,outcome,outbox}`，其中 `outcome` 可为 `delivered`、`retry` 或 `idle`。空闲时 `eventId` 为 `null`。

在 Lab 工作树内运行 `node start.mjs`，默认端口为 4318，可用 `ORDERS_PORT=0` 选择空闲端口。用 JSON 请求提交事件或推进一次时钟。

```sh
curl -sS http://127.0.0.1:4318/outbox -H 'Content-Type: application/json' \
  -d '{"id":"pay-1","orderId":"order-A","orderVersion":1,"kind":"order.paid"}'
curl -sS http://127.0.0.1:4318/outbox/dispatch -H 'Content-Type: application/json' \
  -d '{"now":100,"fault":"reject"}'
curl -sS http://127.0.0.1:4318/outbox
curl -sS http://127.0.0.1:4318/receipts
```

`fault` 可省略。`reject` 在持久化前拒收，`mismatch` 返回错误的回执编号，`disconnect` 在持久化后关闭连接。重启时同一工作树读回 `data/outbox.json` 和 `data/receipts.json`。独立验收提供未公开的操作组合，七天复测检查再度退避及同订单顺序。
