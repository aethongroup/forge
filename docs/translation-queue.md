# Overnight translation queue

Jobs that wait for the free-tier quota window instead of being hand-written. Each one is a key list plus
the command that fills it; nothing here is a reason to lower a gate.

## 1. Shona (sn) app-template keys - 19 keys

Shona is the one locale whose app pack still carries English. The fleet translator returns English for
Shona (36% echo, refused by the echo gate at 10%), so these 19 keys are the named exception printed by
every build: "ALLOWED sn: 19 app keys left in English on purpose". The list is the seven new templates'
names and descriptions plus five more that arrived with them.

- Input: tests/sn-missing-app-keys.json (19 keys, values null)
- Run: bash scripts/translate-apps.sh <BASE_URL> sn once the worker window is open, with the app key list
  pointed at that file instead of /tmp/forge/app-keys.json.
- Then: merge the result into public/i18n/sn.json (MERGE, never replace - a straight replace drops any UI
  key the new pack predates, which is how MADE_EN was almost lost), delete the sn entry from
  tests/app-i18n-allow.json, and run node tests/check-dicts.js plus node tests/check-app-i18n.js. When both
  are green with no allowance, Shona stops being an exception.

Not on this queue, on purpose: Arabic is hand-written and is never machine-run, and the seven new
templates' own in-app body strings are a separate pass.
