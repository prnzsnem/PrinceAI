import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
let blob,creation,deleted;
let mock,child,port,received,tagCalls=0,chatGate=null,chatError=false;
let installed=['qwen3:8b','qwen2.5-coder:7b','deepseek-r1:8b','llama3.2:3b'].map(name=>({name,size:5200000000}));
before(async()=>{
 mock=http.createServer(async(req,res)=>{
 if(req.url.startsWith('/api/blobs/')||['/api/create','/api/delete'].includes(req.url)){
   const chunks=[];
   for await(const chunk of req)chunks.push(chunk);
   const body=Buffer.concat(chunks);
   if(req.url.startsWith('/api/blobs/'))blob={path:req.url,body};
   else if(req.url==='/api/create')creation=JSON.parse(body);
   else deleted={method:req.method,...JSON.parse(body)};
   res.end(JSON.stringify({status:'success'}));return;
 }
 if(req.url==='/api/tags'){tagCalls++;res.end(JSON.stringify({models:installed}));return;}
 if(req.url==='/api/chat'){let body='';for await(const chunk of req)body+=chunk;received=JSON.parse(body);if(chatGate)await chatGate;if(chatError){res.writeHead(404);res.end(JSON.stringify({error:'model not found'}));return;}res.writeHead(200,{'Content-Type':'application/x-ndjson'});res.write(JSON.stringify({message:{thinking:'Plan',content:'Hello '},done:false})+'\n');setTimeout(()=>res.end(JSON.stringify({message:{content:'Sanam'},done:true})+'\n'),25);return;}res.writeHead(404);res.end();});
 mock.listen(0,'127.0.0.1');await once(mock,'listening');
 const probe=http.createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');port=probe.address().port;await new Promise(r=>probe.close(r));
 child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),OLLAMA_PORT:String(mock.address().port)},stdio:['ignore','pipe','pipe']});
 await Promise.race([once(child.stdout,'data'),new Promise((_,reject)=>setTimeout(()=>reject(Error('Proxy startup timeout')),4000).unref())]);
});
after(async()=>{if(child){child.kill();await once(child,'exit');}if(mock)await new Promise(r=>mock.close(r));});
const url=path=>'http://127.0.0.1:'+port+path;
test('serves app shell, styles and script',async()=>{for(const path of ['/','/styles.css','/app.js']){const r=await fetch(url(path));assert.equal(r.status,200);assert.ok((await r.text()).length>100);}});
test('discovers installed models',async()=>{const r=await fetch(url('/api/models'));assert.equal(r.status,200);assert.equal((await r.json()).models[0].name,'qwen3:8b');});
test('streams tokens and forwards chat settings',async()=>{const r=await fetch(url('/api/chat'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:'qwen3:8b',messages:[{role:'user',content:'Hello'}],options:{num_ctx:4096,temperature:0.4}})});assert.equal(r.status,200);const lines=(await r.text()).trim().split('\n').map(JSON.parse);assert.equal(lines.map(x=>x.message.content).join(''),'Hello Sanam');assert.equal(lines[0].message.thinking,'Plan');assert.equal(received.options.num_ctx,4096);assert.equal(received.options.temperature,.4);assert.equal(received.stream,true);});
test('blocks foreign origins and invalid requests',async()=>{assert.equal((await fetch(url('/api/models'),{headers:{Origin:'https://example.com'}})).status,403);assert.equal((await fetch(url('/api/chat'),{method:'POST',body:'{}'})).status,400);assert.equal((await fetch(url('/unknown'))).status,404);});

async function auto(text,previous=[]){
 const r=await fetch(url('/api/chat'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:'auto',messages:[...previous,{role:'user',content:text}]})});
 assert.equal(r.status,200);await r.text();
 return {model:decodeURIComponent(r.headers.get('X-Prince-Model')),reason:decodeURIComponent(r.headers.get('X-Prince-Route'))};
}
test('auto routes each task and streams the actual selected model',async()=>{
 for(const [prompt,expected] of [
 ['Write an Angular component','qwen2.5-coder:7b'],
 ['Solve this equation: 3x + 6 = 21','deepseek-r1:8b'],
 ['Hello!','llama3.2:3b'],
 ['Write a caption for my video','qwen3:8b']]){
  const result=await auto(prompt);
  assert.equal(result.model,expected);assert.equal(received.model,expected);assert.ok(result.reason);
 }
});
test('auto preserves contextual followups and manual override',async()=>{
 assert.equal((await auto('Make it faster',[{role:'user',content:'Write a Laravel API endpoint'},{role:'assistant',content:'Here is the implementation.'}])).model,'qwen2.5-coder:7b');
 const r=await fetch(url('/api/chat'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:'llama3.2:3b',messages:[{role:'user',content:'Write a Python script'}]})});await r.text();
 assert.equal(received.model,'llama3.2:3b');assert.equal(decodeURIComponent(r.headers.get('X-Prince-Route')),'Manual selection');
});
test('auto falls back to installed local model and never routes to embedding/cloud',async()=>{
 const saved=installed;
 try{
 installed=[{name:'nomic-embed-text'},{name:'qwen3:cloud'},{name:'llama3.2:3b'}];await (await fetch(url('/api/models'))).json();
 const result=await auto('Write an Angular component');assert.equal(result.model,'llama3.2:3b');assert.match(result.reason,/alternative|fallback/);
 installed=[{name:'nomic-embed-text'},{name:'qwen3:cloud'}];await (await fetch(url('/api/models'))).json();
 const r=await fetch(url('/api/chat'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:'auto',messages:[{role:'user',content:'Hello'}]})});
 assert.equal(r.status,409);assert.match((await r.json()).error,/No suitable local/);
 }finally{installed=saved;await (await fetch(url('/api/models'))).json();}
});

test('selection is returned before Ollama sends any generation headers',async()=>{
 let release;chatGate=new Promise(resolve=>{release=resolve;});
 try{
  const r=await fetch(url('/api/chat'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:'auto',messages:[{role:'user',content:'Write an Angular component'}]}),signal:AbortSignal.timeout(1000)});
  assert.equal(r.headers.get('X-Prince-Model'),'qwen2.5-coder%3A7b');
  release();assert.match(await r.text(),/Hello/);
 }finally{release();chatGate=null;}
});
test('reuses model inventory across chats and refresh updates cache',async()=>{
 await (await fetch(url('/api/models'))).json();
 const count=tagCalls;
 await auto('Hello!');await auto('Write an Angular component');
 assert.equal(tagCalls,count);
 await (await fetch(url('/api/models'))).json();
 assert.equal(tagCalls,count+1);
});
test('Ollama errors are streamed after selection and missing-model errors invalidate cache',async()=>{
 chatError=true;
 try{
  const r=await fetch(url('/api/chat'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:'auto',messages:[{role:'user',content:'Hello!'}]})});
  assert.ok(r.headers.get('X-Prince-Model'));
  const err=JSON.parse((await r.text()).trim());
  assert.equal(err.error,'model not found');
 }finally{chatError=false;}
 const count=tagCalls;await auto('Hello!');assert.equal(tagCalls,count+1);
});

import {createHash} from 'node:crypto';
function manage(action,name,body){
  return fetch(url('/api/models/'+action),{method:'POST',headers:{'X-Prince-Model':name},body});
}
test('GGUF import checks header and name, then uploads and creates by digest',async()=>{
  const file=Buffer.concat([Buffer.from('GGUF'),Buffer.alloc(32)]);
  installed=[{name:'existing:latest'}];
  assert.equal((await manage('import','existing',file)).status,409);
  assert.equal((await manage('import','../escape',file)).status,400);
  assert.equal((await manage('import','demo',Buffer.alloc(32))).status,400);
  assert.equal(blob,undefined);
  const response=await manage('import','demo:q4',file);
  assert.equal(response.status,200,await response.text());
  const digest='sha256:'+createHash('sha256').update(file).digest('hex');
  assert.deepEqual(blob,{path:'/api/blobs/'+digest,body:file});
  assert.deepEqual(creation,{model:'demo:q4',files:{'model.gguf':digest},stream:false});
});
test('only installed names can be removed',async()=>{
  installed=[{name:'demo:q4'}];
  assert.equal((await manage('delete','missing')).status,404);
  assert.equal(deleted,undefined);
  assert.equal((await manage('delete','demo:q4')).status,200);
  assert.deepEqual(deleted,{method:'DELETE',model:'demo:q4'});
});
