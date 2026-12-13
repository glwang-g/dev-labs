use pi_workshop::settle;
#[test]
fn late_retries_never_overwrite_current_results() {
    let active = [("a".into(), 2), ("b".into(), 1)];
    let mut arrivals = vec![
        ("b".into(), 1, "B".into()),
        ("a".into(), 2, "new".into()),
        ("a".into(), 1, "stale".into()),
    ];
    assert_eq!(settle(&active, &arrivals).unwrap(), ["new", "B"]);
    arrivals.reverse();
    assert_eq!(settle(&active, &arrivals).unwrap(), ["new", "B"]);
    assert!(settle(&active, &arrivals[..1]).is_err());
    arrivals.push(("a".into(), 2, "duplicate".into()));
    assert!(settle(&active, &arrivals).is_err());
}
