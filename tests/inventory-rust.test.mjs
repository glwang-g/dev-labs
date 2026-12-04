import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {inspectRustToolchain} from '../lib/inventory-rust-verify.mjs';
import {runLocalCommand} from '../lib/local-command.mjs';

const tool=fileURLToPath(new URL('../tools/practice.mjs',import.meta.url));
const jsSource=`
exports.createInventory = initial => {
 const stock={...initial}, orders=new Map();
 return {
  stock, snapshot:()=>({...stock}),
  reserve(id,lines){
   const sorted=[...lines].sort((a,b)=>a.sku.localeCompare(b.sku));
   const previous=orders.get(id);
   if(previous)return !previous.released&&JSON.stringify(previous.lines)===JSON.stringify(sorted)?201:409;
   if(sorted.some(({sku,quantity})=>!Object.hasOwn(stock,sku)||stock[sku]<quantity))return 409;
   for(const {sku,quantity} of sorted)stock[sku]-=quantity;
   orders.set(id,{lines:sorted,released:false});return 201;
  },
  release(id){
   const item=orders.get(id);
   if(!item)return 404;
   if(!item.released)for(const {sku,quantity} of item.lines)stock[sku]+=quantity;
   item.released=true;return 200;
  }
 };
};
`;
const rustSource=`
use std::collections::BTreeMap;
pub type Lines = BTreeMap<String, u64>;
pub type Stock = Lines;
#[derive(Debug, PartialEq, Eq)]
pub enum InventoryError { Conflict, NotFound }
struct Reservation { lines: Lines, released: bool }
pub struct Inventory { stock: Stock, orders: BTreeMap<String, Reservation> }
impl Inventory {
 fn new_reservation(lines: Lines) -> Reservation { Reservation { lines, released: false } }
 pub fn new(stock: Stock) -> Self { Self { stock, orders: BTreeMap::new() } }
 pub fn stock(&self) -> &Stock { &self.stock }
 pub fn reserve(&mut self, order: &str, lines: Lines) -> Result<(), InventoryError> {
  if let Some(record) = self.orders.get(order) {
   return if !record.released && record.lines == lines { Ok(()) } else { Err(InventoryError::Conflict) };
  }
  if lines.iter().any(|(sku, quantity)| self.stock.get(sku).is_none_or(|available| available < quantity)) {
   return Err(InventoryError::Conflict);
  }
  for (sku, quantity) in &lines { *self.stock.get_mut(sku).unwrap() -= quantity; }
  self.orders.insert(order.to_owned(), Self::new_reservation(lines));
  Ok(())
 }
 pub fn release(&mut self, order: &str) -> Result<(), InventoryError> {
  let record = self.orders.get_mut(order).ok_or(InventoryError::NotFound)?;
  if !record.released {
   for (sku, quantity) in &record.lines { *self.stock.get_mut(sku).unwrap() += quantity; }
   record.released = true;
  }
  Ok(())
 }
}
#[cfg(test)]
mod tests {
 use super::*;
 #[test]
 fn failed_reservation_leaves_inventory_unchanged() {
  let initial = Stock::from([("a".into(), 5), ("b".into(), 1)]);
  let mut inventory = Inventory::new(initial.clone());
  assert_eq!(inventory.reserve("r", Lines::from([("a".into(), 2), ("b".into(), 2)])), Err(InventoryError::Conflict));
  assert_eq!(inventory.stock(), &initial);
 }
}
`;

test('Rust migration pins JavaScript Git and verifies separate training, unseen transfer and retention over HTTP',async t=>{
 if((await inspectRustToolchain()).status!=='ready'){t.skip('Optional Rust toolchain unavailable');return;}
 const temporary=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'devlabs-rust-')));
 t.after(()=>fs.rm(temporary,{recursive:true,force:true}));
 const js=path.join(temporary,'js'),repo=path.join(temporary,'rust');
 await fs.mkdir(js);
 const git=(...args)=>runLocalCommand('git',['-c','user.name=DevLabs','-c','user.email=devlabs@localhost',
  '-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null',...args],{cwd:js});
 assert.equal((await git('init','-q')).code,0);
 await fs.writeFile(path.join(js,'store.cjs'),jsSource);
 assert.equal((await git('add','store.cjs')).code,0);
 assert.equal((await git('commit','-qm','Verified JavaScript inventory')).code,0);
 const pinned=(await git('rev-parse','HEAD')).output.trim();
 const cli=async(expected,...args)=>{
  const response=await runLocalCommand(process.execPath,[tool,'inventory-rust',...args],{cwd:temporary,home:os.homedir(),timeout:30000});
  assert.equal(response.code,expected,response.output);
  return JSON.parse(response.output);
 };
 await cli(0,'prepare',repo,js,pinned);
 await fs.writeFile(path.join(js,'store.cjs'),'module.exports = {};');
 const lab1=await cli(0,'lab',repo,'model');
 assert.equal((await cli(1,'verify',lab1.directory)).outcome,'failed');
 const firstCode=path.join(lab1.directory,'inventory.rs');
 const partial=rustSource.replace(
  'if lines.iter().any(|(sku, quantity)| self.stock.get(sku).is_none_or(|available| available < quantity)) {\n   return Err(InventoryError::Conflict);\n  }\n  for (sku, quantity) in &lines { *self.stock.get_mut(sku).unwrap() -= quantity; }',
  'for (sku, quantity) in &lines {\n   let available = self.stock.get_mut(sku).ok_or(InventoryError::Conflict)?;\n   *available = available.checked_sub(*quantity).ok_or(InventoryError::Conflict)?;\n  }');
 assert.notEqual(partial,rustSource);
 await fs.writeFile(firstCode,partial);
 assert.ok((await cli(1,'verify',lab1.directory)).checks.some(check=>check.rule==='inventory-atomic'&&!check.passed));
 await fs.writeFile(firstCode,rustSource);
 assert.equal((await cli(0,'verify',lab1.directory)).baselineCommit,pinned);
 await cli(0,'save',lab1.directory);
 const lab2=await cli(0,'lab',repo,'contract');
 assert.ok((await cli(0,'verify',lab2.directory)).checks.some(check=>check.rule==='inventory-identity'&&check.passed));
 const final=await cli(0,'lab',repo,'transfer');
 const file=path.join(final.directory,'inventory.rs');
 await fs.writeFile(file,'misplaced');
 assert.equal((await cli(1,'verify',final.directory)).diagnostic.reason,'rust-build-failed');
 const flawed=rustSource.replace('if !record.released {','{');
 await fs.writeFile(file,flawed);
 const wrong=await cli(1,'verify',final.directory);
 assert.ok(wrong.checks.some(check=>check.rule==='inventory-release'&&!check.passed));
 await fs.writeFile(file,rustSource);
 const saved=await cli(0,'save',final.directory);
 const assessment=await cli(0,'assess',final.directory);
 assert.equal(assessment.commit,saved.commit);
 assert.ok(assessment.checks.some(check=>check.rule==='inventory-independent'&&check.passed));
 assert.equal((await cli(0,'deliver',final.directory)).assessment,assessment.id);
 const location=path.join(repo,'.git','devlabs-rust-evidence',assessment.id+'.json');
 await fs.writeFile(location,JSON.stringify({...assessment,at:new Date(Date.now()-8*86400000).toISOString()}));
 const retest=await cli(0,'retest',final.directory);
 assert.ok(retest.checks.some(check=>check.rule==='inventory-retention'&&check.passed));
 assert.deepEqual(new Set((await cli(0,'evidence',repo)).records.map(record=>record.mode)),
  new Set(['training','assessment','retention','delivery']));
 assert.equal((await cli(0,'review',repo,saved.commit)).status,'passed');
 const pack=await cli(0,'pack',repo,saved.commit);
 assert.equal(pack.git.editable,'inventory.rs');
 assert.equal(pack.delivery.commit,saved.commit);
 const filePack=path.join(temporary,'portable.json'),restored=path.join(temporary,'restored');
 await fs.writeFile(filePack,JSON.stringify(pack));
 const restore=await runLocalCommand(process.execPath,[tool,'package','restore',filePack,restored],
  {cwd:temporary,home:os.homedir(),timeout:30000});
 assert.equal(restore.code,0,restore.output);
 assert.equal(JSON.parse(restore.output).restored,true);
 assert.equal((await cli(0,'review',restored,saved.commit)).status,'passed');
});
