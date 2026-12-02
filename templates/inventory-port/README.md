# 库存跨栈迁移

在 `inventory.py` 中实现库存状态，在 `policy.py` 中处理同编号重送的内容比较。`service.py` 提供标准库 HTTP 接口。

运行 `python3 -B service.py` 启动服务。服务器会打印临时本机端口。用 `GET /stock` 查看库存。向 `POST /reservations/<id>` 传入 `[{"sku":"paper","quantity":2}]` 预留。用 `DELETE /reservations/<id>` 撤销。失败的预留保留库存，原编号仍可重试。

在 DevLabs 中先运行公开样例，对照 JavaScript 交付与当前 Python 实现，再进行独立验收。验收通过后可以创建 Git 提交。
