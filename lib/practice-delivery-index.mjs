import {practiceCatalog} from './practice-journey.mjs';
import {publicPracticeEnvironment} from './practice-environment.mjs';

const knownCommit=/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const sourceDigest=/^[a-f0-9]{64}$/;

export function indexPracticeDeliveries(track,records,issues=[]){
 if(!Object.hasOwn(practiceCatalog,track))throw new Error('未知工程练习。');
 const {title,labs}=practiceCatalog[track];
 const lastLab=labs.at(-1).id;
 const receipts=new Map(records.filter(entry=>entry.mode==='assessment').map(entry=>[entry.id,entry]));
 const unreadable=new Map(issues.map(issue=>[issue.id,issue.status]));
 return records.filter(entry=>entry.mode==='delivery'&&knownCommit.test(entry.commit)&&
  entry.id==='delivery-'+entry.commit&&Number.isFinite(Date.parse(entry.at))).map(entry=>{
  const receipt=receipts.get(entry.assessment);
  const receiptIssue=unreadable.get(entry.assessment);
  const environment=publicPracticeEnvironment(receipt?.environment);
  const bound=receipt?.commit===entry.commit&&receipt?.lab===lastLab&&receipt?.passed===true&&
   receipt?.committed===true&&typeof receipt?.revision==='string'&&sourceDigest.test(receipt.revision);
  return {
   id:track+':'+entry.commit,track,title,lab:lastLab,commit:entry.commit,at:entry.at,
   status:bound?'bound':receipt?'receipt-mismatch':receiptIssue?'receipt-unreadable':'receipt-missing',
   ...(receiptIssue?{receiptIssue}:{}),
   assessment:bound?{id:receipt.id,at:receipt.at,revision:receipt.revision,...(environment?{environment}:{})}:null
  };
 });
}

export async function collectPracticeDeliveries(read,{track,query}={}){
 if(track&&!Object.hasOwn(practiceCatalog,track))throw new Error('未知工程练习。');
 const requested=track?[track]:Object.keys(practiceCatalog);
 const results=await Promise.allSettled(requested.map(async id=>{
  const data=await read(id);
  const records=Array.isArray(data)?data:data.records??[];
  const issues=data.issues??[];
  return {entries:indexPracticeDeliveries(id,records,issues),unreadableReceipts:issues.length};
 }));
 const items=[];
 const unavailable=[];
 const incomplete=[];
 const term=query?.trim().toLowerCase();
 for(const [index,result] of results.entries()){
  if(result.status==='rejected'){
   unavailable.push(requested[index]);
   continue;
  }
  if(result.value.unreadableReceipts)incomplete.push({track:requested[index],count:result.value.unreadableReceipts});
  for(const entry of result.value.entries){
   if(!term||[entry.title,entry.commit,entry.lab].some(value=>value.toLowerCase().includes(term)))items.push(entry);
  }
 }
 items.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)||a.id.localeCompare(b.id));
 return {items,unavailable,...(incomplete.length?{incomplete}:{})};
}

export function selectPracticeDelivery(items,identifier){
 const result=items.find(entry=>entry.id===identifier);
 if(!result)throw new Error('找不到这条已登记的工程交付。');
 return result;
}
