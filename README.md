# Rafiq AI – رفيقي الذكي

رفيق ذكاء اصطناعي شخصي متكامل للمحادثة الصوتية المباشرة والكتابية بالعربية والإنجليزية، مع ذاكرة شخصية طويلة وقصيرة المدى، وحسابات آمنة، وتتبع فعلي لاستهلاك النماذج، وجاهزية للنشر على Railway وRender.

## البنية التنظيمية للمشروع

```text
├── packages/shared/           # الأنواع المشتركة، الشخصية، اللهجات، البحث الدلالي، معالجة PCM، وآلة الحالة
├── server/                    # الخادم الخلفي وطبقات المزوّدين المستقلة (AIProvider / VoiceProvider / Live WS Bridge)
├── server.ts                  # نقطة تشغيل Express + Vite/Static + WebSocket (/ws/live)
├── src/                       # واجهة الويب (React + TypeScript + Tailwind CSS v4)
├── mobile/                    # تطبيق الهاتف (React Native + Expo لنظامي iOS وAndroid)
├── db/postgres/migrations/    # مخطط ترحيل PostgreSQL محمول (9 جداول) للاستضافة المستقلة
├── firebase-blueprint.json    # مخطط مجموعات Firestore الحية
├── firestore.rules            # قواعد أمان Firestore المعزولة لكل مستخدم
├── tests/                     # اختبارات تلقائية باستخدام node:test
├── Dockerfile                 # بناء إنتاجي متعدد المراحل مع Health Check
├── railway.json               # إعداد نشر Railway
└── render.yaml                # إعداد نشر Render
```

## المزايا الرئيسية

- **محادثة صوتية مباشرة ثنائية الاتجاه**: بث صوت PCM خام (`16kHz` إدخال و`24kHz` إخراج) عبر WebSocket (`/ws/live`) متصلاً بنموذج `gemini-4-live`، مع نص فوري لما تقوله وما يجيب به رفيق، ومقاطعة فورية أثناء الرد (Barge-in)، وإعادة اتصال تدريجية عند الانقطاع.
- **محادثة كتابية متدفقة ومدمجة مع الصوت**: بث تدريجي للردود عبر SSE باستخدام `gemini-4-hydrogen`، إملاء صوتي عبر `gemini-3.5-transcribe`، وتشغيل صوت أي رسالة مكتوبة بصوت ذكوري طبيعي عبر `gemini-3.8-flash-lite-tts` ضمن السجل والسياق نفسهما.
- **طبقة مزوّدين مستقلة**: واجهتا `AIProvider` و`VoiceProvider` في `server/providers/` لتبديل النماذج أو إضافة مزود آخر دون إعادة بناء التطبيق.
- **ذاكرة شخصية مع حماية للخصوصية**: حفظ اختياري للمعلومات والتفضيلات والأهداف والمشاريع، استخلاص مقترحات من المحادثة النشطة، بحث هجين عربي/إنجليزي ودلالي عبر `gemini-embedding-2`، وحجب تلقائي للبيانات الحساسة مثل كلمات المرور ورموز التحقق وأرقام البطاقات ومفاتيح API.
- **الحسابات والمزامنة والأمان**: قاعدة بيانات **Firebase Firestore** ومصادقة **Firebase Auth** (تسجيل دخول Google جاهز، وخيارات البريد الإلكتروني وكلمة المرور وإعادة التعيين بعد تفعيلها من Firebase Console → Authentication → Sign-in method)، مع حماية جلسات الدخول ومنع الخروج التلقائي عند أخطاء تحميل الملف الشخصي المؤقتة، وإدارة الأجهزة وتصدير البيانات وحذف الحساب.
- **مراقبة الاستهلاك الفعلية**: عرض الرموز ودقائق الصوت المباشر وأحرف التحويل الصوتي والتكلفة التقديرية بالدولار من الطلبات الحقيقية فقط.

## متغيرات البيئة المطلوبة

انسخ `.env.example` إلى `.env` وأضف القيم من لوحة الأسرار في بيئة الاستضافة (لا ترفع `.env` إلى Git):

| المتغير | الغرض |
| --- | --- |
| `GEMINI_API_KEY` | المفتاح الأساسي لاستدعاءات Gemini (المحادثة، الصوت المباشر، TTS، التفريغ، التضمين). يعمل على الخادم فقط. |
| `GOOGLE_API_KEY` | بديل احتياطي لـ `GEMINI_API_KEY` عند الحاجة. |
| `APP_URL` | الرابط العام للتطبيق المنشور (لتحقق أصل اتصالات WebSocket). |
| `PORT` | منفذ التشغيل (الافتراضي `3000`). |
| `NODE_ENV` | `development` محلياً أو `production` في الإنتاج. |
| `VOICE_API_KEY` / `TTS_API_KEY` / `STT_API_KEY` | متغيرات محجوزة لمزودي الصوت الإضافيين عند التوسع. |
| `DATABASE_URL` / `JWT_SECRET` / `SESSION_SECRET` / `ENCRYPTION_KEY` / `SMTP_*` | متغيرات للاستضافة المستقلة عند ربط خادم PostgreSQL خارجي وخادم بريد SMTP. |

## التشغيل والاختبار محلياً

```bash
npm install
npm run dev          # تشغيل الخادم والواجهة على http://localhost:3000
npm run test         # تشغيل اختبارات المنطق الأساسية
npm run lint         # فحص أنواع TypeScript
npm run lint:rules   # فحص قواعد أمان Firestore
npm run build        # بناء حزمة الإنتاج داخل dist/
```

## النشر على Railway خطوة بخطوة

1. ارفع المستودع إلى GitHub (مع التأكد من تجاهل ملف `.env`).
2. افتح [railway.app](https://railway.app) واختر **New Project → Deploy from GitHub Repo**.
3. سيكتشف Railway ملف `railway.json` و`Dockerfile` تلقائياً ويبني التطبيق مع فحص الصحة على `/api/health`.
4. من تبويب **Variables** أضف `GEMINI_API_KEY` و`APP_URL` و`NODE_ENV=production`.
5. عند الحاجة لتشغيل قاعدة PostgreSQL مستقلة، أضف خدمة PostgreSQL في Railway وطبّق ملف الترحيل `db/postgres/migrations/001_initial_schema.sql`.
6. في Firebase Console → Authentication → Settings → Authorized domains، أضف نطاق Railway الخاص بك لتفعيل تسجيل الدخول.

## تشغيل تطبيق الهاتف (Expo)

```bash
cd mobile
npm install
EXPO_PUBLIC_API_URL=https://your-railway-domain.up.railway.app npx expo start
```
