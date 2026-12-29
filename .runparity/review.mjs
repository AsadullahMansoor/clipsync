// Local inference first. Optional second opinions receive aggregate findings only.
import {readFile, appendFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {createEncoder} from './ai/model.mjs';
import {investigate, reviewText} from './ai/investigate.mjs';
import {buildPrompt} from './ai/prompt.mjs';
import {secondOpinion} from './provider.mjs';

const step=process.env.GITHUB_STEP_SUMMARY;
const escape=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
async function assets(name){
  if(process.env.RUNPARITY_AI_DIR)return readFile(join(process.env.RUNPARITY_AI_DIR,name));
  const response=await fetch('https://runparity.vercel.app/ai/'+name,{redirect:'error',signal:AbortSignal.timeout(45000)});
  if(!response.ok)throw Error('Model download failed');
  return new Uint8Array(await response.arrayBuffer());
}

function context(){
  const sha=process.env.RUNPARITY_BASE;
  if(!/^[a-f0-9]{40}$/.test(sha)||/^0+$/.test(sha))return '';
  try{
    const patch=execFileSync('git',['diff','--no-ext-diff','--no-textconv','--no-color','-U0',sha,'HEAD',
      '--','.',':(exclude).runparity/**'],{encoding:'utf8',timeout:8000,maxBuffer:2000000,stdio:['ignore','pipe','ignore']});
    return patch.slice(0,64000);
  }catch{return '';}
}

async function review(){
  const record=JSON.parse(await readFile(process.argv[2]||'runparity-result.json','utf8'));
  if(record.schema!=='runparity.monitor.v1')throw Error('Expected a Runparity result');
  if(!['fail','warn'].includes(record.status))return;
  const encoder=await createEncoder(assets);
  const result=await investigate(record,context(),encoder);
  let notes=reviewText(result);
  try {
    const opinion=await secondOpinion(buildPrompt(record,result));
    if(opinion)notes+='\n\nOptional model opinion · verify before acting\n'+opinion;
  }catch{
    notes+='\n\nOptional model unavailable. Check the provider, key and model settings. Local findings remain valid.';
  }
  const scope=result.hasDiff?result.changes+' candidate diff lines reviewed.':'No usable Git diff. Based on test names only.';
  if(step){
    await appendFile(step,'\n## AI investigation · MiniLM\n\n'+scope+'\n\n<pre>'+escape(notes)+'</pre>\n');
  }else console.log(scope+'\n'+notes);
}

review().catch(async ()=>{
  const message='AI investigation unavailable. See the test integrity check for verified results.';
  if(step)await appendFile(step,'\n'+message+'\n').catch(()=>{});
  console.error(message);
  process.exitCode=1;
});
