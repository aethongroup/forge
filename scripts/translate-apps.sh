#!/usr/bin/env bash
# Translate the app templates' names and descriptions into every dictionary, through the fleet translator.
# The key list comes from the registry itself (window.APPS), so a new template is included the moment it exists.
# Usage: bash scripts/translate-apps.sh [BASE_URL] [LANGS]
#   With no LANGS it does every locale that has a dictionary. Arabic is hand-written and is never machine-run.
# A failing locale is printed with its rule and its offending keys, then the script exits non-zero - the ship
# stops on the translator's own gate instead of a second one invented here.
set -uo pipefail
BASE=${1:-${BASE:-http://127.0.0.1:8099/}}
LANGS_ARG=${2:-}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
TR=/downloads/translate-7d96e768.mjs
KEYS=/tmp/forge/app-keys.json
NAMES=/tmp/forge/names.json
PACKS=/tmp/forge/mpacks
[ -x "$(command -v node)" ] || { echo "translate-apps: node is missing"; exit 2; }
[ -f "$TR" ] || { echo "translate-apps: the fleet translator is not at $TR"; exit 2; }
[ -f "$NAMES" ] || { echo "translate-apps: FORGE's proper-noun file is not at $NAMES"; exit 2; }

node -e '
const fs=require("fs"),path=require("path");
const pup=require("/tmp/forge/t/node_modules/puppeteer-core");
(async()=>{
 const b=await pup.launch({executablePath:"/usr/bin/google-chrome",args:["--no-sandbox"],headless:"new"});
 const p=await b.newPage();
 await p.goto(process.argv[1],{waitUntil:"domcontentloaded"});
 await new Promise(r=>setTimeout(r,1200));
 const keys=await p.evaluate(()=>{const o=[];Object.keys(window.APPS).forEach(k=>{const t=window.APPS[k];if(t.n)o.push(t.n);if(t.d)o.push(t.d);
   /* A template carries its own UI strings in the S.en table and genApp looks them up in the same dictionary at
      run time, so a key list built from names and descriptions alone leaves every button label untranslated
      while the gate stays green: it only asks for a name and a description. */
   const S=(window.APPD&&window.APPD[k]&&window.APPD[k].S&&window.APPD[k].S.en)||null;
   /* A value with no letter in it ("-1", "0") is a default, not a string a buyer reads: asking for a translation
      of it writes a junk key into 96 dictionaries and then a gate demands it back. */
   var ok=function(y){return typeof y==="string"&&y&&/[\p{L}]/u.test(y)};
   if(S)Object.keys(S).forEach(x=>{var v=S[x];if(ok(v))o.push(v);else if(Array.isArray(v))v.forEach(function(y){if(ok(y))o.push(y)})})});return o});
 await b.close();
 fs.writeFileSync(process.argv[2],JSON.stringify([...new Set(keys)],null,1));
 console.log("translate-apps: "+new Set(keys).size+" English strings from the app registry");
})();
' "$BASE" "$KEYS" || { echo "translate-apps: could not read the app registry from $BASE"; exit 2; }

LANGS="$LANGS_ARG"
if [ -z "$LANGS" ]; then
  LANGS=$(ls "$ROOT/public/i18n/apps" | sed 's/\.json$//' | grep -v '^ar$' | paste -sd, -)
fi
rm -rf "$PACKS"; mkdir -p "$PACKS"

node "$TR" --product forge --langs "$LANGS" --keys "$KEYS" --proper-nouns "$NAMES" \
  --out-dir "$PACKS" --out-format json --strict 2>&1 | tail -40
RC=${PIPESTATUS[0]}

REPORT="$PACKS/report-forge.json"
if [ -s "$REPORT" ]; then
  node -e '
  const fs=require("fs");
  const r=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
  const langs=r.langs||{};
  let bad=0;
  Object.keys(langs).forEach(c=>{
    const v=langs[c]||{}; const g=v.gate||{};
    if(g.ok===false||v.written===false){
      bad++;
      const probs=(g.problems||[]).join("; ")||"not written";
      const echo=(g.echoSample||[]).slice(0,3).join(" | ");
      console.log("TRANSLATE FAILED "+c+": "+probs+(echo?("  echoed: "+echo):""));
    }
  });
  if(bad){
    // a locale listed in tests/app-i18n-allow.json is a NAMED exception: report it, do not block the others
    let allow={}; try{allow=JSON.parse(fs.readFileSync(process.argv[2],"utf8"))}catch(e){}
    const blocked=Object.keys(langs).filter(c=>{const v=langs[c]||{},g=v.gate||{};return (g.ok===false||v.written===false)&&!allow[c]});
    if(blocked.length){console.log("translate-apps: "+blocked.length+" locale(s) failed and are not excused ("+blocked.join(",")+") - nothing from this run was merged");process.exit(1)}
    console.log("translate-apps: only named-exception locales failed ("+Object.keys(langs).filter(c=>{const v=langs[c]||{},g=v.gate||{};return g.ok===false||v.written===false}).join(",")+") - merging the rest");
    process.exit(0);
  }
  console.log("translate-apps: every locale passed its own gate");
  process.exit(0);
  ' "$REPORT" "$ROOT/tests/app-i18n-allow.json" || exit 1
else
  # no report at all: a non-zero translator is fatal, since there is nothing to judge the output by
  [ "$RC" = "0" ] || { echo "translate-apps: the translator exited $RC and left no report"; exit 1; }
fi

# merge only keys that are absent or still English, so a hand-written value is never overwritten
node -e '
const fs=require("fs"),path=require("path");
const packs=process.argv[1], tree=process.argv[2];
let merged=0;
fs.readdirSync(packs).filter(f=>/^[A-Za-z-]+\.json$/.test(f)&&f!=="report-forge.json").forEach(f=>{
 const tgt=path.join(tree,f); if(!fs.existsSync(tgt))return;
 const add=JSON.parse(fs.readFileSync(path.join(packs,f),"utf8"));
 const d=JSON.parse(fs.readFileSync(tgt,"utf8")); let n=0;
 Object.keys(add).forEach(k=>{ if(!d[k]||String(d[k]).trim().toLowerCase()===k.trim().toLowerCase()){d[k]=add[k];n++} });
 if(n){fs.writeFileSync(tgt,JSON.stringify(d,null,1)+"\n");merged++}
});
console.log("translate-apps: merged into "+merged+" dictionary file(s)");
' "$PACKS" "$ROOT/public/i18n/apps" || exit 1
