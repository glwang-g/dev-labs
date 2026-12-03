import {fileURLToPath} from 'node:url';
import {orderReconciliationLabs} from './curriculum.mjs';
import {createPracticeWorktree} from './practice-worktree.mjs';

export const orderReconciliationStarter=fileURLToPath(new URL('../templates/order-reconciliation/',import.meta.url));
export const orderReconciliationWorkspace=createPracticeWorktree({
 starter:orderReconciliationStarter,files:['reconciliation.mjs','start.mjs','storage.mjs','.gitignore','README.md'],
 initialMessage:'Initial order reconciliation exercise',labs:orderReconciliationLabs,
 branchPrefix:'devlabs-reconciliation-',editable:'reconciliation.mjs',evidenceName:'devlabs-reconciliation-evidence'
});
