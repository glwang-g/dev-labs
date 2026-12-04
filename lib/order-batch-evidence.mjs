import {createPracticeEvidence} from './practice-evidence.mjs';
import {verifyOrderBatch} from './order-batch-verify.mjs';
import {orderBatchWorkspace} from './order-batch-workspace.mjs';

export const orderBatchEvidence=createPracticeEvidence(orderBatchWorkspace,verifyOrderBatch,{track:'order-batch'});
