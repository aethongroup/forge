# النشر برابط من Forge / Publish with a link

Forge بيبعت ملفات مشروعك لـ Worker صغير على Cloudflare، والـ Worker بيحفظها ويرجّع رابط زي
`https://forge-publish.aethongroup.workers.dev/s/ab12cd34ef/`. الصفحات بتتخدم من نطاق الـ Worker، مش من نطاق Forge،
فمقدرش توصل لبيانات الأداة نفسها.

## جاهز للاستخدام
السيرفر ده منشور فعلا على حساب DATUM في Cloudflare، وعنوانه مكتوب جوه Forge في السطر `var FORGE_PUBLISH_URL=...`.
يعني المستخدم يدوس **🚀 انشر** (أو يكتب `انشر` / `publish` في الشات) من غير أي إعداد.

## الاستخدام
- زرار **🚀 انشر** في شريط الأزرار أو في نافذة الملفات.
- النشر تاني من نفس المشروع بيحدّث نفس الرابط. **الغي النشر** من نافذة الرابط.
- مفتاح التحديث بيتخزّن في متصفحك بس. لو مسحت بيانات الموقع، النشر الجاي هيعمل رابط جديد.
- الإعدادات ← سيرفر النشر: اختياري، لو عايز تستخدم سيرفر تاني.

## لو عايز سيرفر خاص بيك (اختياري، مجاني)
1. `npx wrangler login`
2. من جوه مجلد `publish/`: `npx wrangler deploy`
   (التخزين Durable Object بيتعمل لوحده من `wrangler.toml`. مفيش KV ولا أي id تنسخه. الخطة المجانية كفاية.)
3. افتح `العنوان/health` لازم يرد `{"ok":true,...}`.
4. في `wrangler.toml` غيّر `ALLOWED_ORIGINS` لعنوان Forge عندك. أعد النشر.
5. في Forge: الإعدادات ← سيرفر النشر والصق العنوان، أو غيّر `FORGE_PUBLISH_URL` في الملف.

## تنبيهات
- أي حد معاه الرابط يقدر يفتحه. التطبيقات المنشورة بتحفظ بيانات كل شخص على جهازه هو، مش على السيرفر.
- كل المواقع المنشورة بتشترك في نطاق الـ Worker. لو هتفتح النشر لناس مش موثوقين، حط حماية (Cloudflare Turnstile / Access) قبل `/publish`.
- فحص `ALLOWED_ORIGINS` بيمنع المتصفحات من مواقع تانية، بس مش بيمنع طلب مكتوب بأداة. الحد في الساعة (`RL_LIMIT`, الافتراضي 30 لكل IP) بيخفّف الإساءة.
- أقصى حجم للموقع 4 ميجا (`MAX_BYTES`)، وأقصى حجم للملف الواحد حوالي 1 ميجا. الصور بتتحط جوه الملفات.
- حدود الخطة المجانية في Cloudflare (طلبات Workers وDurable Objects في اليوم) بتحدد كام نشر وزيارة تقدر تتحمل. راجعها في لوحة Cloudflare.

## English
Forge uploads the project files to a small Cloudflare Worker (this folder), which stores them in a SQLite Durable Object (free plan, no KV) and serves them at `/s/<id>/` on the Worker's own domain. The shared server is already deployed and wired into Forge. To run your own: `npx wrangler login`, then `npx wrangler deploy` inside `publish/`, check `/health`, set `ALLOWED_ORIGINS`, and paste the address under Settings, Publish server.
