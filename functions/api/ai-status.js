import {chainTest,listModels,hasAI,probe,slots,limit,H} from "../_llm.js";
export async function onRequestGet({env,request}){
  const u=new URL(request.url),id=u.searchParams.get("probe");
  if(u.searchParams.get("chain")){if(limit(request,10,100,"probe"))return new Response("{}",{status:429,headers:H});return new Response(JSON.stringify(await chainTest(env)),{headers:H})}
  if(id){if(limit(request,20,300,"probe"))return new Response(JSON.stringify({error:"rate"}),{status:429,headers:H});return new Response(JSON.stringify(await probe(env,id)),{headers:H})}
  return new Response(JSON.stringify({ok:hasAI(env),backends:slots(env).filter(x=>x.on).length}),{headers:H});
}
