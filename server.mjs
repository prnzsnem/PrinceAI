import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {chooseModel} from './router.mjs';
const port=Number(process.env.PORT || 3000);
const upstream='http://127.0.0.1:'+Number(process.env.OLLAMA_PORT || 11434);
const assets=new Map([['/',['index.html','text/html']],['/styles.css',['styles.css','text/css']],['/app.js',['app.js','text/javascript']],['/favicon.svg',['favicon.svg','image/svg+xml']]]);
const send=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
const server=http.createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'");
  const allowedHost=['localhost:'+port,'127.0.0.1:'+port];
  if(!allowedHost.includes(req.headers.host))return send(res,403,{error:'Local requests only'});
  if(req.headers.origin&&!allowedHost.some(h=>req.headers.origin==='http://'+h))return send(res,403,{error:'Cross-origin access denied'});
  if(assets.has(path)&&req.method==='GET'){
    try{const [name,type]=assets.get(path);res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store'});res.end(await readFile(new URL('./public/'+name,import.meta.url)));}catch{return send(res,500,{error:'Could not load interface'});}return;
  }
  if(path==='/api/models'&&req.method==='GET'){
    try{const r=await fetch(upstream+'/api/tags',{signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('Ollama returned '+r.status);return send(res,200,await r.json());}catch(e){return send(res,503,{error:'Ollama is unavailable. Start it using ollama serve.'});}
  }
  if(path==='/api/chat'&&req.method==='POST'){
    const ctrl=new AbortController();res.on('close',()=>ctrl.abort());
    try{
      let bytes=0;const chunks=[];
      for await(const chunk of req){bytes+=chunk.length;if(bytes>2_000_000){send(res,413,{error:'Request too large'});return;}chunks.push(chunk);}
      let body;try{body=JSON.parse(Buffer.concat(chunks).toString());}catch{return send(res,400,{error:'Invalid JSON'});}
      if(typeof body.model!=='string'||!Array.isArray(body.messages)||body.messages.length>200||!body.messages.every(m=>['user','assistant','system'].includes(m.role)&&typeof m.content==='string'))return send(res,400,{error:'Invalid chat request'});
      let model=body.model,reason='Manual selection';
      if(model==='auto'){
        const list=await fetch(upstream+'/api/tags',{signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(8000)])});
        if(!list.ok)return send(res,503,{error:'Could not retrieve installed models from Ollama.'});
        const selection=chooseModel(body.messages,(await list.json()).models);
        if(!selection)return send(res,409,{error:'No suitable local chat model installed. Import a chat model or select one manually.'});
        model=selection.model;reason=selection.reason;
      }
      const opt=body.options||{};
      const clamp=(n,min,max,d)=>Number.isFinite(n)?Math.min(max,Math.max(min,n)):d;
      const payload={model,messages:body.messages.map(({role,content})=>({role,content})),stream:true,keep_alive:'2m',options:{num_ctx:clamp(opt.num_ctx,1024,32768,4096),temperature:clamp(opt.temperature,0,2,0.7)}};
      const r=await fetch(upstream+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:ctrl.signal});
      if(!r.ok){const detail=await r.text();return send(res,r.status,{error:detail.slice(0,1000)});}
      res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store','X-Accel-Buffering':'no','X-Prince-Model':encodeURIComponent(model),'X-Prince-Route':encodeURIComponent(reason)});
      for await(const chunk of r.body){if(ctrl.signal.aborted)break;if(!res.write(chunk))await new Promise(resolve=>{res.once('drain',resolve);res.once('close',resolve);});}
      res.end();
    }catch(e){if(ctrl.signal.aborted)return;if(!res.headersSent)send(res,502,{error:'Cannot connect to Ollama. Check that it is running.'});else res.end(JSON.stringify({error:e.message})+'\n');}return;
  }
  send(res,404,{error:'Not found'});
});
server.listen(port,'127.0.0.1',()=>console.log('PrinceAI ready at http://localhost:'+port+' (Ollama: '+upstream+')'));
