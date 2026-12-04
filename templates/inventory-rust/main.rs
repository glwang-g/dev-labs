use inventory_rust::{Inventory, InventoryError, Lines};
use std::io::{self, BufRead, Write};

fn lines(fields: &[&str]) -> Option<Lines> {
    fields.iter().map(|field| {
        let (sku, quantity) = field.split_once(':')?;
        Some((sku.to_owned(), quantity.parse().ok()?))
    }).collect()
}

fn status(result: Result<(), InventoryError>, success: u16) -> String {
    match result {
        Ok(()) => success,
        Err(InventoryError::Conflict) => 409,
        Err(InventoryError::NotFound) => 404,
    }.to_string()
}

fn main() -> io::Result<()> {
    let stdin = io::stdin();
    let mut stdout = io::stdout().lock();
    let mut inventory = Inventory::new(Lines::new());
    for line in stdin.lock().lines() {
        let line = line?;
        let fields: Vec<&str> = line.split_whitespace().collect();
        let reply = match fields.as_slice() {
            ["INIT", fields @ ..] => match lines(fields) {
                Some(stock) => { inventory = Inventory::new(stock); "200".into() }
                None => "400".into(),
            },
            ["RESERVE", order, fields @ ..] => match lines(fields) {
                Some(items) => status(inventory.reserve(order, items), 201),
                None => "400".into(),
            },
            ["RELEASE", order] => status(inventory.release(order), 200),
            ["STOCK"] => inventory.stock().iter()
                .map(|(sku, quantity)| format!("{sku}:{quantity}")).collect::<Vec<_>>().join(" "),
            _ => "400".into(),
        };
        writeln!(stdout, "{reply}")?;
        stdout.flush()?;
    }
    Ok(())
}
