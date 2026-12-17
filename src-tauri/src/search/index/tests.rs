use super::*;

fn sample() -> Index {
    let mut ix = Index::new("C:\\");
    let users = ix.add(0, "Users", DIR, 0);
    let me = ix.add(users, "Sam", DIR, 0);
    let docs = ix.add(me, "Documents", DIR, 0);
    ix.add(docs, "Budget 2026.xlsx", 0, 0);
    ix.add(docs, "budget-old.xlsx", HIDDEN, 0);
    ix.add(me, "Notes about budget.txt", CLOUD, 0);
    ix
}

#[test]
fn paths_and_search() {
    let ix = sample();
    let q = Query::new("budget");
    let (hits, total) = ix.search(&q, None, false, 10, &|| false);
    assert_eq!(total, 2);
    assert_eq!(hits[0].path, "C:\\Users\\Sam\\Documents\\Budget 2026.xlsx");
    assert!(hits.iter().any(|h| h.cloud));
    let (hits, total) = ix.search(&q, Some("c:\\users\\sam\\documents\\"), true, 10, &|| false);
    assert_eq!(total, 2);
    assert!(hits.iter().all(|h| h.path.contains("Documents")));
}

#[test]
fn rename_remove_compact_and_save() {
    let mut ix = sample();
    ix.rename(4, 3, "Forecast 2027.xlsx", 0);
    ix.remove(2); // Sam: everything below is gone too
    assert!(ix.path(4).is_none());
    let q = Query::new("forecast");
    assert_eq!(ix.search(&q, None, true, 10, &|| false).1, 0);

    let mut ix = sample();
    ix.remove(5);
    ix.meta = [1, 2, 3, 4];
    let map = ix.compact();
    assert_eq!(map[5], u32::MAX);
    let mut buf = Vec::new();
    ix.save(&mut buf).unwrap();
    let back = Index::load(&mut buf.as_slice()).unwrap();
    assert_eq!(back.len(), ix.len());
    assert_eq!(back.meta, [1, 2, 3, 4]);
    assert_eq!(
        back.path(4).as_deref(),
        Some("C:\\Users\\Sam\\Documents\\Budget 2026.xlsx")
    );
    assert!(Index::load(&mut &b"nope"[..]).is_err());
}
