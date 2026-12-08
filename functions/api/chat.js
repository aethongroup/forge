import {H,limit,hasAI,llm,parseJSON} from "../_llm.js";
const SECS="hero,features,about,steps,stats,pricing,testimonials,faq,cta,contact,gallery,links";
export async function onRequestPost({request,env}){
  if(!hasAI(env))return new Response('{"error":"off"}',{status:503,headers:H});
  const lm=limit(request,60,1500);if(lm)return new Response(JSON.stringify({error:lm}),{status:429,headers:H});
  let b;try{b=await request.json()}catch(e){return new Response('{"error":"bad"}',{status:400,headers:H})}
  const msg=String(b.message||"").slice(0,400);if(!msg)return new Response('{"error":"bad"}',{status:400,headers:H});
  const ctx=JSON.stringify(b.ctx||{}).slice(0,1500);
  const sys="You convert ONE website-editing instruction (English or Arabic) into JSON actions. Reply with ONLY JSON: {\"actions\":[...]}. Allowed actions: "+
  "{\"op\":\"setName\",\"value\":str} {\"op\":\"setColor\",\"value\":\"#rrggbb\"} {\"op\":\"setStyle\",\"value\":\"dark|light|bold|warm|ocean\"} {\"op\":\"setFont\",\"value\":\"sans|serif|round\"} {\"op\":\"setRadius\",\"value\":\"sq|md|lg\"} {\"op\":\"setLang\",\"value\":\"en|ar\"} {\"op\":\"setContact\",\"value\":str} {\"op\":\"setLayout\",\"value\":\"left|center|split\"} "+
  "{\"op\":\"setText\",\"section\":S,\"field\":\"title|sub|cta|link|text\",\"value\":str} {\"op\":\"setItem\",\"section\":S,\"index\":int(0-based),\"part\":0|1|2,\"value\":str} {\"op\":\"addSection\",\"section\":S,\"count\":int,\"items\":[str]} {\"op\":\"removeSection\",\"section\":S} {\"op\":\"moveSection\",\"section\":S,\"dir\":\"up|down|top|bottom\"} {\"op\":\"addItem\",\"section\":S,\"item\":[str,str,str]} {\"op\":\"addPage\",\"title\":str} {\"op\":\"removePage\",\"title\":str} {\"op\":\"renamePage\",\"from\":str,\"to\":str}. "+
  "S is one of: "+SECS+". RULES: do only what the user asked. Copy any text values exactly as the user wrote them. Never invent titles, texts, prices or items: omit \"items\"/\"value\" if the user did not give them. If the instruction is unclear or not an edit, reply {\"actions\":[]}. Site context: "+ctx;
  try{
    const r=await llm(env,sys,msg,{maxTokens:600});
    const o=parseJSON(r.text);
    return new Response(JSON.stringify({actions:Array.isArray(o.actions)?o.actions.slice(0,8):[]}),{headers:H});
  }catch(e){return new Response('{"error":"fail"}',{status:502,headers:H})}
}
