import {practiceCatalog} from './practice-journey.mjs';

const knownCommit=/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const sourceDigest=/^[a-f0-9]{64}$/;

export function indexPracticeDeliveries(track,records){
 if(!Object.hasOwn(practiceCatalog,track))throw new Error('未知工程练习。');
 const {title,labs}=practiceCatalog[track];
 const lastLab=labs.at(-1).id;
 const receipts=new Map(records.filter(entry=>entry.mode==='assessment').map(entry=>[entry.id,entry]));
 return records.filter(entry=>entry.mode==='delivery'&&knownCommit.test(entry.commit)&&
  entry.id==='delivery-'+entry.commit&&Number.isFinite(Date.parse(entry.at))).map(entry=>{
  const receipt=receipts.get(entry.assessment);
  const bound=receipt?.commit===entry.commit&&receipt?.lab===lastLab&&receipt?.passed===true&&
   receipt?.committed===true&&typeof receipt?.revision==='string'&&sourceDigest.test(receipt.revision);
  return {
   id:track+':'+entry.commit,track,title,lab:lastLab,commit:entry.commit,at:entry.at,
   status:bound?'bound':receipt?'receipt-mismatch':'receipt-missing',
   assessment:bound?{id:receipt.id,at:receipt.at,revision:receipt.revision}:null
  };
 });
}

export async function collectPracticeDeliveries(read,{track,query}={}){
 if(track&&!Object.hasOwn(practiceCatalog,track))throw new Error('未知工程练习。');
 const requested=track?[track]:Object.keys(practiceCatalog);
 const results=await Promise.allSettled(requested.map(async id=>indexPracticeDeliveries(id,await read(id))));
 const items=[];
 const unavailable=[];
 const term=query?.trim().toLowerCase();
 for(const [index,result] of results.entries()){
  if(result.status==='rejected'){
   unavailable.push(requested[index]);
   continue;
  }
  for(const entry of result.value){
   if(!term||[entry.title,entry.commit,entry.lab].some(value=>value.toLowerCase().includes(term)))items.push(entry);
  }
 }
 items.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)||a.id.localeCompare(b.id));
 return {items,unavailable};
}

export function selectPracticeDelivery(items,identifier){
 const result=items.find(entry=>entry.id===identifier);
 if(!result)throw new Error('找不到这条已登记的工程交付。');
 return result;
}
