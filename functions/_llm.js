// Shared model access. Primary: Gemini (free tier key, secret GEMINI_API_KEY). Fallback: Workers AI (free daily allowance).
export const H={"content-type":"application/json","cache-control":"no-store"};
const buckets={};
// Per-visitor limit (best effort, per isolate) plus a global daily cap per bucket so the free quota is never exceeded.
export function limit(request,perHour,dailyCap,bucket){
  const B=buckets[bucket||"m"]||(buckets[bucket||"m"]={hits:new Map(),day:"",n:0});
  const ip=request.headers.get("cf-connecting-ip")||"x",now=Date.now(),d=new Date().toISOString().slice(0,10);
  if(d!==B.day){B.day=d;B.n=0;B.hits.clear()}
  const a=(B.hits.get(ip)||[]).filter(t=>now-t<3600e3);
  if(a.length>=perHour)return "rate";
  if(B.n>=dailyCap)return "busy";
  a.push(now);B.hits.set(ip,a);B.n++;return null;
}
export const hasAI=env=>!!(env.GEMINI_API_KEY||env.AI||OAI.some(p=>p.keyless||env[p.k]));
const MODELS=["gemini-3.6-flash","gemini-3.1-flash-lite"];
async function gemini(env,system,user,json,maxTokens,tmo,think,lite){
  let err;
  for(const m of (lite?["gemini-3.1-flash-lite"]:MODELS)){
    try{
      const r=await fetch("https://generativelanguage.googleapis.com/v1beta/models/"+m+":generateContent",{method:"POST",headers:{"content-type":"application/json","x-goog-api-key":env.GEMINI_API_KEY},signal:AbortSignal.timeout(tmo||45000),
        body:JSON.stringify({systemInstruction:{parts:[{text:system}]},contents:[{role:"user",parts:[{text:user}]}],generationConfig:{temperature:json?0.3:0.5,maxOutputTokens:maxTokens||4000,...(json?{responseMimeType:"application/json"}:{}),...(think?{thinkingConfig:{thinkingLevel:think}}:{})}})});
      if(!r.ok){err=r.status;continue}
      const j=await r.json();const t=j.candidates&&j.candidates[0]&&j.candidates[0].content&&j.candidates[0].content.parts&&j.candidates[0].content.parts.map(p=>p.text||"").join("");
      if(t)return {t:t,finish:(j.candidates&&j.candidates[0]&&j.candidates[0].finishReason)||""};
    }catch(e){err=e}
  }
  const ge=new Error("gemini "+err);ge.status=typeof err==="number"?err:0;throw ge;
}
/* Spend rows: one per Workers AI call, with the neurons the response reported. Posts to the fleet
   collector on datum-tr, which writes them to the Analytics Engine dataset ai_spend. Fire and forget:
   accounting never breaks a reply. Copy of aethongroup/ai-spend spend.js, inlined because these
   Pages Functions have no shared package. */
function spendAI(product, model, route, result) {
  try {
    const n = result && result.usage && Number(result.usage.neurons);
    const body = JSON.stringify({ product: product, model: String(model || ''), route: route, neurons: Number.isFinite(n) && n > 0 ? n : 0 });
    fetch('https://datum-tr.aethongroup.workers.dev/spend', { method: 'POST', headers: { 'content-type': 'application/json' }, body }).catch(function () {});
  } catch (e) { /* accounting never breaks a reply */ }
}

async function workers(env,system,user,maxTokens){
  const r=await env.AI.run("@cf/meta/llama-3.1-8b-instruct",{messages:[{role:"system",content:system},{role:"user",content:user}],max_tokens:Math.min(maxTokens||1400,2000),temperature:0.4});
  spendAI('forge', '@cf/meta/llama-3.1-8b-instruct', 'llm', r);
  return (r.response||"").trim();
}
export async function llm(env,system,user,{json=true,maxTokens=2000}={}){
  // A failure must reach the page with its kind, not as one anonymous "fail": a person told "nothing
  // changed" when the model is down will retry the same instruction forever and read the app as broken.
  let quota=false;
  const note=e=>{const st=(e&&e.status)||0,m=String(e&&e.message||"");if(st===429||/429|quota|RESOURCE_EXHAUSTED|rate.?limit/i.test(m))quota=true};
  if(env.GEMINI_API_KEY){try{const g=await gemini(env,system,user,json,maxTokens);return {text:g.t,via:"gemini",finish:g.finish}}catch(e){note(e)}}
  try{return await llmAny(env,system,user,{json,maxTokens})}catch(e){note(e);const x=new Error(String(e&&e.message||"fail"));x.quota=quota;throw x}
}
export function parseJSON(t){const i=t.indexOf("{"),j=t.lastIndexOf("}");if(i<0||j<0)throw 0;return JSON.parse(t.slice(i,j+1))}

export async function llmG(env,system,user,{maxTokens=16000,tmo=90000,json=false,think,lite=false}={}){if(!env.GEMINI_API_KEY)throw new Error("off");const g=await gemini(env,system,user,json,maxTokens,tmo,think,lite);return {text:g.t,finish:g.finish,via:"gemini"}}

// Optional provider: Meta Muse via Meta Model API (OpenAI-compatible). Off unless the secret MUSE_API_KEY exists AND the visitor picks it. Gemini stays the default and the fallback.
async function muse(env,system,user,maxTokens,tmo){
  const body={model:"muse-spark-1.3",messages:[{role:"developer",content:system},{role:"user",content:user}],reasoning_effort:"low",max_completion_tokens:maxTokens||16000};
  let r=await fetch("https://api.meta.ai/v1/chat/completions",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+env.MUSE_API_KEY},signal:AbortSignal.timeout(tmo||90000),body:JSON.stringify(body)});
  if(r.status===400){delete body.max_completion_tokens;r=await fetch("https://api.meta.ai/v1/chat/completions",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+env.MUSE_API_KEY},signal:AbortSignal.timeout(tmo||90000),body:JSON.stringify(body)})}
  if(!r.ok)throw new Error("muse "+r.status);
  const j=await r.json();const t=j.choices&&j.choices[0]&&j.choices[0].message&&j.choices[0].message.content;
  if(!t)throw new Error("muse empty");return t;
}
export const LUCID_ON=true;
export const lucidReady=env=>LUCID_ON||env.LUCID_ON==="1";
async function lucid(system,user,tmo){
  const c=new AbortController(),t=setTimeout(()=>c.abort(),tmo||100000);
  try{
    const r=await fetch("https://lucid-aethon.pages.dev/api/chat",{method:"POST",signal:c.signal,headers:{"content-type":"application/json"},body:JSON.stringify({messages:[{role:"system",content:system},{role:"user",content:user}],mode:"smart"})});
    if(!r.ok)throw new Error("lucid "+r.status);
    const txt=await r.text();let out="";
    for(const line of txt.split("\n")){if(!line.startsWith("data:"))continue;const d=line.slice(5).trim();if(d==="[DONE]")break;try{const j=JSON.parse(d);const x=j.response!=null?j.response:(j.choices&&j.choices[0]&&j.choices[0].delta&&j.choices[0].delta.content);if(x!=null&&typeof x!=="object")out+=String(x)}catch(e){}}
    if(!out||!/@@FILE\s/.test(out)||/charset=["']?UTF-["'> ]/i.test(out))throw new Error("lucid bad output");
    return out;
  }finally{clearTimeout(t)}
}
// Free GPT-class option: OpenAI open-weight gpt-oss-120b on Cloudflare Workers AI (Forge's own binding, free daily quota).
export async function gptoss(env,system,user,maxTokens){
  if(!env.AI)throw new Error("no ai");
  const r=await env.AI.run("@cf/openai/gpt-oss-120b",{messages:[{role:"system",content:system},{role:"user",content:user}],max_tokens:Math.min(maxTokens||16000,24000)});
  spendAI('forge', '@cf/openai/gpt-oss-120b', 'gptoss', r);
  const x=r&&r.choices&&r.choices[0]&&r.choices[0].message&&r.choices[0].message.content;
  if(typeof x!=="string"||!x.trim())throw new Error("gptoss empty");return x;
}
let museDay="",museN=0;
export const museReady=env=>!!env.MUSE_API_KEY;
// Free-tier providers with an OpenAI-compatible API. Each is used only if its secret exists. Model ids can be overridden with <NAME>_MODEL.
const OAI=[
 {k:"GROQ_API_KEY",url:"https://api.groq.com/openai/v1/chat/completions",model:"openai/gpt-oss-120b",id:"p1"},
 {k:"CEREBRAS_API_KEY",url:"https://api.cerebras.ai/v1/chat/completions",model:"llama-3.3-70b",id:"p2"},
 {k:"OPENROUTER_API_KEY",url:"https://openrouter.ai/api/v1/chat/completions",model:"meta-llama/llama-3.3-70b-instruct:free",id:"p3"},
 {k:"MISTRAL_API_KEY",url:"https://api.mistral.ai/v1/chat/completions",model:"mistral-small-latest",id:"p4"},
 {k:"SAMBANOVA_API_KEY",url:"https://api.sambanova.ai/v1/chat/completions",model:"Meta-Llama-3.3-70B-Instruct",id:"p5"},
 {k:"COHERE_API_KEY",url:"https://api.cohere.ai/compatibility/v1/chat/completions",model:"command-a-03-2025",id:"p8"},
 {k:"GOOGLE2_API_KEY",url:"https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",model:"gemini-2.5-flash",id:"p9"},
 {k:"",url:"https://text.pollinations.ai/openai",model:"openai",id:"p0",keyless:1},
];
export const providerCount=env=>OAI.filter(p=>p.keyless||env[p.k]).length;
const cool={}; // provider id -> time until which it is skipped after a rate limit
async function oai(env,p,system,user,maxTokens,tmo){
  const r=await fetch(p.url,{method:"POST",signal:AbortSignal.timeout(tmo||60000),headers:p.keyless?{"content-type":"application/json"}:{"content-type":"application/json",authorization:"Bearer "+env[p.k]},body:JSON.stringify({model:(p.k&&p.k.endsWith("_API_KEY")&&env[p.k.replace("_API_KEY","_MODEL")])||p.model,messages:[{role:"system",content:system},{role:"user",content:user}],max_tokens:Math.min(maxTokens||8000,8000),temperature:0.4})});
  if(r.status===429||r.status===402||r.status===403)cool[p.id]=Date.now()+(r.status===429?120000:3600000);
  if(!r.ok){if(!cool[p.id]||cool[p.id]<Date.now())cool[p.id]=Date.now()+30000;{let b="";try{b=""}catch(e){}throw new Error(p.id+" "+r.status+" "+b)}}
  const j=await r.json();const x=j.choices&&j.choices[0]&&j.choices[0].message&&j.choices[0].message.content;
  if(typeof x!=="string"||!x.trim())throw new Error(p.id+" empty");return x;
}
let lastVia="";
async function viaProviders(env,system,user,opts,needFiles){
  for(const p of OAI){
    if((!p.keyless&&!env[p.k])||(cool[p.id]||0)>Date.now())continue;
    try{const x=await oai(env,p,system,user,opts.maxTokens,Math.min(opts.tmo||60000,60000));if(needFiles&&!/@@FILE\s/.test(x))continue;lastVia=p.id;return x}catch(e){cool[p.id]=Math.max(cool[p.id]||0,Date.now()+30000)}
  }
  return null;
}
export async function llmP(env,system,user,opts,provider){
  const cap=parseInt(env.MUSE_DAILY_CAP||"40",10),d=new Date().toISOString().slice(0,10);
  if(d!==museDay){museDay=d;museN=0}
  if(provider==="muse"&&env.MUSE_API_KEY&&museN<cap){
    museN++;
    try{return {text:await muse(env,system,user,opts.maxTokens,opts.tmo),via:"muse"}}catch(e){}
  }
  let last;
  try{const g=await llmG(env,system,user,opts);g.via="primary";return g}catch(e){last=e}
  const x=await viaProviders(env,system,user,opts,true);if(x)return {text:x,via:"alt"};
  if(lucidReady(env)){try{return {text:await lucid(system,user,opts.tmo),via:"alt"}}catch(e2){}}
  if(env.AI){return {text:await gptoss(env,system,user,opts.maxTokens),via:"alt"}}
  throw last;
}
// Small JSON/text calls (chat edits, translate): same chain, no file-format requirement.
export async function llmAny(env,system,user,opts){
  opts=opts||{};
  if(env.GEMINI_API_KEY){try{const g=await gemini(env,system,user,!!opts.json,opts.maxTokens||2000,opts.tmo,opts.think,opts.lite);return {text:g.t,via:"primary",finish:g.finish}}catch(e){}}
  const x=await viaProviders(env,system,user,opts,false);if(x)return {text:x,via:"alt"};
  if(env.AI)return {text:await workers(env,system,user,opts.maxTokens),via:"alt"};
  throw new Error("off");
}

// Health probe: one tiny call through a single backend (by slot id), so each backend can be checked on its own. Returns only ok/status, never names.
export async function probe(env,id){
  const p=OAI.find(x=>x.id===id);
  if(!p||(!p.keyless&&!env[p.k]))return {id,state:"off"};
  try{const x=await oai(env,p,"Reply with the single word: ok","ping",400,25000);return {id,state:"live",len:x.length}}catch(e){return {id,state:"fail",err:String(e.message||e)}}
}
export const slots=env=>OAI.map(p=>({id:p.id,on:!!(p.keyless||env[p.k])}));

export async function listModels(env,id){
  const p=OAI.find(x=>x.id===id);if(!p||!env[p.k])return {id,state:"off"};
  try{const r=await fetch(p.url.replace("/chat/completions","/models"),{headers:{authorization:"Bearer "+env[p.k]},signal:AbortSignal.timeout(15000)});const t=await r.text();return {id,status:r.status,body:(()=>{try{return JSON.stringify(JSON.parse(t).data.map(m=>m.id))}catch(e){return t.slice(0,300)}})()}}catch(e){return {id,err:String(e)}}
}

// Fallback self-test: skips the primary model and runs the real fallback chain once. Returns which slot answered.
export async function chainTest(env){
  lastVia="";const x=await viaProviders(env,"Answer in one short sentence.","What is 2+2?",{maxTokens:600,tmo:30000},false);
  if(x)return {via:lastVia,text:x.slice(0,80)};
  if(env.AI){try{const t=await workers(env,"Answer in one short sentence.","What is 2+2?",60);return {via:"cf",text:t.slice(0,80)}}catch(e){}}
  return {via:"none"};
}
