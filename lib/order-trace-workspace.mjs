import {fileURLToPath} from 'node:url';
import {orderTraceLabs} from './curriculum.mjs';
import {createPracticeWorktree} from './practice-worktree.mjs';

export const orderTraceStarter=fileURLToPath(new URL('../templates/order-trace/',import.meta.url));
export const orderTraceWorkspace=createPracticeWorktree({
 starter:orderTraceStarter,files:['diagnostics.mjs','start.mjs','journal.mjs','.gitignore','README.md'],
 initialMessage:'Initial order service diagnostics exercise',labs:orderTraceLabs,
 branchPrefix:'devlabs-trace-',editable:'diagnostics.mjs',evidenceName:'devlabs-trace-evidence'
});
