/* Orders: the storefront records the order, the panel reads it, and only the owner's key can read.
   This drives the real worker code (publish/publish-worker.js) against a real SQLite database, so the
   SQL is exercised rather than the shape of the source. A check that only greps for "/order" would pass
   on a route that answers 404. */
import('node:sqlite').then(async sqlite=>{
const fs=require('fs'),path=require('path'),assert=require('assert');
let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++};
const db=new sqlite.DatabaseSync(':memory:');
const shim={exec(sql,...p){const st=db.prepare(sql);const rows=st.all(...p.map(v=>v===undefined?null:v));
  const out=rows.map(r=>Object.assign({},r));
  /* the Durable Object reads rows as iterables of plain objects; node:sqlite returns null-prototype ones */
  return out}};
const mod=await import(path.join(process.cwd(),'publish','publish-worker.js'));
const env={RL_LIMIT:'0'};
const st=new mod.Store({storage:{sql:shim}},env);

const pub=await st.publish({ip:'t',name:'Store',files:[{path:'index.html',text:'<h1>hi</h1>',b64:null}]});
ok(pub.ok===true,'a store publishes ('+(pub.id||'')+')');
const id=pub.id,key=pub.key;

const o1=await st.order({ip:'a',id:id,customer:'Mona',items:'2 x mug',total:150});
ok(o1.ok===true,'an order from the storefront is accepted');
await st.order({ip:'a',id:id,customer:'Ali',items:'1 x plate',total:80});

const bad=await st.orders({id:id,key:'not-the-key'});
ok(bad.ok===false&&bad.status===403,'a wrong key cannot read the orders ('+bad.error+')');
const none=await st.orders({id:id,key:''});
ok(none.ok===false,'no key cannot read the orders');

const mine=await st.orders({id:id,key:key});
ok(mine.ok===true&&mine.orders.length===2,'the owner reads both orders ('+(mine.orders&&mine.orders.length)+')');
ok(mine.new===2,'both count as new before they are opened ('+mine.new+')');
ok(mine.orders[0].customer==='Ali'&&mine.orders[1].customer==='Mona','newest order first ('+mine.orders.map(o=>o.customer).join(',')+')');
ok(mine.orders[0].total===80,'the total is kept ('+mine.orders[0].total+')');

const seen=await st.ordersSeen({id:id,key:key,oids:[mine.orders[0].oid]});
ok(seen.ok===true,'opening the list marks what was shown');
const after=await st.orders({id:id,key:key});
ok(after.new===1,'one order is still new, one is not ('+after.new+')');
ok(after.orders.length===2,'marking seen does not delete anything ('+after.orders.length+')');

const ghost=await st.order({ip:'a',id:'aaaaaaaaaa',customer:'x',items:'y',total:1});
ok(ghost.ok===false&&ghost.status===404,'an order for a store that does not exist is refused');

const long=await st.order({ip:'b',id:id,customer:'C'.repeat(500),items:'I'.repeat(5000),total:10});
ok(long.ok===true,'a very long order is still accepted');
const capped=await st.orders({id:id,key:key});
ok(capped.orders.length===3,'the long order was stored, so the caps are measured on a real row ('+capped.orders.length+')');
const longest=Math.max.apply(null,capped.orders.map(o=>o.customer.length));
const longestItems=Math.max.apply(null,capped.orders.map(o=>o.items.length));
ok(longest===80,'the customer name is capped at 80 characters (longest stored '+longest+')');
ok(longestItems===600,'the item list is capped at 600 characters (longest stored '+longestItems+')');

/* the page side: the storefront must post the order, and the panel must ask for the count when it draws */
const page=fs.readFileSync(path.join(process.cwd(),'public','index.html'),'utf8');
ok(/location\.origin\+'\/order'/.test(page),'the storefront posts the order to the server it is served from');
ok(/function orderBadge\(/.test(page)&&/fvstt_orders/.test(page),'the Orders tab carries the count');
ok(/\/orders-seen/.test(page),'opening the list marks the orders seen');
const drawBody=page.slice(page.indexOf('function draw(which)'),page.indexOf('function drawProducts('));
ok(/orderBadge\(\)/.test(drawBody),'the badge is asked for whenever the panel draws');

console.log(fails?('ORDERS CHECK FAILED ('+fails+')'):'ORDERS CHECK PASSED');
process.exit(fails?1:0);
});
