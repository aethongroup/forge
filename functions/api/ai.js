import {H,limit,hasAI,llm,parseJSON} from "../_llm.js";
// One retry, a fresh call, because the failure mode is a truncated or unparsable answer rather than a
// broken model: asking again is what fixes it. The raw text is logged on every failure so the cause is
// read from evidence, never guessed, and ?debug=1 hands the same text back for a failing call.
export async function onRequestPost({request,env}){
  if(!hasAI(env))return new Response('{"error":"off"}',{status:503,headers:H});
  const lm=limit(request,12,400);if(lm)return new Response(JSON.stringify({error:lm}),{status:429,headers:H});
  const debug=new URL(request.url).searchParams.get("debug")==="1";
  let b;try{b=await request.json()}catch(e){return new Response('{"error":"bad"}',{status:400,headers:H}) }
  const name=String(b.name||"").slice(0,60),desc=String(b.desc||"").slice(0,600),type=String(b.type||"business").slice(0,20),lang=String(b.langName||"English").replace(/[^A-Za-z ]/g,"").slice(0,20)||"English";
  if(!name||!desc)return new Response('{"error":"bad"}',{status:400,headers:H});
  const sys="You write website copy. Reply with ONLY valid JSON, no markdown. Schema: {\"hero\":{\"title\":str,\"sub\":str,\"cta\":str},\"features\":[{\"t\":str,\"d\":str}] (3 to 6),\"about\":str,\"steps\":[{\"t\":str,\"d\":str}] (3),\"faq\":[{\"t\":str,\"d\":str}] (4),\"testimonials\":[{\"t\":str,\"d\":str}] (3)}. Write in "+lang+". Short, concrete, no hype, no invented facts, prices or numbers. Testimonial d is a generic label like 'Customer'.";
  const ask="Business name: "+name+"\nType: "+type+"\nDescription: "+desc;
  // 2500 tokens was too few for this schema: about 40% of first attempts came back cut off mid-array.
  // The ceiling now starts at 6000, and a reply that hits the limit is treated as a failure worth a
  // fresh call at a higher ceiling, so truncation never reaches the parser. The retry is the net.
  const CEILINGS=[6000,9000];
  let last=null,out=null,tries=0,firstFail=null;
  for(let k=0;k<CEILINGS.length&&!out;k++){
    tries++;
    try{
      const r=await llm(env,sys,ask,{maxTokens:CEILINGS[k]});
      const text=String((r&&r.text)||"");
      const finish=String((r&&r.finish)||"");
      last={via:(r&&r.via)||"unknown",text:text,len:text.length,threw:null,finish:finish,max:CEILINGS[k]};
      if(/MAX_TOKENS|length/i.test(finish)){
        if(!firstFail)firstFail={via:last.via,len:text.length,text:text,threw:"truncated at "+CEILINGS[k]+" tokens"};
        last.threw="truncated at "+CEILINGS[k]+" tokens";
        continue;
      }
      const o=parseJSON(text);
      if(o&&o.hero&&Array.isArray(o.features))out=o;
      else if(!firstFail)firstFail={via:last.via,len:text.length,text:text,threw:"unparsable"};
    }catch(e){
      const th=String((e&&e.message)||e).slice(0,300);
      if(!firstFail)firstFail={via:(last&&last.via)||"error",len:0,text:(last&&last.text)||"",threw:th};
      last={via:(last&&last.via)||"error",text:(last&&last.text)||"",len:0,threw:th,finish:(last&&last.finish)||""};
    }
  }
  if(out){
    if(debug&&firstFail)try{console.log(JSON.stringify({ev:"ai-copy-retry",via:firstFail.via,len:firstFail.len,threw:firstFail.threw||null,raw:(firstFail.text||"").slice(0,900)}))}catch(e){}
    return new Response(JSON.stringify(debug?Object.assign({_tries:tries,_via:last&&last.via,_firstFail:firstFail?{via:firstFail.via,len:firstFail.len,threw:firstFail.threw||null,raw:(firstFail.text||"").slice(0,600)}:null,_finish:last&&last.finish,_max:last&&last.max},out):out),{headers:H});
  }
  const why=last&&last.threw?"model":"copy";
  try{console.log(JSON.stringify({ev:"ai-copy-fail",why:why,tries:tries,via:last&&last.via,len:last&&last.len,raw:((last&&last.text)||"").slice(0,900),threw:last&&last.threw}))}catch(e){}
  const body={error:why,message:why==="model"?"Forge AI is unavailable right now. Try again in a moment.":"Forge AI could not write usable copy this time. Try again."};
  if(debug){body.raw=((last&&last.text)||"").slice(0,1200);body.via=last&&last.via;body.tries=tries;body.threw=last&&last.threw}
  return new Response(JSON.stringify(body),{status:502,headers:H});
}
