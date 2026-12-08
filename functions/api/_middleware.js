const OK=["null","file://","https://appassets.androidplatform.net","http://localhost","https://localhost","capacitor://localhost","https://aethonforge.pages.dev"];
function cors(req){const o=req.headers.get("origin")||"";const own=/^https:\/\/([a-z0-9-]+\.)?aethonforge\.pages\.dev$/.test(o);
 return (OK.indexOf(o)>=0||own)?{"access-control-allow-origin":o,"vary":"Origin","access-control-allow-methods":"GET, POST, OPTIONS","access-control-allow-headers":"content-type, authorization","access-control-max-age":"86400"}:{"vary":"Origin"}}
export async function onRequest({request,next}){
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors(request)});
 const r=await next();const h=new Headers(r.headers);const c=cors(request);for(const k in c)h.set(k,c[k]);
 return new Response(r.body,{status:r.status,headers:h});
}
