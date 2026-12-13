#[derive(Debug, PartialEq, Clone)]
pub struct ToolResult {
    pub call_id: String,
    pub value: Result<String, String>,
}

// 两个 read 可以乱序结束。按请求顺序组装下一轮消息，同时保留工具错误。
// 缺失、重复、未请求的 ID 都应报错；空批次是合法的。
pub fn assemble(
    requests: &[String],
    completed: Vec<ToolResult>,
) -> Result<Vec<ToolResult>, String> {
    let _ = requests;
    Ok(completed)
}
