// Optional server-side adapter. Never load keys from files or reuse OpenAI credentials for a custom host.
export async function secondOpinion(prompt,config=process.env,send=fetch){
  const provider=config.RUNPARITY_PROVIDER||'local';
  if(provider==='local')return '';
  if(!['openai','compatible'].includes(provider))throw Error('Unknown provider');
  const custom=provider==='compatible';
  const model=config.RUNPARITY_MODEL?.trim();
  if(!model||model.length>160)throw Error('Specify a model');
  const base=new URL(custom?config.RUNPARITY_BASE_URL:'https://api.openai.com/v1');
  const loopback=['127.0.0.1','localhost','[::1]'].includes(base.hostname);
  if((base.protocol!=='https:'&&!(loopback&&base.protocol==='http:'))||
      base.username||base.password||base.search||base.hash)throw Error('Invalid API base URL');
  const key=(custom?config.RUNPARITY_COMPATIBLE_KEY:config.RUNPARITY_OPENAI_KEY)?.trim();
  if(!key&&!loopback)throw Error('A dedicated API key is required');
  base.pathname=base.pathname.replace(/\/+$/,'')+'/chat/completions';
  const response=await send(base,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{})},
    body:JSON.stringify({model,messages:[{role:'user',content:prompt}],stream:false,
      ...(custom?{max_tokens:700}:{max_completion_tokens:1200,store:false})})
  });
  if(!response.ok)throw Error('Provider unavailable');
  const answer=(await response.json())?.choices?.[0]?.message?.content;
  if(typeof answer!=='string'||!answer.trim()||(key&&answer.includes(key)))throw Error('Invalid provider response');
  return answer.trim().slice(0,4000);
}
