import {createPracticeEvidence} from './practice-evidence.mjs';
import {verifyOrderApi} from './order-api-verify.mjs';
import {orderApiWorkspace} from './order-api-workspace.mjs';

export const orderApiEvidence=createPracticeEvidence(orderApiWorkspace,verifyOrderApi,{track:'order-api'});
