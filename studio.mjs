import {mkdir,readFile,writeFile,readdir,unlink,mkdtemp,symlink,rm,stat,rename} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {join,resolve,extname,basename,isAbsolute} from 'node:path';
import {tmpdir,homedir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {createReadStream} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {Readable} from 'node:stream';

const root=resolve(process.env.PRINCE_DATA||join(homedir(),'.princeai'));
const docs=join(root,'documents'),media=join(root,'media');
const comfy='http://127.0.0.1:'+Number(process.env.COMFY_PORT||8188);
const ollama='http://127.0.0.1:'+Number(process.env.OLLAMA_PORT||11434);
const jobs=new Map(),comfyJobs=new Map(),outputs=new Map();
const ensure=()=>Promise.all([mkdir(docs,{recursive:true,mode:0o700}),mkdir(media,{recursive:true,mode:0o700})]);
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
const idOK=id=>/^[a-f0-9-]{36}$/i.test(id);
const namesafe=(s)=>typeof s==='string'&&/^[\w][\w./:-]{0,150}$/.test(s)&&!s.includes('..');
async function body(req,max=20_000_000){let n=0;const parts=[];for await(const c of req){n+=c.length;if(n>max)throw fail('File or request is too large.',413);parts.push(c);}try{return JSON.parse(Buffer.concat(parts).toString());}catch{throw fail('Invalid JSON');}}
async function command(exe,args,{signal,onLog,timeout=600_000,env={}}={}){
 return new Promise((resolve,reject)=>{
  const child=spawn(exe,args,{stdio:['ignore','pipe','pipe'],env:{...process.env,...env},signal});let out='',err='',timer=setTimeout(()=>child.kill('SIGTERM'),timeout);
  child.stdout.on('data',c=>{out=(out+c).slice(-2_000_000);onLog?.(c.toString());});child.stderr.on('data',c=>{err=(err+c).slice(-100_000);onLog?.(c.toString());});
  child.on('error',e=>{clearTimeout(timer);reject(fail(e.code==='ENOENT'?exe+' is not installed or not on the server PATH. See README setup.':e.message,503));});
  child.on('close',code=>{clearTimeout(timer);if(code===0)resolve(out);else reject(fail(err.trim().slice(-1000)||exe+' failed ('+code+')',502));});
 });
}
async function temp(fn){const p=await mkdtemp(join(tmpdir(),'prince-'));try{return await fn(p);}finally{await rm(p,{recursive:true,force:true});}}
function startJob(kind,fn){
 if([...jobs.values()].some(j=>j.status==='running'))throw fail('Another local job is running. Wait for it to finish or cancel it.',409);
 const id=randomUUID(),ctrl=new AbortController(),j={id,kind,status:'running',log:'',created:Date.now(),ctrl};jobs.set(id,j);
 const log=s=>{j.log=(j.log+s).slice(-6000);};
 Promise.resolve().then(()=>fn(ctrl.signal,log)).then(result=>{j.status=ctrl.signal.aborted?'cancelled':'done';j.result=result;},e=>{j.status=ctrl.signal.aborted?'cancelled':'error';j.error=e.message;});
 return {id};
}
function jobView(j){const {ctrl,...rest}=j;return rest;}
async function upstream(base,path,options={},timeout=10000){
 const r=await fetch(base+path,{...options,signal:options.signal?AbortSignal.any([options.signal,AbortSignal.timeout(timeout)]):AbortSignal.timeout(timeout)});
 if(!r.ok){let detail=await r.text();throw fail(detail.slice(0,800)||'Engine returned '+r.status,502);}
 return r;
}
function postJson(data){return {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)};}
async function getDocs(){await ensure();const files=await readdir(docs);const results=await Promise.all(files.filter(x=>/^[a-f0-9-]+\.json$/i.test(x)).map(async f=>{try{return JSON.parse(await readFile(join(docs,f),'utf8'));}catch{return null;}}));return results.filter(Boolean);}
function tokenize(s){return new Set((s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[]).filter(w=>!['the','that','with','from','have','this','what','about','please','your','could','would','should','which','answer'].includes(w)));}
export async function retrieveKnowledge(query,ids){
 if(!Array.isArray(ids)||!ids.length)return [];
 const words=tokenize(query);if(!words.size)return [];
 const items=await getDocs(),matches=[];
 for(const doc of items.filter(d=>ids.includes(d.id))){for(let i=0;i<doc.text.length;i+=650){const text=doc.text.slice(i,i+800),tokens=tokenize(text);let score=0;for(const w of words)if(tokens.has(w))score++;if(score)matches.push({id:doc.id,name:doc.name,text,start:i,score});}}
 return matches.sort((a,b)=>b.score-a.score).slice(0,3).map(({score,...m})=>m);
}
function bytesFrom(b,max=12_000_000){if(typeof b!=='string'||!b.length||b.length>max*1.4||!/^[A-Za-z0-9+/]*={0,2}$/.test(b))throw fail('Invalid or oversized file');const buf=Buffer.from(b,'base64');if(buf.length>max)throw fail('File too large',413);return buf;}
async function extract(name,buf){const ext=extname(name).toLowerCase();if(['.txt','.md','.csv','.json','.log','.html'].includes(ext))return buf.toString('utf8');if(ext==='.pdf'||ext==='.docx'||ext==='.rtf')return temp(async p=>{const f=join(p,'document'+ext);await writeFile(f,buf);return ext==='.pdf'?command('pdftotext',['-layout',f,'-'],{timeout:60000}):command('/usr/bin/textutil',['-convert','txt','-stdout',f],{timeout:60000});});throw fail('Supported files: TXT, MD, CSV, JSON, LOG, HTML, PDF, DOCX, RTF');}
function imageWorkflow(checkpoint,prompt,seed,width,height){return {
 '1':{class_type:'CheckpointLoaderSimple',inputs:{ckpt_name:checkpoint}},'2':{class_type:'CLIPTextEncode',inputs:{text:prompt,clip:['1',1]}},'3':{class_type:'CLIPTextEncode',inputs:{text:'low quality, blurry',clip:['1',1]}},'4':{class_type:'EmptyLatentImage',inputs:{width,height,batch_size:1}},'5':{class_type:'KSampler',inputs:{seed,steps:20,cfg:7,sampler_name:'euler',scheduler:'normal',denoise:1,model:['1',0],positive:['2',0],negative:['3',0],latent_image:['4',0]}},'6':{class_type:'VAEDecode',inputs:{samples:['5',0],vae:['1',2]}},'7':{class_type:'SaveImage',inputs:{filename_prefix:'PrinceAI',images:['6',0]}}
};}
const safeDimension=n=>[256,384,512,640,768,896,1024].includes(Number(n))?Number(n):512;
const mime={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.mp4':'video/mp4','.webm':'video/webm','.wav':'audio/wav','.mp3':'audio/mpeg','.aiff':'audio/aiff','.m4a':'audio/mp4'};
const viewable=f=>!!mime[extname(f).toLowerCase()];
async function pipeMedia(req,res,file,type){
 const s=await stat(file);let start=0,end=s.size-1,status=200;const range=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
 if(range){start=Number(range[1]);end=range[2]?Math.min(Number(range[2]),end):end;if(start>end||start>=s.size){res.writeHead(416,{'Content-Range':'bytes */'+s.size});res.end();return;}status=206;}
 res.writeHead(status,{'Content-Type':type,'Content-Length':end-start+1,'Accept-Ranges':'bytes',...(status===206?{'Content-Range':'bytes '+start+'-'+end+'/'+s.size}:{})});
 await pipeline(createReadStream(file,{start,end}),res).catch(()=>{});
}
export async function handleStudio(req,res,path,invalidate){
 if(!path.startsWith('/api/studio/'))return false;
 try{
  await ensure();const route=path.slice('/api/studio/'.length),method=req.method;
  if(route==='status'&&method==='GET'){
   const check=async (base,p)=>{try{await upstream(base,p,{},2000);return true;}catch{return false;}};
   return json(res,200,{ollama:await check(ollama,'/api/tags'),comfy:await check(comfy,'/system_stats'),voiceModelConfigured:!!process.env.PRINCE_WHISPER_MODEL,audioPythonConfigured:!!process.env.PRINCE_AUDIO_PYTHON,macOS:process.platform==='darwin'}),true;
  }
  if(route==='documents'&&method==='GET'){return json(res,200,{documents:(await getDocs()).map(({text,...d})=>({...d,characters:text.length}))}),true;}
  if(route==='documents'&&method==='POST'){
   const b=await body(req);if(typeof b.name!=='string'||b.name.length>250)throw fail('Invalid filename');const name=basename(b.name),text=(await extract(name,bytesFrom(b.data))).trim();if(!text)throw fail('No extractable text; scanned PDFs need OCR first.');if(text.length>1_000_000)throw fail('Document exceeds one million characters.',413);
   const d={id:randomUUID(),name,text,created:Date.now()};await writeFile(join(docs,d.id+'.json'),JSON.stringify(d),{mode:0o600});return json(res,201,{id:d.id,name,characters:text.length}),true;
  }
  if(route.startsWith('documents/')&&method==='DELETE'){const id=route.split('/')[1];if(!idOK(id))throw fail('Invalid document ID');await unlink(join(docs,id+'.json'));return json(res,200,{deleted:true}),true;}
  if(route==='models/running'&&method==='GET'){const r=await upstream(ollama,'/api/ps');return json(res,200,await r.json()),true;}
  if(route==='models/action'&&method==='POST'){
   const b=await body(req);if(!namesafe(b.model)||!['pull','remove','stop','import'].includes(b.action))throw fail('Invalid model name or action');
   const result=startJob('model '+b.action,async(signal,log)=>{
    const opt={signal,onLog:log,timeout:60*60*1000,env:{OLLAMA_HOST:ollama}};
    if(b.action==='import'){
     if(typeof b.path!=='string'||!isAbsolute(b.path)||extname(b.path).toLowerCase()!=='.gguf'||!(await stat(b.path)).isFile())throw fail('Enter an absolute path to a readable GGUF file.');
     await temp(async p=>{await symlink(b.path,join(p,'model.gguf'));await writeFile(join(p,'Modelfile'),'FROM ./model.gguf\nPARAMETER num_ctx 4096\n');await command('ollama',['create',b.model,'-f',join(p,'Modelfile')],opt);});
    }else await command('ollama',[b.action==='remove'?'rm':b.action,b.model],opt);
    invalidate();return {model:b.model};
   });return json(res,202,result),true;
  }
  if(route==='checkpoints'&&method==='GET'){const r=await upstream(comfy,'/object_info/CheckpointLoaderSimple'),j=await r.json();return json(res,200,{checkpoints:j.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0]||[]}),true;}
  if(route==='comfy/submit'&&method==='POST'){
   const b=await body(req);if(!['image','video'].includes(b.kind)||typeof b.prompt!=='string'||!b.prompt.trim()||b.prompt.length>10000)throw fail('Enter a prompt');
   let workflow;
   if(b.workflow){
    workflow=b.workflow;if(typeof workflow!=='object'||Array.isArray(workflow)||!Object.values(workflow).every(n=>n&&typeof n.class_type==='string'&&n.inputs&&typeof n.inputs==='object'))throw fail('Export the workflow in ComfyUI API format, not regular workflow format.');
    if(!workflow[b.node]||typeof workflow[b.node].inputs[b.field]!=='string')throw fail('Select a valid string prompt input in the workflow.');workflow[b.node].inputs[b.field]=b.prompt;
   }else{if(b.kind!=='image'||typeof b.checkpoint!=='string'||!b.checkpoint)throw fail('Choose an SD checkpoint or upload a ComfyUI API workflow. Video needs an exported video workflow.');workflow=imageWorkflow(b.checkpoint,b.prompt,Math.floor(Math.random()*2**32),safeDimension(b.width),safeDimension(b.height));}
   const r=await upstream(comfy,'/prompt',postJson({prompt:workflow,client_id:randomUUID()}),30000),j=await r.json();if(!j.prompt_id)throw fail(JSON.stringify(j.node_errors||j.error||'Workflow rejected'),502);
   const id=randomUUID();comfyJobs.set(id,{promptId:j.prompt_id,kind:b.kind});return json(res,202,{id}),true;
  }
  if(route.startsWith('comfy/jobs/')&&method==='GET'){
   const id=route.split('/')[2],j=comfyJobs.get(id);if(!j)throw fail('Unknown studio job',404);
   const r=await upstream(comfy,'/history/'+encodeURIComponent(j.promptId));const h=(await r.json())[j.promptId];if(!h)return json(res,200,{status:'running'}),true;
   if(h.status?.status_str==='error')return json(res,200,{status:'error',error:JSON.stringify(h.status.messages||'Workflow failed').slice(-1200)}),true;
   if(!h.status?.completed&&h.status?.status_str!=='success')return json(res,200,{status:'running'}),true;
   const list=[];for(const node of Object.values(h.outputs||{}))for(const group of Object.values(node))if(Array.isArray(group))for(const f of group){if(f?.type!=='output'||typeof f.filename!=='string'||!viewable(f.filename))continue;const key=id+'-'+list.length;outputs.set(key,{filename:f.filename,subfolder:f.subfolder||'',type:'output'});list.push({name:f.filename,url:'/api/studio/comfy/output/'+key,type:mime[extname(f.filename).toLowerCase()]});}
   return json(res,200,{status:'done',outputs:list}),true;
  }
  if(route.startsWith('comfy/output/')&&method==='GET'){
   const f=outputs.get(route.split('/')[2]);if(!f)throw fail('Unknown output',404);
   const type=mime[extname(f.filename).toLowerCase()],id=randomUUID()+extname(f.filename).toLowerCase(),dest=join(media,id);
   // Save once to PrinceAI's local media folder, then support HTTP ranges for playback.
   if(!f.local){const r=await upstream(comfy,'/view?'+new URLSearchParams({filename:f.filename,subfolder:f.subfolder,type:f.type}),{},120000);const declared=Number(r.headers.get('content-length')||0);if(declared>200_000_000){await r.body?.cancel();throw fail('Output exceeds 200 MB',413);}const chunks=[];let n=0;for await(const c of r.body){n+=c.length;if(n>200_000_000)throw fail('Output exceeds 200 MB',413);chunks.push(c);}await writeFile(dest,Buffer.concat(chunks),{mode:0o600});f.local=id;}
   await pipeMedia(req,res,join(media,f.local),type);return true;
  }
  if(route==='transcribe'&&method==='POST'){
   const b=await body(req);const model=process.env.PRINCE_WHISPER_MODEL;if(!model)throw fail('Set PRINCE_WHISPER_MODEL to a local Whisper .bin model and restart PrinceAI.',503);
   const input=bytesFrom(b.data),language=typeof b.language==='string'&&/^[a-z]{2,4}$/.test(b.language)?b.language:'auto';
   const result=startJob('speech recognition',async(signal,log)=>temp(async p=>{const src=join(p,'audio.input'),wav=join(p,'audio.wav'),out=join(p,'transcript');await writeFile(src,input);await command('ffmpeg',['-y','-i',src,'-ar','16000','-ac','1','-c:a','pcm_s16le',wav],{signal,onLog:log});await command('whisper-cli',['-m',model,'-f',wav,'-l',language,'-otxt','-of',out],{signal,onLog:log});return {text:(await readFile(out+'.txt','utf8')).trim()};}));return json(res,202,result),true;
  }
  if(route==='speak'&&method==='POST'){
   const b=await body(req);if(typeof b.text!=='string'||!b.text.trim()||b.text.length>12000)throw fail('Enter up to 12,000 characters.');if(process.platform!=='darwin')throw fail('macOS say is required for built-in offline speech.',503);
   const result=startJob('text to speech',async(signal,log)=>temp(async p=>{const input=join(p,'text.txt'),aiff=join(p,'voice.aiff'),name=randomUUID()+'.wav';await writeFile(input,b.text);await command('/usr/bin/say',['-f',input,'-o',aiff],{signal,onLog:log});await command('ffmpeg',['-y','-i',aiff,join(media,name)],{signal,onLog:log});return {url:'/api/studio/media/'+name,type:'audio/wav'};}));return json(res,202,result),true;
  }
  if(route==='audio/generate'&&method==='POST'){
   const b=await body(req);if(!['music','sound'].includes(b.kind)||typeof b.prompt!=='string'||!b.prompt.trim()||b.prompt.length>3000)throw fail('Enter an audio prompt');const python=b.kind==='sound'?(process.env.PRINCE_SOUND_PYTHON||process.env.PRINCE_AUDIO_PYTHON):process.env.PRINCE_AUDIO_PYTHON;if(!python)throw fail('Set PRINCE_AUDIO_PYTHON to the audio environment Python. See README.',503);
   const result=startJob(b.kind,async(signal,log)=>{const name=randomUUID()+'.wav',seconds=Math.min(15,Math.max(1,Number(b.seconds)||5));await command(python,[fileURLToPath(new URL('./engines/audio.py',import.meta.url)),'--kind',b.kind,'--seconds',String(seconds),'--prompt',b.prompt,'--out',join(media,name)],{signal,onLog:log,timeout:60*60*1000});return {url:'/api/studio/media/'+name,type:'audio/wav'};});return json(res,202,result),true;
  }
  if(route.startsWith('jobs/')){const id=route.split('/')[1],j=jobs.get(id);if(!j)throw fail('Unknown job',404);if(method==='GET')return json(res,200,jobView(j)),true;if(method==='DELETE'){if(j.status==='running')j.ctrl.abort();return json(res,200,{cancelled:true}),true;}}
  if(route==='media'&&method==='GET'){const files=(await readdir(media)).filter(f=>/^[a-f0-9-]{36}\.[a-z0-9]+$/i.test(f)&&viewable(f));return json(res,200,{files:files.map(f=>({name:f,url:'/api/studio/media/'+f,type:mime[extname(f)]}))}),true;}
  if(route.startsWith('media/')&&method==='GET'){const f=route.split('/')[1];if(!/^[a-f0-9-]{36}\.[a-z0-9]+$/i.test(f)||!viewable(f))throw fail('Invalid media',404);await pipeMedia(req,res,join(media,f),mime[extname(f)]);return true;}
  json(res,404,{error:'Unknown studio route'});return true;
 }catch(e){if(!res.headersSent)json(res,e.status||502,{error:e.message||'Local engine failed'});else res.end();return true;}
}
