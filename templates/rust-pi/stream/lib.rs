use std::{
    future::Future,
    sync::atomic::{AtomicBool, Ordering},
};

// next() 异步返回一个文本片段，None 表示正常结束，Err 是提供方错误。
// 已取消时不再请求；等待期间取消则丢弃迟到片段。返回错误 "cancelled"。
pub async fn collect<F, Fut>(mut next: F, cancelled: &AtomicBool) -> Result<String, String>
where
    F: FnMut() -> Fut,
    Fut: Future<Output = Result<Option<String>, String>>,
{
    let mut text = String::new();
    while !cancelled.load(Ordering::SeqCst) {
        match next().await? {
            Some(delta) => text.push_str(&delta),
            None => break,
        }
    }
    Ok(text)
}
