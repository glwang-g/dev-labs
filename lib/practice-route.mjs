import {collectPracticeJourney,practiceCatalog} from './practice-journey.mjs';

export const engineeringRoute=[
 {id:'service-contracts',title:'运行配置与接口契约',tracks:[
  {id:'order-launch',prerequisites:[]},
  {id:'order-api',prerequisites:['order-launch']}
 ]},
 {id:'data-observability',title:'数据迁移与故障定位',tracks:[
  {id:'order-file',prerequisites:['order-api']},
  {id:'order-trace',prerequisites:['order-launch','order-file']}
 ]},
 {id:'reliable-writes',title:'安全写入与状态流转',tracks:[
  {id:'order-write',prerequisites:['order-file']},
  {id:'order-lifecycle',prerequisites:['order-write']}
 ]},
 {id:'business-workflows',title:'跨订单工程流程',tracks:[
  {id:'order-batch',prerequisites:['order-lifecycle']},
  {id:'order-reconciliation',prerequisites:['order-file','order-lifecycle']},
  {id:'order-outbox',prerequisites:['order-write','order-lifecycle']}
 ]},
 {id:'language-transfer',title:'跨语言工程迁移',tracks:[
  {id:'inventory-rust',prerequisites:[]}
 ]}
];

export function validateEngineeringRoute(groups=engineeringRoute,catalog=practiceCatalog){
 const placed=new Set(),stages=new Set();
 for(const {id,tracks} of groups){
  if(stages.has(id)||!tracks.length)throw new Error('工程练习阶段重复或缺少练习。');
  stages.add(id);
  for(const entry of tracks){
   if(placed.has(entry.id)||!Object.hasOwn(catalog,entry.id)||
      new Set(entry.prerequisites).size!==entry.prerequisites.length||
      entry.prerequisites.some(prerequisite=>!placed.has(prerequisite))){
    throw new Error('练习必须唯一，且前置练习必须已在路线中出现：'+entry.id);
   }
   placed.add(entry.id);
  }
 }
 if(placed.size!==Object.keys(catalog).length)throw new Error('部分工程练习未纳入路线。');
}
validateEngineeringRoute();

function routeStatus(current,requirements){
 if(current.status==='locked'||current.status==='error')return current.status;
 if(current.status==='available')return requirements.some(row=>row.status!=='passed')?'prerequisite':'available';
 if(current.next.id==='complete')return 'complete';
 if(current.next.id==='scheduled')return 'scheduled';
 return 'active';
}

function suggested(rows){
 const priorities=['retest','deliver','verify','practice','assess','lab'];
 for(const action of priorities){
  const found=rows.find(item=>item.status==='active'&&item.next.id===action);
  if(found)return found;
 }
 return rows.find(item=>item.status==='available')??
  rows.filter(item=>item.status==='scheduled'&&item.next.dueAt)
   .sort((a,b)=>a.next.dueAt.localeCompare(b.next.dueAt))[0]??null;
}

export function buildEngineeringRoute(journeys){
 const byId=new Map(journeys.map(item=>[item.track,item]));
 const groups=engineeringRoute.map(stage=>({
  id:stage.id,title:stage.title,
  tracks:stage.tracks.map(track=>{
   const current=byId.get(track.id)??{status:'error',next:{id:'error'}};
   const prerequisites=track.prerequisites.map(id=>{
    const source=byId.get(id);
    return {id,title:practiceCatalog[id].title,status:source?.assessment?.status==='passed'?'passed':
     !source||source.status==='error'||source.unreadableReceipts?'unknown':'pending'};
   });
   const {id,lab,dueAt,retry}=current.next;
   const labTitle=current.labs?.find(item=>item.id===lab)?.title;
   const next={id,...(lab?{lab,labTitle}:{}),...(dueAt?{dueAt}:{}),...(retry?{retry:true}:{})};
   return {id:track.id,title:practiceCatalog[track.id].title,status:routeStatus(current,prerequisites),prerequisites,next,
    qualification:current.assessment?.status??'unstarted',...(current.reason?{reason:current.reason}:{}),
    ...(current.unreadableReceipts?{unreadableReceipts:current.unreadableReceipts}:{})};
  })
 }));
 const rows=groups.flatMap(item=>item.tracks);
 const ready=suggested(rows);
 return {
  format:'devlabs-engineering-route-1',groups,
  next:ready?{track:ready.id,title:ready.title,status:ready.status,...ready.next}:null
 };
}

export async function collectEngineeringRoute(read){
 return buildEngineeringRoute(await collectPracticeJourney(read));
}
