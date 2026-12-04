import {createPracticeEvidence} from './practice-evidence.mjs';
import {verifyOrderTrace} from './order-trace-verify.mjs';
import {orderTraceWorkspace} from './order-trace-workspace.mjs';

export const orderTraceEvidence=createPracticeEvidence(orderTraceWorkspace,verifyOrderTrace,{track:'order-trace'});
