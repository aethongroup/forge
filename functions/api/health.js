// Health: real JSON, never the SPA's HTML. A monitor that gets 200 with a page learns nothing, so an
// outage and a healthy site look identical from outside.
// The build id is read from the deployed sw.js of this same deployment, not from a constant: a health
// field that lies is worse than one that is missing.
const H={"content-type":"application/json; charset=utf-8","cache-control":"no-store"};
export async function onRequestGet({env,request}){
  let build="",assets=false;
  try{
    const r=await env.ASSETS.fetch(new URL("/sw.js",request.url));
    assets=r.ok;
    const m=/forge-v([0-9a-z]+)/.exec(await r.text());
    build=m?("v"+m[1]):"";
  }catch(e){}
  const body={ok:!!build,service:"forge",build};
  if(!assets)body.assets=false;
  return new Response(JSON.stringify(body),{status:build?200:503,headers:H});
}
