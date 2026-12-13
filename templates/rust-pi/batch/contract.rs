use pi_workshop::{assemble, ToolResult};
fn ids() -> [String; 2] {
    ["ok", "absent"].map(|s| format!("{}-{s}", std::process::id()))
}
fn result(id: &str, value: Result<&str, &str>) -> ToolResult {
    ToolResult {
        call_id: id.into(),
        value: value.map(str::to_owned).map_err(str::to_owned),
    }
}
#[test]
fn reversed_completions_preserve_identity_and_error() {
    let keys = ids();
    let good = result(&keys[0], Ok("note contents"));
    let bad = result(&keys[1], Err("not found"));
    assert_eq!(
        assemble(&keys, vec![bad.clone(), good.clone()]).unwrap(),
        vec![good, bad]
    );
}
#[test]
fn partial_or_ambiguous_batches_fail() {
    let keys = ids();
    let a = result(&keys[0], Ok("a"));
    let b = result(&keys[1], Ok("b"));
    assert!(assemble(&keys, vec![a.clone()]).is_err());
    assert!(assemble(&keys, vec![a.clone(), a.clone()]).is_err());
    assert!(assemble(
        &keys,
        vec![a.clone(), b.clone(), result("unknown", Ok("x"))]
    )
    .is_err());
    assert!(assemble(&[keys[0].clone(), keys[0].clone()], vec![a.clone(), a]).is_err());
    assert_eq!(assemble(&[], vec![]), Ok(vec![]));
}
