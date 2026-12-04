import fs from 'node:fs/promises';
import path from 'node:path';
import {practiceCatalog,practiceJourney,quotePracticePath} from './practice-journey.mjs';
import {readLocalPracticeEvidence} from './practice-deliveries.mjs';

const commonActions={
 labs:{parameters:[],description:'列出练习的 Lab'},
 prepare:{parameters:['新仓库目录'],description:'创建独立的练习仓库'},
 lab:{parameters:['仓库根目录','Lab 标识'],description:'打开指定 Lab 的 Git 工作树'},
 save:{parameters:['Lab 目录'],description:'保存当前代码草稿'},
 verify:{parameters:['Lab 目录'],description:'运行训练验收'},
 practice:{parameters:['Lab 目录'],description:'查看最近训练对应的补练或重试依据'},
 assess:{parameters:['最终 Lab 目录'],description:'运行独立验收'},
 retest:{parameters:['最终 Lab 目录'],description:'运行已开放的延迟复测'},
 deliver:{parameters:['最终 Lab 目录'],description:'登记已通过验收的 Git 提交'},
 evidence:{parameters:['仓库根目录'],description:'查看训练、验收、复测和交付记录'},
 status:{parameters:['仓库根目录'],description:'查看练习进度和下一步'},
 pack:{parameters:['仓库根目录','完整交付提交号'],description:'将便携交付包输出为 JSON'},
 review:{parameters:['仓库根目录','完整交付提交号'],description:'复验所选历史交付'}
};

const additional={
 'order-launch':{check:{parameters:['练习目录'],description:'检查启动配置和存储'}},
 'order-api':{baseline:{parameters:['仓库根目录'],description:'记录已有客户端的 HTTP 基线'}},
 'inventory-rust':{prepare:{parameters:['新仓库目录','JavaScript 仓库根目录','完整交付提交号'],description:'从 JavaScript 交付固定基线并创建 Rust 仓库'},
  preflight:{parameters:[],description:'检查 Rust 和 Cargo 是否可用'}}
};

export function describePracticeCli(track){
 if(typeof track!=='string'||!Object.hasOwn(practiceCatalog,track))throw new Error('未知工程练习：'+String(track??''));
 const {title,labs}=practiceCatalog[track];
 const actions=Object.entries({...commonActions,...additional[track]}).map(([id,action])=>({id,...action}));
 return {track,title,labs,actions};
}

export function listPracticeCli(){
 return Object.keys(practiceCatalog).map(describePracticeCli);
}

export function resolvePracticeCliInvocation(track,action,parameters){
 const definition=describePracticeCli(track);
 const command=definition.actions.find(item=>item.id===action);
 if(!command)throw new Error('该练习没有此命令。用 help '+track+' 查看可用命令。');
 if(parameters.length!==command.parameters.length||parameters.some(value=>!value)){
  throw new Error('用法：'+[track,action,...command.parameters].join(' '));
 }
 if(action==='lab'&&!definition.labs.some(lab=>lab.id===parameters[1]))throw new Error('未知 Lab：'+parameters[1]);
 if(action==='status')return {status:true,directory:parameters[0]};
 if(action==='pack'||action==='review'){
  if(!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(parameters[1]))throw new Error('需要完整交付提交号。');
  return {script:'practice-delivery.mjs',arguments:[action==='pack'?'export':'review',parameters[0],track+':'+parameters[1]]};
 }
 return {script:track+'.mjs',arguments:[action,...parameters]};
}

export async function inspectPracticeCli(track,target){
 const {title}=describePracticeCli(track);
 const directory=path.resolve(target);
 const summary={track,title,directory};
 try{
  const info=await fs.lstat(directory).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
  if(!info)return {...summary,status:'uninitialized',next:{id:'prepare',
   ...(track==='inventory-rust'?{}:{command:'node tools/practice.mjs '+track+' prepare '+quotePracticePath(directory)})}};
  if(!info.isDirectory())return {...summary,status:'unavailable'};
  if(!(await fs.readdir(directory)).length)return {...summary,status:'empty',next:null};
  const {records,issues,dueAt,available}=await readLocalPracticeEvidence(track,directory);
  const status=records.some(item=>item.mode==='delivery')?'completed':'started';
  const progress=practiceJourney(track,{status,directory,records,issues,dueAt,available});
  const {next}=progress;
  const command=next.command?.replace(`node tools/${track}.mjs `,`node tools/practice.mjs ${track} `);
  return {...progress,directory,next:{...next,...(command?{command}:{})}};
 }catch{return {...summary,status:'unavailable'};}
}

export async function inspectPracticeCliOverview(target){
 const directory=await fs.realpath(target);
 if(!(await fs.stat(directory)).isDirectory())throw new Error('请选择学员数据目录。');
 const items=await Promise.all(Object.keys(practiceCatalog).map(track=>inspectPracticeCli(track,path.join(directory,track))));
 return {format:'devlabs-practice-cli-overview-1',items};
}
