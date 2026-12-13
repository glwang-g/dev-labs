use pi_workshop::collect;
use std::{
    future::{poll_fn, ready, Future},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    task::{Context, Poll, Wake, Waker},
};
struct Noop;
impl Wake for Noop {
    fn wake(self: Arc<Self>) {}
}
fn poll<F: Future>(mut f: std::pin::Pin<&mut F>) -> Poll<F::Output> {
    let waker = Waker::from(Arc::new(Noop));
    f.as_mut().poll(&mut Context::from_waker(&waker))
}
#[test]
fn completion_and_provider_error() {
    let cancel = AtomicBool::new(false);
    let mut parts = [Ok(Some("东".into())), Ok(Some("西".into())), Ok(None)].into_iter();
    let mut run = Box::pin(collect(|| ready(parts.next().unwrap()), &cancel));
    assert_eq!(poll(run.as_mut()), Poll::Ready(Ok("东西".into())));
    let mut failed = Box::pin(collect(|| ready(Err("disconnected".into())), &cancel));
    assert_eq!(
        poll(failed.as_mut()),
        Poll::Ready(Err("disconnected".into()))
    );
}
#[test]
fn cancellation_before_and_during_wait() {
    let cancel = AtomicBool::new(true);
    let mut pre = Box::pin(collect(
        || -> std::future::Ready<_> { panic!("不应再次请求") },
        &cancel,
    ));
    assert_eq!(poll(pre.as_mut()), Poll::Ready(Err("cancelled".into())));
    cancel.store(false, Ordering::SeqCst);
    let mut requested = 0;
    let mut run = Box::pin(collect(
        || {
            requested += 1;
            assert_eq!(requested, 1);
            let mut waited = false;
            poll_fn(move |cx| {
                if waited {
                    Poll::Ready(Ok(Some("late".into())))
                } else {
                    waited = true;
                    cx.waker().wake_by_ref();
                    Poll::Pending
                }
            })
        },
        &cancel,
    ));
    assert_eq!(poll(run.as_mut()), Poll::Pending);
    cancel.store(true, Ordering::SeqCst);
    assert_eq!(poll(run.as_mut()), Poll::Ready(Err("cancelled".into())));
}
