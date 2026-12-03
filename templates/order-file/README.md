# 订单文件格式迁移

在 `data/orders.json` 放入练习数据。运行 `ORDERS_PORT=0 node start.mjs` 启动订单接口，输出中的端口可用于请求 `GET /orders`。

旧文件直接存放订单数组。新版为 `{version:2,orderIds,byId}`，其中 `orderIds` 保存原始顺序，字符串编号与 `byId` 对应。订单编号可以是非空字符串或安全整数，转成字符串后不能重复。客户为字符串，金额为非负安全整数，状态为 `paid` 或 `cancelled`。

在 `migration.mjs` 实现四个导出。使用 `node start.mjs preview` 获取当前版本、目标版本、记录数和源内容的 SHA-256。预览不写入。用 `node start.mjs migrate 当前摘要` 保存可核对的原文件备份并切换到新版。新版再次迁移时不写入。

用 `node start.mjs restore 当前摘要 备份摘要` 恢复原文件。备份路径为 `data/orders.json.<备份摘要>.bak`。恢复前比较当前文件摘要、备份内容摘要和备份格式。旧文件在一次写入失败时应仍可由 HTTP 读取。可使用已提供的原子写入和互斥原语。
