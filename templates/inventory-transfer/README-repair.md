# 重复撤销故障排查

先运行 `node check.cjs` 查看失败，然后修复 `store.cjs`。提交中应包含学员在页面填写的 `repair-regression.json`。提交后，运行 `node check.cjs` 和 `node repair-check.cjs` 复查原回归与新增用例。
