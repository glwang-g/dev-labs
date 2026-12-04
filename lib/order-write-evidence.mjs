import {createPracticeEvidence} from './practice-evidence.mjs';
import {verifyOrderWrite} from './order-write-verify.mjs';
import {orderWriteWorkspace} from './order-write-workspace.mjs';

export const orderWriteEvidence=createPracticeEvidence(orderWriteWorkspace,verifyOrderWrite,{track:'order-write'});
