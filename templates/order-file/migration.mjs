import {issue} from './atomic.mjs';

export function decodeOrderFile(input){
 const orders=JSON.parse(input);
 if(!Array.isArray(orders))throw issue('DATA_SHAPE','Expected the legacy order array');
 return {version:1,orders};
}

export async function preview(_file){
 throw issue('TODO_PREVIEW','Implement a read-only migration preview');
}

export async function migrate(_file,_revision){
 throw issue('TODO_MIGRATE','Implement guarded migration');
}

export async function restore(_file,_backupRevision,_currentRevision){
 throw issue('TODO_RESTORE','Implement guarded recovery');
}
