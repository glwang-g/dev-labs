import {fileURLToPath} from 'node:url';
import {orderWriteLabs} from './curriculum.mjs';
import {createPracticeWorktree} from './practice-worktree.mjs';

export const orderWriteStarter=fileURLToPath(new URL('../templates/order-write/',import.meta.url));
export const orderWriteWorkspace=createPracticeWorktree({
 starter:orderWriteStarter,files:['submission.mjs','start.mjs','ledger.mjs','.gitignore','README.md'],
 initialMessage:'Initial order submission and retry exercise',labs:orderWriteLabs,
 branchPrefix:'devlabs-write-',editable:'submission.mjs',evidenceName:'devlabs-write-evidence'
});
