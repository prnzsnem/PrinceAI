// Deterministic, local-only model router. No second LLM or external service.
const categories={
  code:{label:'Coding',preferred:[/qwen.*coder/i,/coder|codellama|starcoder|codegemma|devstral/i,/qwen/i,/deepseek/i,/llama/i]},
  reasoning:{label:'Reasoning',preferred:[/deepseek[-_:. ]?r1|deepseek.*distill/i,/reason|qwq|gpt-oss/i,/qwen/i,/llama/i]},
  fast:{label:'Quick answer',preferred:[/llama[-_.: ]?3[._ ]?2.*3b/i,/llama.*3b/i,/\b(?:1|1\.5|2|3|4)b\b/i,/qwen/i,/llama/i]},
  general:{label:'General conversation',preferred:[/qwen(?!.*coder)/i,/gemma(?!.*code)/i,/llama/i,/mistral/i,/deepseek/i]}
};
function detect(text){
  const s=text.trim().toLowerCase();
  if(!s)return 'general';
  // A writing request about a technical subject is not necessarily a coding task.
  const writing=/\b(?:write|draft|compose|rewrite|polish|caption|translate|summarize|summarise)\b.{0,50}\b(?:email|letter|message|caption|description|article|post|story|paragraph|text|poem|lyrics|summary|script for (?:a )?(?:video|reel))\b/.test(s)||/\b(?:translate|summari[sz]e|proofread)\b/.test(s);
  const codeLiteral=/```|\b(?:syntaxerror|typeerror|referenceerror|traceback|stack trace|segmentation fault|npm err|git push)\b|\b(?:select\s+.+\s+from|function\s+\w+\s*\(|class\s+\w+\s*\{|console\.log\s*\()/.test(s);
  const codeWords=/\b(?:code|coding|programming|program|function|class|component|algorithm|regex|api|endpoint|database|query|sql|javascript|typescript|python|php|laravel|angular|react|vue|node(?:\.js)?|java|kotlin|swift|rust|html|css|docker|git|terminal|bash|shell|debug|bug|refactor|compile|unit test|repository|migration|authentication)\b/.test(s);
  const codeAction=/\b(?:write|build|create|generate|implement|debug|fix|review|refactor|develop|design|install|configure|run|deploy|test|optimi[sz]e|integrate|explain|how (?:to|do i)|help me)\b/.test(s);
  if(codeLiteral||(!writing&&codeWords&&(/\b(?:debug|refactor|syntax|bug|code review)\b/.test(s)||codeAction)))return 'code';
  if(writing)return 'general';
  const math=/\b(?:solve|equation|algebra|calculus|integral|derivative|probability|statistics|theorem|prove|math|mathematics|calculate|arithmetic|logic puzzle|logical reasoning|step[- ]by[- ]step|reasoning|analy[sz]e|compare|tradeoffs?|trade[- ]offs?|evaluate|strateg(?:y|ic)|complex problem|deduce|why does|plan)\b/.test(s)||/\d+\s*[+*/÷×=-]\s*\d+/.test(s);
  if(math)return 'reasoning';
  if(s.length<=90&&(/^(?:hi|hello|hey|good morning|good evening|thanks|thank you|bye|goodbye|ok(?:ay)?|yes|no|how are you|what is your name)[!.?\s]*$/.test(s)||/^(?:quick answer|briefly|in one sentence|one word answer)\b/.test(s)))return 'fast';
  return 'general';
}
function contextualCategory(messages){
 const user=messages.filter(m=>m?.role==='user'&&typeof m.content==='string');
 const last=user.at(-1)?.content||'';
 let category=detect(last);
 // Short referential followups should inherit the preceding task, not restart a conversation.
 const dependent=/^(?:and\b|also\b|now\b|continue\b|go on\b|do (?:it|that|the same)\b|what about\b|how about\b|make (?:it|that|this)\b|fix (?:it|that|this)\b|explain (?:it|that|this|more)\b|give me (?:more|another example)\b|show me (?:the|an) example\b|try again\b|yes\b|okay\b)/i.test(last.trim());
 if(last.length<160&&dependent&&(category==='general'||category==='fast')){
   for(let i=user.length-2;i>=Math.max(0,user.length-5);i--){const prior=detect(user[i].content);if(prior==='code'||prior==='reasoning')return prior;if(user[i].content.length>160)break;}
 }
 return category;
}
export function chooseModel(messages,installed){
 const names=[...new Set((Array.isArray(installed)?installed:[]).filter(m=>m&&typeof m==='object'&&!m.remote_model&&!m.remote_host).map(m=>m.name||m.model).filter(n=>typeof n==='string'&&n.length>0&&!/(:cloud|[-.]cloud)(?:$|[-:])/i.test(n)&&!/(?:embed|rerank|sentence-transformer|whisper|phonon)/i.test(n)))];
 if(!names.length)return null;
 const category=contextualCategory(Array.isArray(messages)?messages:[]);
 const conf=categories[category];
 for(let i=0;i<conf.preferred.length;i++){const model=names.find(n=>conf.preferred[i].test(n));if(model)return {model,category,reason:conf.label+(i>0?' (available alternative)':'')};}
 return {model:names[0],category,reason:conf.label+' (available fallback)'};
}
