import {randomUUID} from 'node:crypto';
import {practiceCatalog} from './practice-journey.mjs';

const commit=/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const completed=new Set(['passed','failed','unavailable']);
export const practiceReviewBatchFormat='devlabs-practice-review-batch-1';

export function createPracticeReviewBatch(deliveryIds,{clock=Date.now,identifier=randomUUID}={}){
 if(!Array.isArray(deliveryIds)||!deliveryIds.length||deliveryIds.length>8||
    new Set(deliveryIds).size!==deliveryIds.length){
  throw new Error('请选择 1 至 8 条不同的交付。');
 }
 const id=identifier();
 const items=deliveryIds.map(deliveryId=>{
  if(typeof deliveryId!=='string')throw new Error('无效的工程交付标识。');
  const [track,hash,...extra]=deliveryId.split(':');
  if(extra.length||!Object.hasOwn(practiceCatalog,track)||!commit.test(hash??'')){
   throw new Error('无效的工程交付标识。');
  }
  return {deliveryId,track,commit:hash,reviewId:identifier(),result:null};
 });
 return {format:practiceReviewBatchFormat,id,createdAt:new Date(clock()).toISOString(),items};
}

export function nextPracticeBatchItem(batch){
 return batch.items.find(item=>!item.result)??null;
}

export function savePracticeBatchResult(batch,review){
 const current=batch.items.find(item=>item.reviewId===review?.id);
 if(!current||current.deliveryId!==review.deliveryId||current.commit!==review.commit||
    !completed.has(review.status)||typeof review.at!=='string'||!Number.isFinite(Date.parse(review.at))){
  throw new Error('复验回执与批次条目不一致。');
 }
 const result={status:review.status,at:review.at};
 if(current.result){
  if(current.result.status===result.status&&current.result.at===result.at)return batch;
  throw new Error('批次条目已有不同的复验结果。');
 }
 if(current!==nextPracticeBatchItem(batch))throw new Error('请按批次顺序处理下一条交付。');
 return {...batch,items:batch.items.map(item=>item===current?{...item,result}:item)};
}

export function summarizePracticeReviewBatch(batch){
 const totals={pending:0,passed:0,failed:0,unavailable:0};
 for(const item of batch.items)totals[item.result?.status??'pending']++;
 return {id:batch.id,createdAt:batch.createdAt,totals,next:nextPracticeBatchItem(batch)?.deliveryId??null};
}
