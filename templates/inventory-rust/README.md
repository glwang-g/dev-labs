# Rust 库存迁移

先完成 JavaScript 网页库存复测，再用其 Git 交付作为基线。学员编辑 inventory.rs，支持文件由平台维护。

1. model：用结构体保存库存，用 Result 区分成功和业务错误。确认全部商品都足够后再扣减。
2. contract：记录订单编号和商品明细。换序重发仍返回成功，修改数量或使用已撤销的编号会产生冲突。
3. transfer：撤销只恢复一次。未知编号返回 404。在 inventory.rs 的 #[cfg(test)] 模块提交至少一个自建回归测试。

在 Lab 工作树中运行 `cargo build --locked --offline` 和 `cargo test --locked --offline`。用 `ORDERS_PORT=0 node start.mjs` 启动，按输出端口访问。GET /stock 读取库存，POST /reservations/编号 接收带 sku 和 quantity 的明细数组，DELETE 同一路径撤销。使用 /reference 前缀请求固定的 JavaScript 基线，从相同初始库存对照。

需要 Rust 和 Cargo 1.85 或以上。Cargo 项目没有第三方 crate。平台验收使用临时目录、固定的支持文件和真实回环 HTTP。
