use std::path::Path;

// 会话文件每行是 CALL<TAB>id 或 DONE<TAB>id。返回尚未完成的调用，按首次调用顺序。
// 重复 DONE 幂等。损坏记录、空 ID、从未发出的 DONE 返回含行号的错误；文件不存在视为空会话。
pub fn pending_after_restart(file: &Path) -> Result<Vec<String>, String> {
    let _ = file;
    Ok(vec![])
}
