import {practiceCatalog} from './practice-journey.mjs';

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
 evidence:{parameters:['仓库根目录'],description:'查看训练、验收、复测和交付记录'}
};

const additional={
 'order-launch':{check:{parameters:['练习目录'],description:'检查启动配置和存储'}},
 'order-api':{baseline:{parameters:['仓库根目录'],description:'记录已有客户端的 HTTP 基线'}}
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
 return {script:track+'.mjs',arguments:[action,...parameters]};
}
