import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
let mock,child,port,received,tagCalls=0,chatGate=null,chatError=false;
let dataDir,workflowReceived;
let installed=['qwen3:8b','qwen2.5-coder:7b','deepseek-r1:8b','llama3.2:3b'].map(name=>({name,size:5200000000}));
before(async()=>{
 dataDir=await mkdtemp(join(tmpdir(),'prince-test-'));await mkdir(join(dataDir,'bin'));await writeFile(join(dataDir,'bin','ollama'),'#!/bin/sh\necho mock ollama "$@"\n',{mode:0o755});
 mock=http.createServer(async(req,res)=>{
 if(req.url==='/api/ps'){res.end(JSON.stringify({models:installed.slice(0,1)}));return;}
 if(req.url==='/system_stats'){res.end('{}');return;}
 if(req.url==='/object_info/CheckpointLoaderSimple'){res.end(JSON.stringify({CheckpointLoaderSimple:{input:{required:{ckpt_name:[['sd15.safetensors']]}}}}));return;}
 if(req.url==='/prompt'){let body='';for await(const c of req)body+=c;workflowReceived=JSON.parse(body).prompt;res.end(JSON.stringify({prompt_id:'mock-prompt'}));return;}
 if(req.url==='/history/mock-prompt'){res.end(JSON.stringify({'mock-prompt':{status:{completed:true,status_str:'success'},outputs:{'7':{images:[{filename:'mock.png',type:'output',subfolder:''}]}}}}));return;}
 if(req.url.startsWith('/view?')){const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=','base64');res.writeHead(200,{'Content-Type':'image/png','Content-Length':png.length});res.end(png);return;}
 if(req.url==='/api/tags'){tagCalls++;res.end(JSON.stringify({models:installed}));return;}
 if(req.url==='/api/chat'){let body='';for await(const chunk of req)body+=chunk;received=JSON.parse(body);if(chatGate)await chatGate;if(chatError){res.writeHead(404);res.end(JSON.stringify({error:'model not found'}));return;}res.writeHead(200,{'Content-Type':'application/x-ndjson'});res.write(JSON.stringify({message:{thinking:'Plan',content:'Hello '},done:false})+'\n');setTimeout(()=>res.end(JSON.stringify({message:{content:'Sanam'},done:true})+'\n'),25);return;}res.writeHead(404);res.end();});
 mock.listen(0,'127.0.0.1');await once(mock,'listening');
 const probe=http.createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');port=probe.address().port;await new Promise(r=>probe.close(r));
 child=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),OLLAMA_PORT:String(mock.address().port),COMFY_PORT:String(mock.address().port),PRINCE_DATA:dataDir,PATH:join(dataDir,'bin')+':'+process.env.PATH},stdio:['ignore','pipe','pipe']});
 await Promise.race([once(child.stdout,'data'),new Promise((_,reject)=>setTimeout(()=>reject(Error('Proxy startup timeout')),4000).unref())]);
});
after(async()=>{if(child){child.kill();await once(child,'exit');}if(mock)await new Promise(r=>mock.close(r));if(dataDir)await rm(dataDir,{recursive:true,force:true});});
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

const studio=path=>url('/api/studio/'+path);
async function studioPost(path,data){return fetch(studio(path),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});}
test('studio shell and script load',async()=>{for(const p of ['/studio.html','/studio.js'])assert.equal((await fetch(url(p))).status,200);});
test('uploads documents, retrieves grounded excerpts and deletes them',async()=>{
 const r=await studioPost('documents',{name:'project.txt',data:Buffer.from('NepZar marketplace supports bicycle listings and regional advertising.').toString('base64')});assert.equal(r.status,201);const d=await r.json();
 const list=await (await fetch(studio('documents'))).json();assert.equal(list.documents[0].name,'project.txt');assert.equal(list.documents[0].text,undefined);
 const chat=await fetch(url('/api/chat'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:'auto',messages:[{role:'user',content:'Does the marketplace support bicycle listings?'}],knowledge:[d.id]})});await chat.text();
 assert.match(received.messages[0].content,/NepZar marketplace/);assert.equal(JSON.parse(decodeURIComponent(chat.headers.get('X-Prince-Sources')))[0].name,'project.txt');
 assert.equal((await fetch(studio('documents/'+d.id),{method:'DELETE'})).status,200);
 assert.equal((await (await fetch(studio('documents'))).json()).documents.length,0);
});
test('model manager invokes local CLI for GGUF import and rejects invalid input',async()=>{
 assert.equal((await studioPost('models/action',{model:'bad; command',action:'pull'})).status,400);
 const file=join(dataDir,'test.gguf');await writeFile(file,'mock');
 const r=await studioPost('models/action',{action:'import',model:'local-test:7b',path:file});assert.equal(r.status,202);const j=await r.json();
 let result;for(let i=0;i<50;i++){result=await (await fetch(studio('jobs/'+j.id))).json();if(result.status!=='running')break;await new Promise(r=>setTimeout(r,20));}
 assert.equal(result.status,'done');assert.match(result.log,/mock ollama create local-test:7b/);
 const running=await (await fetch(studio('models/running'))).json();assert.equal(running.models.length,1);
});
test('image and video studios submit workflows and retain media',async()=>{
 const ck=await (await fetch(studio('checkpoints'))).json();assert.deepEqual(ck.checkpoints,['sd15.safetensors']);
 const r=await studioPost('comfy/submit',{kind:'image',prompt:'original landscape',checkpoint:'sd15.safetensors',width:512,height:512});assert.equal(r.status,202);const j=await r.json();
 assert.equal(workflowReceived['2'].inputs.text,'original landscape');
 const state=await (await fetch(studio('comfy/jobs/'+j.id))).json();assert.equal(state.status,'done');assert.equal(state.outputs[0].type,'image/png');
 const mediaResponse=await fetch(url(state.outputs[0].url));assert.equal(mediaResponse.status,200);assert.equal(mediaResponse.headers.get('content-type'),'image/png');await mediaResponse.arrayBuffer();
 const gallery=await (await fetch(studio('media'))).json();assert.equal(gallery.files.length,1);
 const v=await studioPost('comfy/submit',{kind:'video',prompt:'moving cloudscape',workflow:{'1':{class_type:'CLIPTextEncode',inputs:{text:'old'}}},node:'1',field:'text'});assert.equal(v.status,202);assert.equal(workflowReceived['1'].inputs.text,'moving cloudscape');
 assert.equal((await studioPost('comfy/submit',{kind:'video',prompt:'hello'})).status,400);
});
test('optional engine configuration fails clearly and unknown paths are blocked',async()=>{
 const r=await studioPost('transcribe',{data:'AA=='});assert.equal(r.status,503);assert.match((await r.json()).error,/PRINCE_WHISPER_MODEL/);
 const a=await studioPost('audio/generate',{kind:'music',prompt:'original sound'});assert.equal(a.status,503);assert.match((await a.json()).error,/PRINCE_AUDIO_PYTHON/);
 assert.equal((await fetch(studio('media/invalid'))).status,404);
});
