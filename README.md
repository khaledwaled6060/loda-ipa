# Loda | متجر لودا

متجر عربي أولًا (RTL) لتطبيقات iOS بصيغة JSON، مع ثلاث مغذيات قابلة للاستيراد في أدوات التثبيت الجانبي، ومحوّلات مصادر قابلة للتوسعة، وواجهة ويب ثابتة، واختبارات وتحقق آلي.

- **الواجهة المنشورة:** <https://khaledwaled6060.github.io/loda-ipa/web/>
- **المستودع:** <https://github.com/khaledwaled6060/loda-ipa>
- **المغذيات المنشورة:**
  - `https://khaledwaled6060.github.io/loda-ipa/catalog/loda-altstore.json`
  - `https://khaledwaled6060.github.io/loda-ipa/catalog/loda-feather-esign.json`
  - `https://khaledwaled6060.github.io/loda-ipa/catalog/loda-master.json`

> **تنبيه مهم:** الكتالوج الحالي **تجريبي بالكامل**. جميع التطبيقات والأسماء والمطورين وهمية، وروابط التنزيل تشير إلى النطاق المحجوز `example.invalid` ولا تحتوي أي ملفات IPA. استبدل العينة بمصادرك المصرّح بها فقط.

---

## 1. السياسة والمحتوى

هذا المشروع لا يستضيف ولا يبني روابط لنسخ مقرصنة أو لإعادة توزيع غير مشروع. أضف فقط:

- تطبيقاتك التي تملك حقوق نشرها، أو
- تطبيقات مفتوحة المصدر يسمح ترخيصها بإعادة توزيع ملف IPA المبني، أو
- تطبيقات منزلية خاصة (Homebrew) أنشأتها بنفسك.

تأكد من ترخيص كل IPA ومن إذن توزيعه قبل نشره. الواجهة تعرض تنبيهًا بذلك، والملفات التجريبية تحمل `isSample: true`.

**لماذا لا نضيف «كل الألعاب المقرصنة» أو نجمع روابط من مصادر عامة؟** راجع [القسم 11](#11-لماذا-جمع-كل-الألعاب-المقرصنة-غير-موثوق-وغير-آمن).

---

## 2. البدء السريع

المتطلبات: **Node.js LTS** (الحد الأدنى `>= 20`، والمُختبر على Node `24.24.0`). لا نحتاج أي إطار عمل أو مُجمّع للواجهة؛ الاعتمادية الوحيدة وقت التشغيل هي `zod`.

```bash
# 1) تثبيت الاعتماديات
npm ci

# 2) تشغيل الاختبارات والتحقق من المغذيات
npm run check

# 3) معاينة محلية
npm run serve
# ثم افتح: http://127.0.0.1:4173/web/
```

### ملاحظة Node المحمول في هذه البيئة

إذا لم يكن `node` على `PATH`، استخدم نسخة Node المثبتة محليًا وأضفها مؤقتًا لكل أمر:

```bash
export PATH="/home/khaled/.local/opt/node/bin:$PATH"
npm ci
npm run check
npm run serve
```

---

## 3. بنية المشروع

```text
.
├── .github/workflows/
│   ├── ci.yml                 # تشغيل الاختبارات والتحقق والتأكد من تحديث المغذيات
│   └── pages.yml              # بناء dist ونشره على GitHub Pages
├── adapters/
│   ├── sources.config.json    # قائمة المصادر المفعّلة
│   ├── github-releases.mjs    # محوّل GitHub Releases
│   ├── json-feed.mjs          # محوّل مغذيات JSON البعيدة
│   ├── local-manifest.mjs     # محوّل الملفات المحلية
│   ├── fixtures/sample-catalog.json
│   └── lib/                   # http، normalize، assets
├── catalog/
│   ├── loda-master.json       # الكتالوج الرئيسي (المصدر القياسي)
│   ├── loda-altstore.json     # AltStore / SideStore
│   ├── loda-feather-esign.json
│   ├── schema.zod.json        # JSON Schema (Draft 2020-12) للمغذيات الثلاثة
│   └── assets/                # الأيقونات والترويسة (وأصولها SVG)
├── scripts/
│   ├── aggregate.mjs          # تشغيل المحوّلات + الدمج + إعادة التوليد
│   ├── build-feeds.mjs        # بناء المغذيات من الرئيسي
│   ├── validate-feeds.mjs     # التحقق الشامل
│   ├── serve.mjs              # خادم معاينة محلي آمن
│   └── lib/                   # schemas، feeds، validate، io
├── tests/                     # اختبارات node:test
└── web/                       # الواجهة الثابتة العربية (HTML/CSS/JS وأصول)
```

---

## 4. المغذيات الثلاث

### 4.1 الكتالوج الرئيسي `catalog/loda-master.json`

المصدر القياسي الذي يُحرَّر أو يُولَّد من المحوّلات. الحقول الأساسية:

- `schemaVersion`: `"1.0.0"`
- `meta`: اسم المتجر، الوصف، `baseUrl`، `websitePath`، `iconPath`، `headerPath`، `updatedAt`، `targetDevice` (iPhone 13 / iOS 27.3.1)، `featuredBundleIDs`، نصوص السياسة والتنبيهات.
- `apps[]`: كل تطبيق يحمل `slug`، `name`، `nameEn`، `bundleIdentifier` (فريد)، `developerName`، `subtitle`، `localizedDescription`، `iconPath`، `tintColor`، `category`، `tags`، `signingNotesAr`، `isSample`، و`versions[]` مرتّبة تنازليًا حسب الإصدار.
- كل عنصر في `versions[]` يحمل `version`، `buildVersion`، `date` (بصيغة `YYYY-MM-DD`)، `size`، `downloadURL` (HTTPS إلزامي)، `sha256` (اختياري، 64 حرفًا hex أو `null`)، `changelogAr`، `minOSVersion`، `maxOSVersion`.
- الحقول العليا (`version`، `versionDate`، `downloadURL`، `size`، `sha256`، `changelogAr`) يجب أن تطابق `versions[0]`؛ يتحقق من ذلك المخطط الصارم.

### 4.2 AltStore / SideStore `catalog/loda-altstore.json`

- يتبع بنية AltStore/SideStore الحديثة: حقول عليا قديمة (`version`، `downloadURL`، `size`، `versionDate`…) مع `versions[]` كاملة للتاريخ.
- يحتوي `sourceURL` و`website` و`iconURL` و`headerURL` و`featuredApps` و`nsfw: false`.
- **لا يحتوي `marketplaceID`** (يُحذف عمدًا).
- `appPermissions` يُكتب بقيم فارغة آمنة (`entitlements: []` و`privacy: {}`).
- الروابط الداخلية تُشتق من `meta.baseUrl`، بينما يحتفظ الكتالوج الرئيسي بالمسارات النسبية للأصول.

### 4.3 Feather / ESign `catalog/loda-feather-esign.json`

صيغة خاصة موثّقة في هذا المشروع باسم `loda-feather-esign` بالإصدار `1.0.0` (وليست واجهة برمجية رسمية مضمونة لجميع إصدارات التطبيقات). البنية:

```json
{
  "format": "loda-feather-esign",
  "formatVersion": "1.0.0",
  "repoName": "متجر لودا",
  "repoIdentifier": "app.loda.catalog",
  "updatedAt": "2026-12-23T12:00:00.000Z",
  "sourceURL": "https://example.org/catalog/loda-feather-esign.json",
  "website": "https://example.org/web/",
  "iconURL": "https://example.org/catalog/assets/loda-icon.png",
  "apps": [
    {
      "name": "اسم التطبيق",
      "bundleID": "com.example.app",
      "version": "1.2.0",
      "category": "utilities",
      "categoryAr": "أدوات",
      "sizeBytes": 12345678,
      "sha256": null,
      "downloadURL": "https://example.org/ipa/app-1.2.0.ipa",
      "iconURL": "https://example.org/catalog/assets/icons/app.png",
      "changelogAr": "وصف التغييرات بالعربية.",
      "signingNotesAr": "ملاحظات التوقيع بالعربية."
    }
  ]
}
```

### 4.4 مخطط JSON

`catalog/schema.zod.json` هو JSON Schema (Draft 2020-12) مطابق لمخططات Zod الصارمة في `scripts/lib/schemas.mjs`. يمكن استخدامه في المحررات أو في أدوات فحص خارجية مثل Ajv. مخططات Zod هي المرجع التنفيذي، والتحقق منها يتم عند كل `npm run validate` و`npm run build`.

---

## 5. المصادر والمحوّلات

عدّل `adapters/sources.config.json`. لكل مصدر: `id` (kebab-case وفريد)، `type`، `enabled` (bool)، و`name`. المصادر غير المفعّلة تُتجاهل. عند التشغيل:

```bash
npm run aggregate
# أو
node scripts/aggregate.mjs --base-url https://user.github.io/loda
```

يقوم المجمّع بجلب المصادر المفعّلة، توحيد الحقول، دمج الإصدارات عند تكرار `bundleIdentifier` (مع أولوية بيانات **أول** مصدر ودمج الإصدارات الجديدة فقط)، إزالة تكرار الإصدارات، ثم كتابة المغذيات الثلاثة والتحقق منها.

### 5.1 `local-manifest` — استيراد ملف محلي

```json
{
  "id": "my-local",
  "type": "local-manifest",
  "enabled": true,
  "name": "كتالوجي المحلي",
  "path": "adapters/fixtures/sample-catalog.json",
  "format": "master"
}
```

- `format`: `auto` أو `master` أو `altstore` أو `feather-esign`.
- يمكن أن يكون `path` مطلقًا أو نسبيًا من جذر المشروع.
- الصيغة المدعومة في `auto` تُكتشف تلقائيًا.

### 5.2 `json-feed` — مغذّى JSON بعيد

```json
{
  "id": "partner-feed",
  "type": "json-feed",
  "enabled": true,
  "name": "مغذّى شريك مصرّح به",
  "url": "https://example.org/source.json",
  "format": "auto",
  "timeoutMs": 20000,
  "headers": { "Accept": "application/json" },
  "defaults": {
    "developerNameAr": "مطوّرون مستقلون",
    "category": "utilities",
    "signingNotesAr": "راجع ترخيص التطبيق قبل التوقيع."
  },
  "overrides": {
    "com.example.app": {
      "name": "اسم عربي مختار",
      "subtitle": "وصف قصير بالعربية.",
      "localizedDescription": "وصف عربي كامل.",
      "category": "utilities",
      "tags": ["وسم"],
      "signingNotesAr": "ملاحظة توقيع خاصة."
    }
  }
}
```

- **HTTPS فقط**؛ ترفض الروابط غير الآمنة.
- `defaults` قيم احتياطية للتطبيقات، و`overrides` قيم خاصة بمعرّف حزمة محدد.
- ترويسات `headers` تُقبل فقط إذا كانت أسماؤها بحروف وأرقام وشرطات.

### 5.3 `github-releases` — إصدارات GitHub

```json
{
  "id": "my-oss-app",
  "type": "github-releases",
  "enabled": true,
  "name": "تطبيقي مفتوح المصدر",
  "repo": "OWNER/REPOSITORY",
  "bundleIdentifier": "com.example.app",
  "nameAr": "اسم التطبيق بالعربية",
  "nameEn": "Open Source App",
  "developerNameAr": "فريق التطوير",
  "subtitleAr": "نسخ رسمية من مستودع GitHub.",
  "descriptionAr": "وصف عربي كامل.",
  "category": "utilities",
  "tags": ["مفتوح المصدر"],
  "tintColor": "#2BB6A3",
  "assetPattern": "\\.ipa$",
  "releases": 5,
  "includePrereleases": false,
  "tokenEnv": "GITHUB_TOKEN",
  "changelogArTemplate": "إصدار {version} من {name} منشور عبر GitHub Releases."
}
```

- يجلب آخر `releases` (1–100)، ويتجاهل المسودات (draft) والإصدارات الأولية (prerelease) افتراضيًا، ويستخرج الأصول المطابقة لـ`assetPattern` عدا ملفات `.sha256`.
- يستخدم `digest` من GitHub لبصمة SHA-256 عند توفرها (بصيغة `sha256:<hex>`).
- `buildVersion` مشتق من `release.id` لأن GitHub Releases لا يكشف `CFBundleVersion` داخل الـIPA؛ للحصول على تحديث دقيق استخدم `local-manifest` إن أمكن.
- **حد الطلبات:** بدون رمز، GitHub API محدود (60 طلبًا/ساعة لكل IP). اضبط متغير البيئة `GITHUB_TOKEN` برمز قراءة فقط (fine-grained read-only للمستودع أو classic بلا صلاحيات كتابة) لرفع الحد إلى 5000/ساعة. لا تضع الرمز داخل المستودع.
- أيقونة التطبيق الافتراضية هي صورة المالك في GitHub إن لم يُحدَّد `iconURL`، وتُنزَّل محليًا إلى `catalog/assets/icons/imported/` عند نجاحها.

### 5.4 الأيقونات والتنبيهات

- أيقونات المصادر البعيدة تُنزَّل إلى `catalog/assets/icons/imported/` (PNG/JPEG/GIF/WebP، حتى 5 ميغابايت) ويُستخدم اسم ملف مشتق من الرابط.
- عند تعذّر التنزيل تُستخدم `catalog/assets/loda-icon.png` مع تنبيه عربي في التقرير.
- فشل مصدر واحد لا يمنع كتابة نتائج المصادر الناجحة، لكن الأمر يعيد `ok=false` ورمز خروج غير صفري. إن فشلت كل المصادر فلن تُكتب أي ملفات حفاظًا على الكتالوج الحالي.
- `featuredBundleIDs` تُرشَّح تلقائيًا لحذف المعرّفات غير الموجودة في المصادر المفعّلة.

---

## 6. البناء والتحقق

```bash
# إعادة توليد AltStore وFeather/ESign من الكتالوج الرئيسي فقط
npm run build
# أو مع عنوان نشر مختلف:
LODA_BASE_URL=https://user.github.io/loda npm run build

# التحقق دون اتصال (افتراضيًا): JSON + مخططات Zod + HTTPS + التكرار + البصمات
npm run validate

# فحص الروابط الشبكية الحقيقية (HEAD ثم Range عند 400/403/405/501)
node scripts/validate-feeds.mjs --online

# تنزيل الملفات التي تحمل بصمة SHA-256 والتحقق منها
node scripts/validate-feeds.mjs --verify-sha256

# الكل
npm run check
```

- `LODA_BASE_URL` أو `--base-url` يتجاوزان `meta.baseUrl`، ويجب أن يكون HTTPS بلا معاملات استعلام أو جزء مرساة أو بيانات اعتماد. تُكتب العناوين المطلقة في المغذيات.
- **الفحص الشبكي** يتخطى النطاقات المحجوزة التجريبية (`example.invalid`، `*.example`) مع تنبيه، ويفحص الباقي. مع العينة الحالية تظهر 36 رابطًا فريدًا: 22 رابط IPA على `example.invalid` و14 رابطًا على نطاق النشر (الأصول والمغذيات).
- **البصمات** اختيارية؛ إن لم توجد بصمات يعطي `--verify-sha256` تنبيهًا واضحًا.
- عند التحقق من المغذيات الملتزمة في CI، يجب أن تطابق مخرجات `npm run build`.

### البناء الحتمي

`updatedAt` يأتي افتراضيًا من وقت التشغيل الحالي، لذا لتوليد حتمي في الاختبارات/CI:

```bash
LODA_NOW=2026-12-23T12:00:00.000Z npm run aggregate
```

---

## 7. الواجهة والمعاينة المحلية

```bash
npm run serve
# http://127.0.0.1:4173/web/
# متغيرات اختيارية: PORT=8080 HOST=127.0.0.1 npm run serve
```

- يخدم الخادم `/web/` و`/catalog/` فقط، ويعيد توجيه `/` و`/web` إلى `/web/`، و`/favicon.ico` إلى أيقونة المتجر.
- يرفض المسارات غير المسموحة بـ403، ومحاولات الاجتياز (`..`، `%2e%2e`، الشرطات المائلة العكسية، البايت الصفري) بـ400/403، والطرق غير `GET`/`HEAD` بـ405.
- يرسل ترويسات أمان: CSP صارمة، `X-Content-Type-Options: nosniff`، `X-Frame-Options: DENY`، `Referrer-Policy`، إلخ.
- **لا تفتح `web/index.html` عبر `file://`** لأن المتصفح سيمنع `fetch` للمغذيات؛ استخدم الخادم أو النشر HTTPS.

### سلوك روابط المغذيات في الواجهة

- على نطاق منشور بـHTTPS يتم اشتقاق روابط المغذيات من موقع الصفحة (`../catalog/<file>`).
- في المعاينة المحلية (`127.0.0.1`/`localhost`) تعرض الواجهة العناوين المعلنة في `meta.baseUrl` مع تنبيه واضح أن الروابط المحلية لا يمكن لأدوات التثبيت استيرادها.
- الضغط على زر نسخ ينسخ الرابط، وزر QR يعرض رمز QR مولّدًا محليًا عبر `web/vendor/qrcode-generator.mjs` (رخصة MIT) إلى SVG آمن.

### الفتح المباشر والرموز

- AltStore: `altstore://source?url=<encoded-feed-url>`
- SideStore: `sidestore://source?url=<encoded-feed-url>`
- Feather: `feather://source/<feed-url>`
- **ESign:** لا يوجد مخطط فتح مباشر موثّق ومستقر، لذلك نعتمد على نسخ الرابط أو مسح رمز QR ولصقه يدويًا داخل التطبيق. إن لم يفتح المخطط المباشر لأي أداة، تظهر تعليمات بديلة للنسخ اليدوي.

### المظهر والخطوط

- الوضع الداكن افتراضيًا مع مفتاح للتبديل إلى الفاتح، ويُحفظ الاختيار في `localStorage` تحت `loda.theme`، مع `theme-init.js` لمنع وميض الثيم.
- الخطوط مستضافة محليًا: **Cairo** و**IBM Plex Sans Arabic** بصيغة WOFF2 مع نصوص ترخيص OFL في `web/assets/fonts/`.
- البحث فوري ويدعم التطبيع العربي (إزالة التشكيل وتوحيد الهمزات والياء والتاء المربوطة)، مع تصفية التصنيفات والوسوم والترتيب، ونافذة سجل الإصدارات.

---

## 8. النشر عبر GitHub Actions وGitHub Pages

المستودع يحتوي على سير عملين:

1. `.github/workflows/ci.yml`: يعمل عند الدفع إلى `main` أو طلب السحب أو يدويًا؛ يثبّت الاعتماديات، يشغّل `npm run check`، ثم يعيد البناء بالتقدير `LODA_BASE_URL=https://khaledwaled6060.github.io/loda-ipa` ويتأكد من أن `catalog/loda-altstore.json` و`catalog/loda-feather-esign.json` الملتزمين مطابقان للمخرجات.
2. `.github/workflows/pages.yml`: يشغّل الاختبارات، ثم يبني مجلد `dist/` يحتوي نسخًا من `web/` و`catalog/` وصفحة تحويل في الجذر، ويرفعه إلى GitHub Pages.

خطوات التفعيل لأول مرة:

1. ادفع المشروع إلى الفرع `main`.
2. من إعدادات المستودع: **Settings → Pages → Build and deployment → Source = GitHub Actions** (إن لم يُفعَّل تلقائيًا بواسطة `configure-pages`).
3. انتظر انتهاء سير العملين، ثم افتح: `https://khaledwaled6060.github.io/loda-ipa/web/`.

ملاحظات:

- ملفات سير العمل تحتاج صلاحية `workflow` عند الدفع برمز PAT، أو صلاحيات GitHub Actions الافتراضية للمستودع.
- في `pages.yml` تُستخدم صلاحيات `contents: read` و`pages: write` و`id-token: write`.
- إن غيّرت اسم المستخدم أو المستودع، عدّل `LODA_BASE_URL` في السير عملين و`meta.baseUrl` في الكتالوج الرئيسي والعينة، ثم أعد `npm run aggregate` و`npm run check`.
- `web/index.html` يحتوي وسوم Open Graph بعنوان الصورة والنشر الحاليين.

---

## 9. الشهادات والتوقيع على iPhone 13 / iOS 27.3.1

### ما يخصّ المستودع

- **لا ترفع أبدًا** شهادة التوقيع أو ملف التزويد أو كلمات المرور إلى المستودع. يمنع `.gitignore` ملفات مثل `*.p12`، `*.pfx`، `*.mobileprovision`، `*.provisionprofile`، `*.cer`، `*.crt`، `*.key`، `*.pem`، `*.ipa`، `*.app`، و`*.xcarchive`، إضافة إلى `.env` و`certificates/` و`secrets/`.
- الشهادات وملفات تعريف التزويد تُحفظ على جهازك فقط، خارج مجلد المشروع.
- قائمة فحص التوقيع داخل الواجهة تُحفظ في `localStorage` تحت المفتاح `loda.signingChecklist.v1` (قيم مربعات الاختيار فقط) ولا تُرسل إلى أي خادم ولا تُكتب في المستودع.

### دورة التوقيع والتثبيت

1. جهّز شهادة توقيع صالحة (شهادة Apple Developer إن كنت مسجلًا، أو شهادة تطوير مجانية عبر Apple ID عبر أدوات مثل AltStore/SideStore).
2. وقّع ملف IPA وشغّل الأدوات على حاسوبك (AltServer أو SideStore أو Feather/ESign بحسب أداتك)، مع إدخال كلمة مرور Apple ID عبر القنوات الرسمية فقط.
3. ثبّت التطبيق على الجهاز وفعّل الثقة بالشهادة عند الحاجة من: **الإعدادات → عام → VPN وإدارة الجهاز** ثم اختر الشهادة و«الثقة».
4. **مدة الصلاحية:** شهادات التطوير المجانية قصيرة الأجل (عادة 7 أيام) وتحتاج تحديثًا دوريًا، بينما شهادات المطوّر المدفوع أطول وفق شروط Apple السارية. لا توجد طريقة في هذا المستودع لتجاوز التوقيع أو فترات الصلاحية.
5. **iOS 27.3.1 وiPhone 13:** التوافق يعتمد على أداة التثبيت وإصدارها، ونوع الشهادة، وصلاحيات التطبيق (entitlements)، وتوافق IPA نفسه. الكتالوج يعرض `minOSVersion`/`maxOSVersion` ونطاق `targetDevice`، لكنه **لا يضمن** نجاح التثبيت أو التشغيل. لا يستخدم المشروع ثغرات أو استغلالًا أمنيًا ولا يدّعي معرفة تفاصيل داخلية لنظام iOS.

### استيراد المغذيات

- **AltStore / SideStore:** أضف رابط المغذيات من داخل التطبيق (**Sources → Add Source**) أو استخدم زر الفتح المباشر من الواجهة. تأكد أن الهاتف يمكنه الوصول إلى الرابط عبر HTTPS.
- **Feather:** استورد رابط `catalog/loda-feather-esign.json` بالطريقة التي يدعمها إصدارك (رابط مصدر أو ملف)، وإن لم يعمل المخطط المباشر فانسخ الرابط والصقه يدويًا.
- **ESign:** انسخ رابط المغذيات أو امسح رمز QR واتبع خطوات إضافة المصدر في تطبيقك؛ لا يوجد مخطط فتح مباشر موثّق نستخدمه.

> المغذيات الحالية تجريبية؛ روابط الـIPA على `example.invalid` لن تُنزّل شيئًا. استبدلها بروابط HTTPS حقيقية لملفات تملك حق توزيعها.

---

## 10. الأوامر المرجعية

| الأمر | الوظيفة |
| --- | --- |
| `npm ci` | تثبيت الاعتماديات بدقة من `package-lock.json` |
| `npm run aggregate` | تشغيل المحوّلات والدمج وإعادة توليد المغذيات الثلاثة |
| `npm run build` | توليد `loda-altstore.json` و`loda-feather-esign.json` من الرئيسي |
| `npm run validate` | تحقق كامل دون اتصال |
| `node scripts/validate-feeds.mjs --online` | فحص الروابط الشبكية غير التجريبية |
| `node scripts/validate-feeds.mjs --verify-sha256` | التحقق من بصمات SHA-256 عبر التنزيل |
| `npm test` | تشغيل اختبارات `node:test` |
| `npm run check` | `test` ثم `validate` |
| `npm run serve` | خادم معاينة محلي على `127.0.0.1:4173` |
| `LODA_BASE_URL=... npm run build` | توليد المغذيات بعنوان نشر مخصص |
| `LODA_NOW=... npm run aggregate` | تثبيت وقت `updatedAt` لنتيجة حتمية |
| `GITHUB_TOKEN=... npm run aggregate` | رفع حد طلبات GitHub API عند استخدام محوّل الإصدارات |

---

## 11. لماذا جمع «كل الألعاب المقرصنة» غير موثوق وغير آمن؟

لأن جمع روابط IPA من مواقع عامة أو سكربتات كشط (scraping) يسبب مشكلات عملية وقانونية وأمنية حقيقية:

- **انتهاك حقوق النشر:** أغلب الألعاب المقرصنة تعيد توزيع أصول محمية لا يملك المشروع ترخيصها. هذا يعرّض المستودع والحساب للإغلاق، ويعرّض المستخدم للمساءلة.
- **روابط هشة:** الروابط تُحذف أو تتغير أو تُستبدل بملفات مختلفة بعد النشر؛ لا يمكن ضمان وجود الملف أو أن محتواه هو ذاته. التحقق الدوري من كل رابط مكلف وقد يفشل باستمرار.
- **خطر أمني مباشر:** ملفات IPA من مصادر مجهولة قد تحتوي برمجيات خبيثة أو تعديلات على التوقيع أو صلاحيات خفية (entitlements) أو سرقة بيانات. لا توجد بصمة SHA-256 موثوقة أو سلسلة توريد يمكن التحقق منها.
- **تعطّل مع أدوات التثبيت وأنظمة iOS:** التعديلات غير القياسية قد تفشل مع تحديثات iOS 27.3.1 أو مع أدوات AltStore/SideStore/Feather/ESign، ولا يمكن ضمان الاشتغال أو التحديث.
- **إلغاء الشهادات وإساءة استخدامها:** استخدام شهادات أو حسابات مسرّبة أو معاد توزيعها قد يؤدي إلى إبطالها ومنع التطبيقات المرتبطة بها، وقد يشكّل انتهاكًا لشروط Apple.
- **صيانة بلا قيمة:** الكشط يحتاج سباقات لتحديث الروابط، وتنقية يدوية دائمة، ويترك الكتالوج مليئًا ببيانات ناقصة أو مكررة أو غير عربية، بعكس مصادر رسمية قليلة ومنتقاة.

لذلك يعتمد المشروع على محوّلات واضحة لمصادر مصرّح بها، وتحقق صارم من البنية، وفحص HTTPS، وبصمات اختيارية، وتنبيهات عربية شفافة.

---

## 12. استكشاف الأخطاء

| العَرَض | السبب المحتمل والحل |
| --- | --- |
| `node: command not found` | أضف Node إلى `PATH`: `export PATH="/home/khaled/.local/opt/node/bin:$PATH"` |
| الواجهة فارغة أو لا تظهر التطبيقات عند فتح الملف مباشرة | لا تستخدم `file://`؛ شغّل `npm run serve` وافتح `http://127.0.0.1:4173/web/` |
| `fetch` يفشل في الواجهة | تحقق من أن `catalog/` تُخدم بجانب `web/` على نفس النطاق، ومن ترويسات CSP/الشبكة |
| `npm run validate` يشتكي من رابط HTTP | كل الروابط يجب أن تكون HTTPS؛ عدّل الرابط في المصدر أو الكتالوج ثم أعد التوليد |
| معرّف حزمة مكرر | وحّد المصدرين لمعرّف واحد؛ المجمّع يدمج الإصدارات تلقائيًا، لكن اليدوي/المكرر في الملف الرئيسي يرفضه المخطط |
| `updatedAt` غير متوقع | يُضبط بـ`LODA_NOW` أو يُشتق من وقت التشغيل الحالي |
| فشل GitHub API بحد الطلبات (403/429) | اضبط `GITHUB_TOKEN` برمز قراءة فقط وأعد التشغيل |
| 404 في GitHub Releases | تحقق من `repo` وأن المستودع عام وأن الإصدارات تحتوي أصل `.ipa` يطابق `assetPattern` |
| أيقونة مفقودة أو استُخدمت الأيقونة الافتراضية | تحقق من مسار `iconPath` المحلي أو من رابط `iconURL`؛ راجع تنبيهات التقرير |
| `npm run aggregate` يفشل ولا يكتب شيئًا | جميع المصادر فشلت أو الكتالوج الناتج لم يجتز Zod؛ راجع رسائل التقرير بالعربية |
| AltStore/SideStore لا يستورد المصدر | يجب أن يكون الرابط العام HTTPS وقابلًا للوصول من الهاتف؛ روابط المعاينة المحلية لا تعمل |
| Feather لا يفتح المخطط المباشر | استخدم زر النسخ أو QR وأضف الرابط يدويًا |
| فشل توقيع/تثبيت على iOS 27.3.1 | راجع الشهادة وصلاحيات التطبيق وتوافق IPA؛ الكتالوج لا يتجاوز قيود Apple |
| اختبار `tests/serve.test.mjs` يفشل | تأكد من عدم استخدام المنفذ 4173 في اختبارات الخادم (تستخدم الاختبارات منفذًا عشوائيًا) ومن أن الملفات ضمن `web/` أو `catalog/` |

---

## 13. الاختبارات

```bash
npm test
```

تستخدم الاختبارات `node --test` دون أطر خارجية وتغطي:

- مخططات Zod والتوليد والتطبيع (`schema-feeds.test.mjs`)
- أداة التحقق، التكرار، الفحص الشبكي، وبصمات SHA-256 (`validate.test.mjs`)
- المحوّلات الثلاثة وأخطاء الشبكة/المعدل/404 برسائل عربية (`adapters.test.mjs`)
- أدوات التطبيع، QR، و`views` (`normalize-qr.test.mjs`)
- البحث العربي والروابط والثيم (`web-helpers.test.mjs`)
- خادم المعاينة والأمان والترويسات (`serve.test.mjs`)
- تجميع المصادر والدمج والفشل الجزئي (`aggregate.test.mjs`)

---

## 14. الترخيص والاعتمادات

- كود المشروع: **MIT** (انظر `LICENSE`).
- خطوط **Cairo** و**IBM Plex Sans Arabic**: رخصة **SIL Open Font License 1.1**، والنصوص في `web/assets/fonts/OFL-*.txt`.
- مكتبة **qrcode-generator** v2.0.4: رخصة **MIT**، منسوخة في `web/vendor/` مع نص الترخيص في `web/vendor/LICENSE-qrcode-generator.txt`.
- الاعتمادية الوحيدة: **zod** (MIT).
- تطبيقات العينة وأسماؤها وشعاراتها وأيقوناتها **محتوى تجريبي وهمي** أُنشئ للمشروع، وليست تطبيقات حقيقية.
