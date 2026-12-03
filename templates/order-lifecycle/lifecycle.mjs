export function changeOrderStatus(current,command){
 // 实现动作校验、版本比较和合法状态流转，成功后返回新状态及一个事件。
 return {status:501,error:'NOT_IMPLEMENTED'};
}

export function rebuildOrderLifecycle(events){
 // 从 pending 逐条验证历史，返回重建出的状态。发现非法或断序事件时抛出错误。
 return {status:'pending',version:0};
}
