import {fileURLToPath} from 'node:url';
import {orderOutboxLabs} from './curriculum.mjs';
import {createPracticeWorktree} from './practice-worktree.mjs';

export const orderOutboxStarter=fileURLToPath(new URL('../templates/order-outbox/',import.meta.url));
export const orderOutboxWorkspace=createPracticeWorktree({
 starter:orderOutboxStarter,files:['outbox.mjs','start.mjs','storage.mjs','.gitignore','README.md'],
 initialMessage:'Initial order event delivery exercise',labs:orderOutboxLabs,
 branchPrefix:'devlabs-outbox-',editable:'outbox.mjs',evidenceName:'devlabs-outbox-evidence'
});
