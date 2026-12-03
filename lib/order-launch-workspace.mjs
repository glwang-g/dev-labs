import {fileURLToPath} from 'node:url';
import {orderLaunchLabs} from './curriculum.mjs';
import {createPracticeWorktree} from './practice-worktree.mjs';

export const {
 prepare:prepareLaunchRepository,repository:launchRepository,openLab:openLaunchLab,saveDraft:saveLaunchDraft,
 inspectDraft:inspectLaunchDraft,evidenceDirectory:launchEvidenceDirectory,inspectDelivery:inspectLaunchDelivery,
 inspectDeliveredRevision:inspectLaunchRevision,compareDeliveredRevisions:compareLaunchRevisions,
 portableLayout:launchPortableLayout
}=createPracticeWorktree({
 starter:fileURLToPath(new URL('../templates/order-launch/',import.meta.url)),
 files:['config.mjs','start.mjs','store.mjs','.gitignore','README.md'],initialMessage:'Initial order launch exercise',
 labs:orderLaunchLabs,branchPrefix:'devlabs-launch-',editable:'config.mjs',evidenceName:'devlabs-launch-evidence'
});
