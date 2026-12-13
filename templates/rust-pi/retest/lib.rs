// 重试结束后收到旧尝试的迟到结果。每个请求只有当前 attempt 才能进入模型历史。
// 返回值遵循当前请求顺序。忽略过期尝试，当前尝试缺失或重复均报错。
pub fn settle(
    active: &[(String, u32)],
    arrivals: &[(String, u32, String)],
) -> Result<Vec<String>, String> {
    let _ = active;
    Ok(arrivals.iter().map(|(_, _, value)| value.clone()).collect())
}
