import {createPracticeEvidence} from './practice-evidence.mjs';
import {verifyOrderReconciliation} from './order-reconciliation-verify.mjs';
import {orderReconciliationWorkspace} from './order-reconciliation-workspace.mjs';

export const orderReconciliationEvidence=createPracticeEvidence(orderReconciliationWorkspace,verifyOrderReconciliation,{track:'order-reconciliation'});
