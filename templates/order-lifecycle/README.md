# 订单状态流转与审计

使用 `ORDERS_PORT=0 node start.mjs` 启动，按输出端口访问本机服务。默认有两笔待处理订单 `order-1`、`order-2`。

- `GET /orders/order-1` 读取订单的 `status` 和 `version`。
- `POST /orders/order-1/transition` 传入 `{"action":"capture","expectedVersion":0}`。当前版本匹配时才判断是否允许该动作。允许待处理订单支付或取消，以及已支付订单退款。
- 业务函数返回 `{status:200,current,event}`。事件含 `action`、`from`、`to` 和新版本 `version`。错误返回 `{status,error}`，版本冲突及非法状态返回 409 并附带 `current`。不支持的动作或非法版本返回 `INVALID_COMMAND`。
- `GET /orders/order-1/history` 从 `pending` 开始重放事件并与账本状态比较。事件乱序、跳步或错误时应抛出异常。
- 服务将状态和事件存入同一个 `data/orders.json`。试验并行发送两个相同版本的命令，检查成功笔数与事件数。重启后再次核对状态和历史。
