import {createHash} from 'node:crypto';
import {createReadStream,createWriteStream} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pipeline} from 'node:stream/promises';

let busy=false;
export async function manage(req,res,action,upstream,inventory,invalidate,send){
  const fail=(status,error)=>send(res,status,{error});
  const model=req.headers['x-prince-model'];
  if(typeof model!=='string'||!model||model.length>255)return fail(400,'Missing or invalid model name.');
  if(busy)return fail(409,'Another model operation is running.');
  busy=true;
  const ctrl=new AbortController();
  const {signal}=ctrl;
  res.once('close',()=>ctrl.abort());
  async function request(path,options){
    const response=await fetch(upstream+'/api/'+path,{signal,...options});
    const text=await response.text();
    let result;
    try{result=JSON.parse(text);}catch{}
    if(!response.ok||result?.error)throw Error(result?.error||text.slice(0,300)||'Ollama returned '+response.status);
    return result;
  }
  let dir;
  try{
    const list=async()=> (await inventory(signal,true)).models;
    const json=body=>({headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(action==='delete'){
      if(!(await list()).some(m=>m.name===model))return fail(404,'Model no longer installed.');
      await request('delete',{method:'DELETE',...json({model})});
    }else{
      if(!/^[a-z0-9][a-z0-9_-]{0,62}(?::[a-z0-9][a-z0-9_.-]{0,62})?$/.test(model))
        return fail(400,'Use a lowercase local name and optional tag, e.g. my-model:q4.');
      const size=Number(req.headers['content-length']);
      if(!Number.isSafeInteger(size)||size<24||size>64*1024**3)return fail(413,'Choose a GGUF file up to 64 GiB.');
      const canonical=model.includes(':')?model:model+':latest';
      const exists=async()=> (await list()).some(m=>[model,canonical].includes(m.name.toLowerCase()));
      if(await exists())return fail(409,'Name already installed. Choose another name.');
      dir=await mkdtemp(join(tmpdir(),'princeai-'));
      const file=join(dir,'model.gguf');
      const hash=createHash('sha256');
      let header=Buffer.alloc(0);
      await pipeline(req,async function*(source){
        for await(const chunk of source){
          if(header.length<4)header=Buffer.concat([header,chunk.subarray(0,4-header.length)]);
          if(header.length===4&&header.toString()!=='GGUF')continue;
          hash.update(chunk);
          yield chunk;
        }
      },createWriteStream(file,{flags:'wx',mode:0o600}),{signal});
      if(header.toString()!=='GGUF')return fail(400,'Invalid GGUF header.');
      const digest='sha256:'+hash.digest('hex');
      await request('blobs/'+digest,{method:'POST',body:createReadStream(file,{signal}),duplex:'half',headers:{'Content-Length':String(size)}});
      if(await exists())return fail(409,'Name already installed. Choose another name.');
      const result=await request('create',{method:'POST',...json({model,files:{'model.gguf':digest},stream:false})});
      if(result?.status!=='success')throw Error('Ollama did not confirm creation. Refresh the model list.');
    }
    invalidate();
    send(res,200,{ok:true});
  }catch(error){
    if(!signal.aborted)fail(502,error.message==='fetch failed'?'Check that Ollama is running.':error.message);
  }finally{
    busy=false;
    if(dir)await rm(dir,{recursive:true,force:true}).catch(console.error);
  }
}
