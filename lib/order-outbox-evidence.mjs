import {createPracticeEvidence} from './practice-evidence.mjs';
import {verifyOrderOutbox} from './order-outbox-verify.mjs';
import {orderOutboxWorkspace} from './order-outbox-workspace.mjs';

export const orderOutboxEvidence=createPracticeEvidence(orderOutboxWorkspace,verifyOrderOutbox,{track:'order-outbox'});
