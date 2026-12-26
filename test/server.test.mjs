import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
let mock,child,port,received;
before(async()=>{
 mock=http.createServer(async(req,res)=>{
 if(req.url==='/api/tags'){res.end(JSON.stringify({models:[{name:'qwen3:8b',size:5200000000}]}));return;}
 if(req.url==='/api/chat'){let body='';for await(const chunk of req)body+=chunk;received=JSON.parse(body);res.writeHead(200,{'Content-Type':'application/x-ndjson'});res.write(JSON.stringify({message:{thinking:'Plan',content:'Hello '},done:false})+'\n');setTimeout(()=>res.end(JSON.stringify({message:{content:'Sanam'},done:true})+'\n'),25);return;}res.writeHead(404);res.end();});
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
