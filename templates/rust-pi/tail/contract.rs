use pi_workshop::{truncate_tail, TruncationOptions};
fn tail(s: &str, limit: usize) -> pi_workshop::TruncationResult {
    truncate_tail(
        s,
        TruncationOptions {
            max_lines: 2000,
            max_bytes: limit,
        },
    )
}
#[test]
fn oversized_line_before_blank_lines() {
    for (s, expected) in [
        ("top\n一二三END\n\n", "三END\n"),
        ("top\r\n一二三END\r\n\r\n", "END\r\n\r"),
    ] {
        let t = tail(s, 8);
        assert_eq!(t.content, expected);
        assert!(t.last_line_partial);
        assert_eq!(
            (t.total_lines, t.output_lines, t.output_bytes),
            (3, 2, expected.len())
        );
    }
}
#[test]
fn nonblank_tail_and_zero_budget() {
    assert_eq!(tail("超长超长超长\nOK", 6).content, "OK");
    assert_eq!(tail("a\nb", 0).content, "");
    assert_eq!(tail("unchanged\n", 20).content, "unchanged\n");
}
