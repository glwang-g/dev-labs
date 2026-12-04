import {inspectLaunchDelivery,launchEvidenceDirectory} from './order-launch-workspace.mjs';
import {verifyLaunchLab} from './order-launch-verify.mjs';
import {createPracticeEvidence} from './practice-evidence.mjs';

export const {read:launchEvidence,run:runLaunchAssessment,deliver:deliverLaunch}=
 createPracticeEvidence({inspectDelivery:inspectLaunchDelivery,evidenceDirectory:launchEvidenceDirectory},verifyLaunchLab,{track:'order-launch'});
