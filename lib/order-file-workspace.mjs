import {fileURLToPath} from 'node:url';
import {orderFileLabs} from './curriculum.mjs';
import {createPracticeWorktree} from './practice-worktree.mjs';

export const orderFileStarter=fileURLToPath(new URL('../templates/order-file/',import.meta.url));
export const orderFileWorkspace=createPracticeWorktree({
 starter:orderFileStarter,files:['migration.mjs','start.mjs','atomic.mjs','.gitignore','README.md'],
 initialMessage:'Initial order file migration exercise',labs:orderFileLabs,
 branchPrefix:'devlabs-file-',editable:'migration.mjs',evidenceName:'devlabs-file-evidence'
});
