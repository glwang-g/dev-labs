use pi_workshop::pending_after_restart;
use std::{env, fs, path::PathBuf};
fn path(case: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(format!("{case}-{}.log", std::process::id()))
}
#[test]
fn reopens_log_and_keeps_only_pending_calls() {
    let p = path("reopen");
    assert_eq!(pending_after_restart(&p), Ok(vec![]));
    fs::write(&p, "CALL\tb\nCALL\ta\nCALL\tc\nDONE\ta\nDONE\ta\n").unwrap();
    assert_eq!(pending_after_restart(&p).unwrap(), ["b", "c"]);
    fs::write(&p, "CALL\tc\nDONE\tc\n").unwrap();
    assert!(pending_after_restart(&p).unwrap().is_empty());
    fs::remove_file(p).unwrap();
}
#[test]
fn damaged_log_has_diagnostic_line() {
    let p = path("damaged");
    for row in ["DONE\tunknown", "??", "CALL\t", "CALL\tb\textra"] {
        fs::write(&p, format!("CALL\ta\n{row}\n")).unwrap();
        assert!(
            pending_after_restart(&p).unwrap_err().contains('2'),
            "明确指出第 2 行"
        );
    }
    fs::remove_file(p).unwrap();
}
