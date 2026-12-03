import {fileURLToPath} from 'node:url';
import {orderApiLabs} from './curriculum.mjs';
import {createPracticeWorktree} from './practice-worktree.mjs';

export const orderApiStarter=fileURLToPath(new URL('../templates/order-api/',import.meta.url));
export const orderApiWorkspace=createPracticeWorktree({
 starter:orderApiStarter,files:['app.mjs','start.mjs','.gitignore','README.md'],
 initialMessage:'Initial order API compatibility exercise',labs:orderApiLabs,
 branchPrefix:'devlabs-api-',editable:'app.mjs',evidenceName:'devlabs-api-evidence'
});
