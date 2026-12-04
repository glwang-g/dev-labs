use std::collections::BTreeMap;

pub type Lines = BTreeMap<String, u64>;
pub type Stock = BTreeMap<String, u64>;

#[derive(Debug, PartialEq, Eq)]
pub enum InventoryError {
    Conflict,
    NotFound,
}

pub struct Inventory {
    stock: Stock,
}

impl Inventory {
    pub fn new(stock: Stock) -> Self {
        Self { stock }
    }

    pub fn reserve(&mut self, _order: &str, _lines: Lines) -> Result<(), InventoryError> {
        // Validate the entire reservation before subtracting any stock.
        Err(InventoryError::Conflict)
    }

    pub fn release(&mut self, _order: &str) -> Result<(), InventoryError> {
        // Record whether a reservation has already been released.
        Err(InventoryError::NotFound)
    }

    pub fn stock(&self) -> &Stock {
        &self.stock
    }
}
