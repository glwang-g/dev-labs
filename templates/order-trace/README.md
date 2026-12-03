# 订单服务请求诊断

将练习订单保存到 `data/orders.json`，用 `ORDERS_PORT=0 node start.mjs` 启动，从输出读取实际回环端口。用 `GET /orders` 和 `GET /summary` 验证业务行为。每个响应的 `X-Request-Id` 是服务端新生成的标识。

在 `diagnostics.mjs` 完成三个 Lab。每条请求事件仅包含 `id`、`at`、`route`、`method`、`status`、`durationMs`、`outcome`。路由固定为 `/health`、`/ready`、`/orders`、`/summary` 或 `unmatched`。方法固定为 GET、POST、HEAD 或 other。耗时是非负整数毫秒。错误分类为 ok、client、storage、internal，存储错误包括文件缺失、读取失败、JSON 损坏和订单记录无效。事件不保存查询参数、请求和响应正文或业务字段。

`/health` 始终报告进程存活。只有可读取且格式有效的订单文件才能让 `/ready` 返回 200 和 `{status:"ready"}`。存储未就绪时返回 503 和 `{status:"not-ready"}`，日志仍记录存储分类。修好文件后应恢复就绪。

日志保留最近 20 条，按接收完成的顺序存放。用 `node start.mjs logs` 读取当前记录，用 `node start.mjs trace 请求标识` 查找单条事件。不存在或已淘汰的标识返回 null。
