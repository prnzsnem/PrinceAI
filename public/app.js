const $=id=>document.getElementById(id);
const read=(k,f)=>{try{const raw=localStorage.getItem(k);return raw===null?f:JSON.parse(raw)}catch{return f}};
let chats=read('prince-ai-chats',read('sanam-ai-chats',[])), current=read('prince-ai-current',read('sanam-ai-current',null));
let settings={theme:'dark',num_ctx:4096,temperature:.7,system:'',model:'auto',...read('prince-ai-settings',read('sanam-ai-settings',{}))};
if(!settings.autoModeInitialized){settings.model='auto';settings.autoModeInitialized=true;}
let models=[],online=false,controller=null,active=null,saveError=false;
const uid=()=>crypto.randomUUID();
const chat=()=>chats.find(c=>c.id===current);
const make=(tag,cls='',text='')=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text)el.textContent=text;return el;};
function save(){try{localStorage.setItem('prince-ai-chats',JSON.stringify(chats));localStorage.setItem('prince-ai-current',JSON.stringify(current));localStorage.setItem('prince-ai-settings',JSON.stringify(settings));saveError=false;}catch{saveError=true;notice('Browser storage is full or unavailable. Export your chats to preserve them.');}}
function notice(s=''){$('notice').textContent=s;$('notice').hidden=!s;}
function setTheme(){document.documentElement.dataset.theme=settings.theme;}
function history(){
  const q=$('search').value.trim().toLowerCase(), el=$('history');el.replaceChildren();
  const matching=chats.filter(c=>c.title.toLowerCase().includes(q)||c.messages.some(m=>m.content.toLowerCase().includes(q)));
  if(!matching.length)el.append(make('p','empty-history',q?'No matching conversations.':'Your conversations will appear here.'));
  for(const c of matching){const row=make('div','history-entry'+(c.id===current?' current':'')),name=make('button','chat-name',c.title),del=make('button','delete','×');name.title=c.title;name.onclick=()=>switchChat(c.id);del.title='Delete conversation';del.setAttribute('aria-label','Delete '+c.title);del.onclick=()=>{if(controller){notice('Stop the response before deleting conversations.');return;}if(!confirm('Delete this conversation?'))return;chats=chats.filter(x=>x.id!==c.id);if(current===c.id)current=chats[0]?.id||null;save();render();};row.append(name,del);el.append(row);}
}
function switchChat(id){if(controller){notice('Stop the response before switching conversations.');return;}current=id;save();render();$('sidebar').classList.remove('open');}
function fresh(){switchChat(null);$('prompt').value='';$('prompt').focus();}
function setModel(){const select=$('modelSelect');select.replaceChildren();if(!models.length){const o=make('option','',online?'No models installed':'Ollama unavailable');o.value='';select.append(o);select.disabled=true;}else{select.disabled=!!controller;const auto=make('option','','Auto · best model');auto.value='auto';select.append(auto);for(const m of models){const o=make('option','',m.name);o.value=m.name;select.append(o);}if(settings.model!=='auto'&&!models.some(m=>m.name===settings.model))settings.model='auto';select.value=settings.model;} $('routeHint').textContent=settings.model==='auto'?'Auto-selects a model for each message':'Manual model selection';$('modelCount').textContent=online?String(models.length):'—';$('sendBtn').disabled=!!controller||!online||!models.length;}
async function refresh(){
  $('connection').lastElementChild.textContent='Checking Ollama';try{const r=await fetch('/api/models');if(!r.ok)throw Error('Ollama unavailable');const data=await r.json();models=data.models||[];online=true;$('connection').lastElementChild.textContent='Ollama connected';if(!controller&&!saveError)notice();}catch{online=false;models=[];$('connection').lastElementChild.textContent='Ollama offline';notice('Start Ollama on your Mac with ollama serve, then click refresh.');}
  $('connection').firstElementChild.className='dot '+(online?'online':'offline');$('sideDot').className='dot '+(online?'online':'offline');setModel();renderModels();save();
}
let managing=false;
function modelStatus(message,error=false){
  $('modelStatus').textContent=message;
  $('modelStatus').classList.toggle('error',error);
}
function renderModels(){
  const el=$('modelList');
  el.replaceChildren();
  const query=$('filterModels').value.trim().toLowerCase();
  for(const m of models){
    const d=m.details||{};
    const details=[((m.size||0)/1e9).toFixed(2)+' GB',d.family,d.parameter_size,d.quantization_level].filter(Boolean).join(' · ');
    if(!(m.name+' '+details).toLowerCase().includes(query))continue;
    const row=make('div','model-list-item'),info=make('div'),actions=make('div','model-actions');
    const use=make('button','',settings.model===m.name?'Selected':'Use model');
    const remove=make('button','remove-model','Remove');
    use.disabled=remove.disabled=!!controller||managing;
    use.onclick=()=>{settings.model=m.name;save();setModel();$('models').close();};
    remove.onclick=()=>{
      if(confirm('Remove '+m.name+' from Ollama for all local apps? You will need to import or download it again.'))changeModel('delete',m.name);
    };
    info.append(make('strong','',m.name),make('small','',details));
    actions.append(use,remove);
    row.append(info,actions);
    el.append(row);
  }
  if(!el.childElementCount)el.append(make('p','empty-history',!online?'Start Ollama and refresh the list.':models.length?'No matching models.':'No models installed. Import a GGUF above.'));
}
$('filterModels').oninput=renderModels;
$('gguf').onchange=()=>{
  const file=$('gguf').files[0];
  if(file)$('localName').value=file.name.replace(/\.gguf$/i,'').toLowerCase().replace(/[^a-z0-9_-]+/g,'-').replace(/^[-_]+/,'').slice(0,63);
};
$('importForm').onsubmit=async event=>{
  event.preventDefault();
  const file=$('gguf').files[0];
  if(!/\.gguf$/i.test(file.name)||file.size<24||file.size>64*1024**3||await file.slice(0,4).text()!=='GGUF')return modelStatus('Choose a valid .gguf file up to 64 GiB.',true);
  changeModel('import',$('localName').value.trim(),file);
};
async function changeModel(action,name,file){
  if(managing)return;
  managing=true;
  const progress=$('uploadProgress');
  for(const input of $('importForm').elements)input.disabled=true;
  renderModels();
  modelStatus(file?'Uploading locally…':'Removing '+name+'…');
  try{
    await new Promise((resolve,reject)=>{
      const xhr=new XMLHttpRequest();
      xhr.open('POST','/api/models/'+action);
      xhr.setRequestHeader('X-Prince-Model',name);
      xhr.responseType='json';
      if(file){
        progress.hidden=false;
        progress.value=0;
        xhr.upload.onprogress=e=>{if(e.lengthComputable)progress.value=e.loaded/e.total;};
        xhr.upload.onload=()=>{progress.removeAttribute('value');modelStatus('Ollama is importing '+name+'…');};
      }
      xhr.onerror=()=>reject(Error('Connection lost. Refresh to check installed models.'));
      xhr.onload=()=>xhr.response?.ok?resolve():reject(Error(xhr.response?.error||'Model operation failed.'));
      xhr.send(file||null);
    });
    if(file){$('importForm').reset();$('importPanel').open=false;$('filterModels').value='';}
    if(!file&&settings.model===name)settings.model='auto';
    await refresh();
    modelStatus((file?'Imported ':'Removed ')+name+'.');
  }catch(error){modelStatus(error.message,true);}
  finally{
    managing=false;
    progress.hidden=true;
    for(const input of $('importForm').elements)input.disabled=false;
    renderModels();
  }
}
async function copy(str,btn){try{await navigator.clipboard.writeText(str);btn.textContent='Copied';setTimeout(()=>btn.textContent='Copy',1100);}catch{notice('Clipboard access is unavailable. Select the text to copy it manually.');}}
function inline(el,text){const parts=text.split(/(`[^`]+?`|\*\*[^*]+?\*\*)/g);for(const s of parts){if(s.startsWith('`')&&s.endsWith('`')&&s.length>2)el.append(make('code','',s.slice(1,-1)));else if(s.startsWith('**')&&s.endsWith('**')&&s.length>4)el.append(make('strong','',s.slice(2,-2)));else el.append(document.createTextNode(s));}}
function markdown(el,text){el.replaceChildren();const lines=text.split('\n');let code=null,lang='',list=null;const emitCode=()=>{const head=make('div','code-head'),btn=make('button','','Copy'),val=code.join('\n');head.append(make('span','',lang||'Code'),btn);btn.onclick=()=>copy(val,btn);const pre=make('pre'),c=make('code','',val);pre.append(c);el.append(head,pre);code=null;};for(const line of lines){if(line.startsWith('```')){if(code!==null)emitCode();else{code=[];lang=line.slice(3).trim();}list=null;continue;}if(code!==null){code.push(line);continue;}if(!line.trim()){list=null;continue;}const heading=line.match(/^(#{1,6})\s+(.*)$/),item=line.match(/^(?:[-*]\s+|(\d+)\.\s+)(.*)$/);if(item){const t=item[1]?'ol':'ul';if(!list||list.tagName.toLowerCase()!==t){list=make(t);el.append(list);}const li=make('li');inline(li,item[2]);list.append(li);continue;}list=null;const p=make(heading?(heading[1].length<=2?'h2':'h3'):line.startsWith('> ')?'blockquote':'p');inline(p,heading?heading[2]:line.startsWith('> ')?line.slice(2):line);el.append(p);}if(code!==null)emitCode();}
function messageEl(m,idx){
 const row=make('article','message '+m.role),body=make('div','message-body');
 if(m.role==='assistant'){row.append(make('div','message-avatar','✳'));const meta=make('div','message-meta',m.model==='auto'?'Selecting model…':m.model||'PrinceAI');if(m.route&&m.route!=='Manual selection')meta.append(make('span','route-badge',m.route));body.append(meta);if(m.thinking){const d=make('details'),s=make('summary','','Reasoning'),t=make('div','',m.thinking);d.append(s,t);body.append(d);}const content=make('div','content');markdown(content,m.content);if(!m.content&&controller&&active?.message===m){const phase=m.model==='auto'?'Selecting model…':m.thinking?'Reasoning…':active.received?'Generating response…':'Loading model / waiting for first token…';const status=make('span','typing',phase);status.id='livePhase';content.append(status,make('span','elapsed',' · '+Math.floor((Date.now()-active.started)/1000)+'s'));}if(m.error)content.append(make('p','notice',m.error));body.append(content);if(!controller||active?.message!==m){const tools=make('div','message-tools'),b=make('button','','Copy');b.onclick=()=>copy(m.content,b);tools.append(b);if(idx===chat()?.messages.length-1){const retry=make('button','','Regenerate');retry.disabled=!!controller;retry.onclick=()=>regenerate();tools.append(retry);}body.append(tools);}}
 else{body.textContent=m.content;}row.append(body);return row;
}
function renderMessages(){const c=chat();$('messages').replaceChildren();$('welcome').hidden=!!c?.messages.length;if(c?.messages.length)c.messages.forEach((m,i)=>$('messages').append(messageEl(m,i)));}
function render(){history();renderMessages();setModel();$('exportBtn').disabled=!chat()?.messages.length;}
function bottom(){const s=$('scroll');s.scrollTop=s.scrollHeight;}
function updateStreaming(){const s=$('scroll'),near=s.scrollHeight-s.scrollTop-s.clientHeight<120;const last=$('messages').lastElementChild;if(last&&active)last.replaceWith(messageEl(active.message,chat().messages.length-1));if(near)bottom();}
function ensureChat(text){let c=chat();if(!c){c={id:uid(),title:text.trim().replace(/\s+/g,' ').slice(0,55)||'New conversation',model:settings.model,messages:[],created:Date.now()};chats.unshift(c);current=c.id;}return c;}
async function send(text){if(controller||!text.trim())return;if(!online||!models.length){notice('Connect Ollama and select a model first.');return;}const c=ensureChat(text);c.messages.push({role:'user',content:text.trim()});$('prompt').value='';$('prompt').style.height='';await generate(c);}
async function regenerate(){if(controller||!online)return;const c=chat();if(c?.messages.at(-1)?.role==='assistant'){c.messages.pop();await generate(c);}}
async function generate(c){
 notice();const model=settings.model;c.model=model;const prompt=c.messages.filter(m=>!m.error&&m.content).map(({role,content})=>({role,content}));if(settings.system.trim())prompt.unshift({role:'system',content:settings.system.trim()});
 const m={role:'assistant',content:'',thinking:'',model};c.messages.push(m);controller=new AbortController();active={message:m,started:Date.now(),received:false};$('sendBtn').hidden=true;$('stopBtn').hidden=false;save();render();bottom();
 let timer,lastUpdate=0;const clock=setInterval(()=>{const elapsed=$('messages').lastElementChild?.querySelector('.elapsed');if(elapsed&&active)elapsed.textContent=' · '+Math.floor((Date.now()-active.started)/1000)+'s';},1000);
 const schedule=()=>{if(Date.now()-lastUpdate>70){updateStreaming();lastUpdate=Date.now();}else if(!timer)timer=setTimeout(()=>{timer=null;updateStreaming();lastUpdate=Date.now();},80);};
 try{
   const r=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model,messages:prompt,options:{num_ctx:settings.num_ctx,temperature:settings.temperature}}),signal:controller.signal});
   if(!r.ok){const j=await r.json().catch(()=>({error:'Request failed'}));throw Error(j.error||'Request failed');}
   m.model=decodeURIComponent(r.headers.get('X-Prince-Model')||model);m.route=decodeURIComponent(r.headers.get('X-Prince-Route')||'');updateStreaming();
   const reader=r.body.getReader(),decoder=new TextDecoder();let buffer='',doneFlag=false;
   const consume=line=>{if(!line.trim())return;const j=JSON.parse(line);if(j.error)throw Error(j.error);if(j.message)active.received=true;m.content+=j.message?.content||'';m.thinking+=j.message?.thinking||'';if(j.done)doneFlag=true;};
   try {while(true){const {value,done}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});const lines=buffer.split('\n');buffer=lines.pop();for(const line of lines)consume(line);schedule();}buffer+=decoder.decode();if(buffer.trim())consume(buffer);if(!doneFlag)throw Error('Response interrupted. Try regenerating.');}finally{await reader.cancel().catch(()=>{});}
 }catch(e){if(e.name==='AbortError'){m.error='Response stopped.';}else{m.error=e.message;notice(e.message);}}
 finally{clearTimeout(timer);clearInterval(clock);controller=null;active=null;$('sendBtn').hidden=false;$('stopBtn').hidden=true;save();render();}
}
$('composer').addEventListener('submit',e=>{e.preventDefault();send($('prompt').value);});$('prompt').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();if(!controller)send($('prompt').value);}});$('prompt').addEventListener('input',()=>{$('prompt').style.height='auto';$('prompt').style.height=Math.min(180,$('prompt').scrollHeight)+'px';});$('stopBtn').onclick=()=>controller?.abort();$('newChat').onclick=fresh;$('search').oninput=history;$('refresh').onclick=refresh;$('refreshModels').onclick=refresh;$('modelSelect').onchange=()=>{settings.model=$('modelSelect').value;save();setModel();};$('modelsBtn').onclick=()=>{renderModels();$('models').showModal();};$('menuBtn').onclick=()=>$('sidebar').classList.add('open');$('collapse').onclick=()=>$('sidebar').classList.remove('open');document.querySelectorAll('[data-prompt]').forEach(b=>b.onclick=()=>{$('prompt').value=b.dataset.prompt;$('prompt').focus();});$('settingsBtn').onclick=()=>{$('theme').value=settings.theme;$('context').value=settings.num_ctx;$('temp').value=settings.temperature;$('tempValue').textContent=settings.temperature;$('system').value=settings.system;$('settings').showModal();};$('temp').oninput=()=>{$('tempValue').textContent=$('temp').value;};$('saveSettings').onclick=()=>{settings.theme=$('theme').value;settings.num_ctx=Number($('context').value);settings.temperature=Number($('temp').value);settings.system=$('system').value;setTheme();save();$('settings').close();};document.querySelectorAll('.close-dialog').forEach(b=>b.onclick=()=>b.closest('dialog').close());$('exportBtn').onclick=()=>{const c=chat();if(!c)return;const text='# '+c.title+'\n\n'+c.messages.map(m=>'## '+(m.role==='user'?'Sanam':m.model||'Assistant')+'\n\n'+m.content).join('\n\n');const url=URL.createObjectURL(new Blob([text],{type:'text/markdown'})),a=make('a');a.href=url;a.download='princeai-chat.md';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};document.addEventListener('keydown',e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();fresh();}});
setTheme();render();refresh();
