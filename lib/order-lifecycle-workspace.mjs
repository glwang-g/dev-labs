import {fileURLToPath} from 'node:url';
import {orderLifecycleLabs} from './curriculum.mjs';
import {createPracticeWorktree} from './practice-worktree.mjs';

export const orderLifecycleStarter=fileURLToPath(new URL('../templates/order-lifecycle/',import.meta.url));
export const orderLifecycleWorkspace=createPracticeWorktree({
 starter:orderLifecycleStarter,files:['lifecycle.mjs','start.mjs','ledger.mjs','.gitignore','README.md'],
 initialMessage:'Initial order lifecycle and audit exercise',labs:orderLifecycleLabs,
 branchPrefix:'devlabs-lifecycle-',editable:'lifecycle.mjs',evidenceName:'devlabs-lifecycle-evidence'
});
