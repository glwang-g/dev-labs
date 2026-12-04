import {createPracticeEvidence} from './practice-evidence.mjs';
import {verifyOrderFile} from './order-file-verify.mjs';
import {orderFileWorkspace} from './order-file-workspace.mjs';

export const orderFileEvidence=createPracticeEvidence(orderFileWorkspace,verifyOrderFile,{track:'order-file'});
