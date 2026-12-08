# Translation standards

Where our UI strings get translated, and what a translation has to survive before it ships.

## The source of truth

The datum-tr worker (`https://datum-tr.aethongroup.workers.dev`) is the source for every UI string.
Use its client, `aethongroup/aethon-desktop` -> `tools/translation-worker/client/translate-packs.mjs`,
rather than writing another caller:

- it fills a pack and never overwrites a value that is already there
- it shields placeholders as `@@n@@` and refuses a reply that loses or duplicates one
- it refuses a reply that comes back identical to the English or in the wrong script for the locale
- it stops on a Cloudflare 1010 instead of walking every locale into the same wall
- it splits the reply on the request's own line count, not on the model's newlines

Its daily neuron allocation is spent by mid-afternoon and resets at 02:00 local. Plan a merge for
after that rather than hammering it.

## gtx is a fallback for bulk prose, never for short UI labels

One request per language with the strings newline-joined and the reply split on the line count does
work, and it is fast: 96 languages in about twelve seconds. It is still the wrong tool for labels.
Short strings carry no context, and a statistical translator answers the commonest sense of the word
rather than ours. Three that came back wrong on 2026-12-07 and would have shipped:

| English | gtx | what it actually means | what we need |
|---|---|---|---|
| Lessons | 教训 (zh-CN) | a moral lesson, a reprimand | 课程 / 课时 |
| Lessons | सबक (hi) | a moral lesson | पाठ |
| Paid | Bezahlt (de) | paid, as in an invoice was settled | Kostenpflichtig |

A count of 96 translated packs passes with all three of those in it. The count is not the check.

## The check that matters

Read the rendered label where it will appear, in the language, in context, and ask what a speaker
reads. A full dictionary and a green gate prove presence, not sense. When a batch is machine-made,
spot-read at least six languages across scripts before it ships, and say which ones you read.

## Practical notes

- The client splits `--keys` on commas. A key containing a comma is shredded into fragments, so keep
  UI strings comma-free or send them in their own pass.
- Arabic is hand-written in the app rather than machine-made. `ضيف` means guest; add is `إضافة`, and
  in an imperative sentence `أضف`. The same pass that produced one wrong Arabic label produced three
  more, so review the whole panel, not the single string you were told about.
