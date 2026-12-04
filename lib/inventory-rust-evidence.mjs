import {createPracticeEvidence} from './practice-evidence.mjs';
import {verifyInventoryRust} from './inventory-rust-verify.mjs';
import {inventoryRustWorkspace} from './inventory-rust-workspace.mjs';

export const inventoryRustEvidence=createPracticeEvidence(inventoryRustWorkspace,verifyInventoryRust,{track:'inventory-rust'});
