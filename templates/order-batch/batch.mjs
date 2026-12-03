export function previewOrderBatch(ledger,commands){
 // 验证批次中的命令，生成有序的变更和 SHA-256 摘要。
 return {status:501,error:'NOT_IMPLEMENTED'};
}

export function commitOrderBatch(ledger,commands,token){
 // 重新验证预览和当前订单版本。全部成功时，返回含状态及事件的新账本。
 return {status:501,error:'NOT_IMPLEMENTED',ledger};
}
