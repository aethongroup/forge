# Forge publish worker: one-time purge of two test sites

Attached: `publish-worker.js` (deployable source, with the purge route in it) and `wrangler.toml`.

Script name: `forge-publish`
Account id: `958e5017e0e74e6858938ea978382ae9` (passed as `CLOUDFLARE_ACCOUNT_ID`; wrangler.toml carries no account id)
Worker origin: `https://forge-publish.aethongroup.workers.dev`
Storage: one SQLite-backed Durable Object, binding `STORE`, object name `main`, tables `sites(id,keyhash,name,created,updated)`, `files(id,path,text,b64)`, `rl(ip,hour,n)`.

The two ids to remove, exactly:
- `33074097b4`  -> https://forge-publish.aethongroup.workers.dev/s/33074097b4/
- `9ce1ccbedb`  -> https://forge-publish.aethongroup.workers.dev/s/9ce1ccbedb/
Both return 200 right now.

## What was added to the worker (nothing else changed)

In the `Store` class:

    async list(){return{ok:true,ids:[...this.sql.exec("SELECT id FROM sites ORDER BY id")].map(r=>r.id)}}
    async purge2(){const ids=["33074097b4","9ce1ccbedb"];const b=(await this.list()).ids;
     for(const id of ids){this.sql.exec("DELETE FROM files WHERE id=?",id);this.sql.exec("DELETE FROM sites WHERE id=?",id)}
     const a=(await this.list()).ids;return{ok:true,before:b,after:a,removed:b.filter(x=>ids.indexOf(x)>=0)}}

In the default export, before the `/health` branch:

    if(u.pathname==="/__list")return json(env,req,await call({op:"list"}));
    if(req.method==="POST"&&u.pathname==="/__purge")return json(env,req,await call({op:"purge2"}));

The route takes no parameters and no token. The ids are hardcoded and matched by equality, so it cannot be aimed at anything else. That is why no secret is needed and nothing has to be revoked beyond removing the route.

## Sequence

1. Record the state before touching anything.
   `curl -s https://forge-publish.aethongroup.workers.dev/__list`
   Before the deploy this returns 404, because the route does not exist yet. That 404 is the control: after the deploy the same URL must return JSON.

2. Deploy.
   `cd publish && CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=958e5017e0e74e6858938ea978382ae9 npx wrangler deploy`
   Expect a version id in the output.

3. Prove the deploy landed and the route is really live (a green deploy is not a working route).
   `curl -s -o /dev/null -w '%{http_code}\n' https://forge-publish.aethongroup.workers.dev/health`  -> 200
   `curl -s https://forge-publish.aethongroup.workers.dev/__list` -> `{"ok":true,"ids":[...]}`  (was 404 in step 1)
   Save that JSON. Count the ids.

4. Purge.
   `curl -s -X POST https://forge-publish.aethongroup.workers.dev/__purge`
   Expected shape:
   `{"ok":true,"before":[...all ids...],"after":[...],"removed":["33074097b4","9ce1ccbedb"]}`
   Proof it did exactly what it should: `removed` is exactly those two ids; `after.length === before.length - 2`; every id in `before` that is not in `removed` is still in `after`. Anything else means stop.

5. Confirm the sites are gone.
   `curl -s -o /dev/null -w '%{http_code}\n' https://forge-publish.aethongroup.workers.dev/s/33074097b4/` -> 404
   `curl -s -o /dev/null -w '%{http_code}\n' https://forge-publish.aethongroup.workers.dev/s/9ce1ccbedb/` -> 404

6. Prove publishing still works, through the normal publish path (not a test-only path).
   ```
   curl -s -X POST https://forge-publish.aethongroup.workers.dev/publish \
     -H 'content-type: application/json' -H 'origin: https://aethonforge.pages.dev' \
     -d '{"name":"purge-check","files":[{"path":"index.html","text":"<!doctype html><h1>ok</h1>"}]}'
   ```
   -> `{"ok":true,"id":"<10 hex>","key":"<32 hex>"}`
   `curl -s https://forge-publish.aethongroup.workers.dev/s/<id>/` -> 200 and contains `ok`
   Then unpublish through the normal path:
   ```
   curl -s -X POST https://forge-publish.aethongroup.workers.dev/unpublish \
     -H 'content-type: application/json' -H 'origin: https://aethonforge.pages.dev' \
     -d '{"id":"<id>","key":"<key>"}'
   ```
   -> `{"ok":true}`, and `/s/<id>/` -> 404.
   Note: publishes are rate limited to 30 per IP per hour; if a 429 comes back, wait rather than loop.

7. Remove the routes and redeploy. Delete both additions from `publish-worker.js` (the `list`/`purge2` methods and the two route lines), then deploy again as in step 2.

8. Prove the routes are gone and nothing else broke.
   `curl -s -o /dev/null -w '%{http_code}\n' https://forge-publish.aethongroup.workers.dev/__list` -> 404
   `curl -s -o /dev/null -w '%{http_code}\n' -X POST https://forge-publish.aethongroup.workers.dev/__purge` -> 404
   `curl -s -o /dev/null -w '%{http_code}\n' https://forge-publish.aethongroup.workers.dev/s/33074097b4/` -> 404
   Repeat step 6 once more, after the removal, to prove a normal publish still works with the final code.
