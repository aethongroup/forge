# Auth host split: Electron shell and Android WebView

Written by the Forge agent, 2026-12-07. For whoever holds the wrapper trees.
Status: the WEB app is fixed and verified (Forge v70). The Android tree and the
desktop payload are NOT fixed. This file is the change to apply to them.

## Why

The shared modal script `auth-modal.v1.js` bakes its API base inside its own closure:

    var API="https://aethongroup.pages.dev";

It is not configurable. Every `/api/auth/*` call it makes goes to aethongroup,
which answers with a 301 to datumhq. A 301 turns a POST into a GET and a CORS
preflight may not follow a redirect at all, so the exchange request dies before
it is sent. The script itself is also served with a 301 from aethongroup, which
is why a plain `<script src="https://aethongroup.pages.dev/auth-modal.v1.js">`
fails to load and `window.AethonAuth` stays undefined.

The host that answers the contract is **https://datumhq.pages.dev**:

    GET  /api/auth/me                      -> 401 {"ok":false,"error":"no_session"}
    POST /api/auth/handoff/exchange {code} -> 401 {"ok":false,"error":"invalid_code"}
    GET  /api/auth/providers               -> 200 {"ok":true,...}

datumhq answers with `Access-Control-Allow-Origin: *`, so do not send
credentials with these calls; the modal uses Bearer tokens instead.

## What the web app does (reference implementation)

In `public/index.html`, in the DATUM account block:

    var AU="https://aethongroup.pages.dev", APIH="https://datumhq.pages.dev", SRC=APIH+"/auth-modal.v1.js"

and, installed before the modal loads, a fetch rewrite of exactly one prefix:

    (function(){try{var of=window.fetch;window.fetch=function(u,o){try{var s=typeof u==="string"?u:((u&&u.url)||"");
     if(s.indexOf(AU+"/api/auth/")===0)return of(APIH+s.slice(AU.length),o)}catch(e){}return of(u,o)}}catch(e){}})();

Two rules in that rewrite: only the `/api/auth/` prefix is rewritten (the sign-in
page itself stays on aethongroup), and no `credentials` option is added.


## Return URL rule (server-side, settled 2026-12-07 - do not change the allowlist)

The account backend accepts, as a return URL:
- the custom schemes `aethonlucid:`, `aethonomniverse:`, `aethonprism:`, `aethonforge:` (any host)
- `localhost` and `127.0.0.1` on http or https, any port
- https hosts on its own list

It refuses `file://` outright. So the rule is by origin, not one scheme for everything:

- **WebView loading from `https://localhost` (Capacitor):** the return is `https://localhost/`
  and it already works. Add no scheme and no intent-filter; a filter would be code nothing takes.
- **Desktop shell loading from `file://` (Electron `loadFile`):** that return is refused. Register
  `aethonforge:` in the shell, send `aethonforge:` as the return URL, and catch the code on the
  scheme, then exchange it through the bridge.
- **Android loading from `file://` or a custom origin:** register an intent-filter for
  `aethonforge:` in the manifest, send it as the return URL, and handle the intent to exchange the
  code.

## The sign-in page host matters as much as the API host

The page on `aethongroup.pages.dev` posts to its own API relatively. Behind a 301 those POSTs
become GETs, so no code is ever issued and sign-in cannot complete there, whatever the exchange
does. The same page bytes on `datumhq.pages.dev` are same-origin with the API and work. So the page
must open on datumhq, not aethongroup.

Forge does this in the web app by catching the modal's submit, which navigates with
`location.href = API + "/?return=..."` where API is the baked aethongroup constant, and sending it
to `https://datumhq.pages.dev/?return=<our origin>` instead. Verified: after the fix a sign-in
attempt makes zero requests to aethongroup and lands on the working form.

In a wrapper, do the same: the page you open for sign-in must be on datumhq.

## Electron: auth-main.js

The shell has its own allowlist, and it is checked before the request leaves the
app. If it still names only aethongroup, the packaged app sends to datumhq, the
shell rejects the request with status 0, and sign-in fails silently - no error
surfaces anywhere. This is the same defect one layer down.

Find the allowlist (it reads `url.startsWith(BASE + '/api/auth/')` or similar).
Change it to three rules:

1. `API` (fetch allowlist) = `https://datumhq.pages.dev`
2. `BASE` (opening the sign-in page) = `https://aethongroup.pages.dev`, unchanged
3. Accept **both** hosts for `/api/auth/*`, so a page still running an older
   cached script, which sends to aethongroup, keeps working through the redirect
   instead of being rejected by the shell.

Shape:

    const BASE = "https://aethongroup.pages.dev";   // sign-in page
    const API  = "https://datumhq.pages.dev";       // API host
    const AUTH_API_HOSTS = [API, BASE];             // accept both
    function isAuthApi(u){
      return AUTH_API_HOSTS.some(h => u.startsWith(h + "/api/auth/"));
    }

Do not rewrite the request inside the shell. Accept it and let the API answer;
that keeps one place responsible for the host choice.

Also ship the same fix to the payload's copy of `aethon-auth.js` (or of the
modal loader): point the loader at `API + "/auth-modal.v1.js"` and apply the
same `/api/auth/` rewrite if that file makes the calls itself.

### Probes to run in the real shell

Not in a browser tab. Use the packaged app's own bridge or its DevTools console
with the preload bridge available.

1. Bridge POST to `https://datumhq.pages.dev/api/auth/handoff/exchange` with body
   `{"code":"bogus"}` must return **401** with body
   `{"ok":false,"error":"invalid_code"}` intact. A status of 0, or an empty body,
   means the allowlist is still wrong.
2. The same POST to `https://aethongroup.pages.dev/api/auth/handoff/exchange` must
   reproduce the **301** that lands on the sign-in page. If this is rejected by
   the shell instead, an older cached script in the payload will break.
3. Then open the sign-in UI and confirm the modal paints and
   `AethonAuth.user()` resolves to `null` with no token, without hanging.

## Android WebView

The Android tree needs the same three things, in the two places Android keeps them:

1. **The payload.** Whatever copy of `index.html` / `aethon-auth.js` the WebView
   loads must carry the web fix above: loader on `https://datumhq.pages.dev/auth-modal.v1.js`,
   API prefix rewritten to datumhq, sign-in page still on aethongroup.
2. **The interception layer.** If the app uses `shouldInterceptRequest`, a custom
   `WebViewClient` allowlist, or a network security config that names hosts, add
   `datumhq.pages.dev` alongside `aethongroup.pages.dev`. Both are https, so no
   cleartext exception is needed. If the app instead bundles the script, the
   bundled copy must be the fixed one, not the one on aethongroup.
3. **Navigation allowlist.** If external navigation is restricted, the provider
   pages under aethongroup must still open, because the sign-in page stays there.

### Probes to run in the built app

Same three as the shell, executed against the app's own WebView, not a browser:
GET `/api/auth/me` through the aethongroup URL must answer 401 `no_session`;
POST `handoff/exchange` with a bogus code must answer 401 `invalid_code` with the
body intact; and the sign-in modal must paint and return `null` for `user()`
with no token.

## What to report back

Per system: which of the three probes passed, the exact status and body, and
which ones could not be exercised. Do not call a system fixed on the strength of
the web passing - that is how this reached two products in one night.
