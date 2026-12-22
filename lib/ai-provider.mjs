import {readFile} from 'node:fs/promises';
import {parseEnv} from 'node:util';

const localFile = new URL('../.env.local',import.meta.url);

export async function readAiProvider(file, env=process.env) {
  const contents=await readFile(file??(env.DEVLABS_AI_CONFIG_FILE||localFile),'utf8').catch(error=>{
    if(error.code!=='ENOENT')throw error;
    return '';
  });
  const local=parseEnv(contents);
  const value=name=>env[name]?.trim()||local[name]?.trim();
  const baseUrl=value('AI_BASE_URL'), model=value('AI_MODEL'), key=value('AI_API_KEY');
  if(baseUrl&&model&&key)return {baseUrl,model,key};
  const deepseekKey=value('DEEPSEEK_API_KEY');
  if(deepseekKey)return {baseUrl:'https://api.deepseek.com',model:'deepseek-flash',key:deepseekKey,
    thinking:{type:'disabled'}};
  return null;
}

export async function completeAi(provider,messages,{maxTokens=700,responseFormat,fetcher=fetch}={}) {
  const response=await fetcher(provider.baseUrl.replace(/\/$/,'')+'/chat/completions',{
    method:'POST',
    headers:{authorization:`Bearer ${provider.key}`,'content-type':'application/json'},
    ...(provider.thinking&&{redirect:'error'}),
    signal:AbortSignal.timeout(25000),
    body:JSON.stringify({model:provider.model,max_tokens:maxTokens,messages,
      ...(responseFormat&&{response_format:responseFormat}),
      ...(provider.thinking&&{thinking:provider.thinking})})
  });
  if(!response.ok)throw new Error('AI 服务暂不可用，请使用分级提示');
  const data=await response.json();
  const answer=data.choices?.[0]?.message?.content;
  if(typeof answer!=='string'||!answer.trim())throw new Error('AI 未返回可用提示');
  return answer;
}
