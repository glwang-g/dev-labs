export function createOrderSubmit({read,save}){
 // 在这里实现输入校验、首次写入、重放和冲突处理，让一次写入同时保存订单和回执。
 // 在最后一个 Lab 中，安排并发写入的顺序，并让一次失败后的请求仍然可以继续。
 return async function submit(key,body){
  return {status:501,body:{error:'NOT_IMPLEMENTED'}};
 };
}
