import {createPracticeEvidence} from './practice-evidence.mjs';
import {verifyOrderLifecycle} from './order-lifecycle-verify.mjs';
import {orderLifecycleWorkspace} from './order-lifecycle-workspace.mjs';

export const orderLifecycleEvidence=createPracticeEvidence(orderLifecycleWorkspace,verifyOrderLifecycle,{track:'order-lifecycle'});
