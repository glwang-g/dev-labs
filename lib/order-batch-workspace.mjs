import {fileURLToPath} from 'node:url';
import {orderBatchLabs} from './curriculum.mjs';
import {createPracticeWorktree} from './practice-worktree.mjs';

export const orderBatchStarter=fileURLToPath(new URL('../templates/order-batch/',import.meta.url));
export const orderBatchShared={
 'ledger.mjs':new URL('../templates/order-lifecycle/ledger.mjs',import.meta.url),
 'order-lifecycle-contract.mjs':new URL('./order-lifecycle-contract.mjs',import.meta.url)
};
export const orderBatchWorkspace=createPracticeWorktree({
 starter:orderBatchStarter,files:['batch.mjs','start.mjs','.gitignore','README.md'],sharedFiles:orderBatchShared,
 initialMessage:'Initial order batch transaction exercise',labs:orderBatchLabs,
 branchPrefix:'devlabs-batch-',editable:'batch.mjs',evidenceName:'devlabs-batch-evidence'
});
