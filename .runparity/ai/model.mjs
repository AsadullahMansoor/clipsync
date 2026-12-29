// Shared browser worker and Node inference. No user inputs are used in asset URLs.
import * as ort from './runtime.mjs';

export const assets = {
  'minilm.onnx':'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1',
  'runtime.wasm':'71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4',
  'vocab.txt':'07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3'
};

export async function createEncoder(load) {
  const [model, wasm, vocab] = await Promise.all(Object.entries(assets).map(async ([name,digest])=>{
    const bytes=await load(name);
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    if(Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')!==digest)
      throw Error('Integrity check failed for '+name);
    return bytes;
  }));
  const tokens=new Map(new TextDecoder().decode(vocab).split(/\r?\n/).map((word,i)=>[word,i]));
  ort.env.wasm.numThreads=1;
  ort.env.wasm.wasmBinary=wasm;
  const session=await ort.InferenceSession.create(model,{executionProviders:['wasm']});

  // WordPiece for short, uncased test identifiers and edited lines.
  function encode(text){
    const seq=[101];
    const words=text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'')
      .match(/[\p{L}\p{N}]+|[^\s]/gu)||[];
    for (const word of words){
      const parts=[];
      for(let start=0;start<word.length;){
        let stop=Math.min(word.length,start+100);
        let id;
        while(stop>start){
          id=tokens.get((start?'##':'')+word.slice(start,stop));
          if(id!==undefined)break;
          stop--;
        }
        if(id===undefined){parts.splice(0,parts.length,100);break;}
        parts.push(id);
        start=stop;
      }
      seq.push(...parts);
      if(seq.length>=47)break;
    }
    return [...seq.slice(0,47),102];
  }
  return async texts=>{
    const result=[];
    // Small batches keep working memory bounded on phones and without GPU support.
    for(let start=0;start<texts.length;start+=8){
      const batch=texts.slice(start,start+8).map(encode);
      const cols=Math.max(...batch.map(r=>r.length));
      const ids=new BigInt64Array(cols*batch.length);
      const mask=new BigInt64Array(ids.length);
      batch.forEach((r,i)=>r.forEach((id,j)=>{
        ids[i*cols+j]=BigInt(id);
        mask[i*cols+j]=1n;
      }));
      const tensor=data=>new ort.Tensor('int64',data,[batch.length,cols]);
      const output=await session.run({input_ids:tensor(ids),attention_mask:tensor(mask),
        token_type_ids:tensor(new BigInt64Array(ids.length))});
      const {data,dims}=output.last_hidden_state;
      const dim=dims[2];
      batch.forEach((row,i)=>{
        const vector=new Float32Array(dim);
        for(let j=0;j<row.length;j++){
          const offset=(i*cols+j)*dim;
          for(let k=0;k<dim;k++)vector[k]+=data[offset+k];
        }
        const norm=Math.hypot(...vector);
        if(!Number.isFinite(norm)||!norm)throw Error('Invalid embedding');
        result.push(vector.map(v=>v/norm));
      });
      output.last_hidden_state.dispose();
    }
    return result;
  };
}
