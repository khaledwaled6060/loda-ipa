import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CATEGORY_LABELS,
  SORT_OPTIONS,
  arabicCount,
  filterAndSortApps,
  formatArabicDate,
  formatBytes,
  getCategoryCounts,
  normalizeArabic,
  scoreApp,
  tokenize,
} from '../web/js/search.js';
import {
  altstoreSourceLink,
  featherSourceLink,
  isHttpsUrl,
  isLocalOrReservedHost,
  resolveFeedUrls,
  sidestoreSourceLink,
} from '../web/js/links.js';

const APPS = [
  {
    slug: 'miraqab',
    name: 'مِرقاب',
    nameEn: 'Miraqab',
    bundleIdentifier: 'com.loda.sample.miraqab',
    developerName: 'استوديو مِرقال',
    subtitle: 'رفيق هادئ للصلاة والأذكار اليومية.',
    localizedDescription: 'تطبيق عربي يجمع مواقيت الصلاة والذكر.',
    tags: ['صلاة', 'أذكار'],
    category: 'lifestyle',
    featured: true,
    version: '2.4.0',
    versionDate: '2026-12-10',
    versions: [{ version: '2.4.0' }, { version: '2.3.1' }, { version: '2.2.0' }],
  },
  {
    slug: 'daftar',
    name: 'دَفتَر',
    nameEn: 'Daftar',
    bundleIdentifier: 'com.loda.sample.daftar',
    developerName: 'بيت الحروف',
    subtitle: 'دفتر ملاحظات عربي بسيط.',
    localizedDescription: 'دوّن أفكارك ومهامك.',
    tags: ['ملاحظات', 'إنتاجية'],
    category: 'utilities',
    featured: true,
    version: '1.9.0',
    versionDate: '2026-11-22',
    versions: [{ version: '1.9.0' }, { version: '1.8.0' }],
  },
  {
    slug: 'luqta',
    name: 'لُقطة',
    nameEn: 'Luqta',
    bundleIdentifier: 'com.loda.sample.luqta',
    developerName: 'مختبر الضوء',
    subtitle: 'التقط لحظاتك.',
    localizedDescription: 'محرر صور خفيف.',
    tags: ['صور'],
    category: 'photo-video',
    featured: false,
    version: '1.0.0',
    versionDate: '2026-12-18',
    versions: [{ version: '1.0.0' }],
  },
];

test('normalizeArabic يزيل التشكيل ويوحّد الهمزات والياء والتاء المربوطة', () => {
  assert.equal(normalizeArabic('مِرقاب'), normalizeArabic('مرقاب'));
  assert.equal(normalizeArabic('أَذْكَار'), normalizeArabic('اذكار'));
  assert.equal(normalizeArabic('مكتبة'), normalizeArabic('مكتبه'));
  assert.equal(normalizeArabic('  دَفتَر   عربي  '), 'دفتر عربي');
  assert.equal(normalizeArabic('إنتاجيّة'), normalizeArabic('انتاجيه'));
  assert.equal(normalizeArabic(null), '');
  assert.equal(normalizeArabic('Miraqab'), 'miraqab');
});

test('tokenize يقسّم الاستعلام ويوحّده ويزيل التكرار', () => {
  assert.deepEqual(tokenize('مِرقاب   مرقاب'), ['مرقاب']);
  assert.deepEqual(tokenize('  '), []);
  assert.deepEqual(tokenize('صلاة أذكار'), ['صلاه', 'اذكار']);
});

test('scoreApp يطابق الأسماء والوسوم والمطورين ويتجاهل التشكيل', () => {
  const tokens = tokenize('مرقاب');
  assert.ok(scoreApp(APPS[0], tokens) > 0);
  assert.ok(scoreApp(APPS[0], tokenize('صلاة')) > 0);
  assert.ok(scoreApp(APPS[0], tokenize('مرقال')) > 0, 'المطور «استوديو مِرقال» يجب أن يُطابق');
  assert.ok(scoreApp(APPS[0], tokenize('Miraqab')) > 0);
  assert.equal(scoreApp(APPS[1], tokenize('مرقاب')), 0);
  assert.equal(scoreApp(APPS[0], []), 0);
  assert.ok(scoreApp(APPS[0], tokenize('مرقاب')) > scoreApp(APPS[0], tokenize('الأذكار')));
});

test('filterAndSortApps يطبّق البحث والتصنيف والمميزة والترتيب دون تعديل الأصل', () => {
  const original = APPS.map((app) => app.slug);
  assert.deepEqual(
    filterAndSortApps(APPS, { query: 'مرقاب' }).map((app) => app.slug),
    ['miraqab'],
  );
  assert.deepEqual(
    filterAndSortApps(APPS, { category: 'lifestyle' }).map((app) => app.slug),
    ['miraqab'],
  );
  assert.deepEqual(
    filterAndSortApps(APPS, { featuredOnly: true }).map((app) => app.slug),
    ['miraqab', 'daftar'],
  );
  assert.deepEqual(
    filterAndSortApps(APPS, { sort: 'newest' }).map((app) => app.slug),
    ['luqta', 'miraqab', 'daftar'],
  );
  assert.deepEqual(
    filterAndSortApps(APPS, { sort: 'versions' }).map((app) => app.slug),
    ['miraqab', 'daftar', 'luqta'],
  );
  assert.deepEqual(
    filterAndSortApps(APPS, { query: 'غير موجود إطلاقًا' }).map((app) => app.slug),
    [],
  );
  assert.deepEqual(APPS.map((app) => app.slug), original);
  assert.deepEqual(
    filterAndSortApps(APPS, { query: 'ملاحظات', category: 'lifestyle' }).map((app) => app.slug),
    [],
  );
});

test('filterAndSortApps يعطي الأولوية لنتيجة البحث عند وجود استعلام', () => {
  const apps = [
    { ...APPS[1], slug: 'b', name: 'تطبيق', subtitle: 'يتحدث عن الصلاة', tags: ['عام'] },
    { ...APPS[0], slug: 'a', name: 'صلاة', subtitle: 'وصف عام', tags: ['عام'] },
  ];
  const result = filterAndSortApps(apps, { query: 'صلاة', sort: 'curated' });
  assert.equal(result[0].slug, 'a');
});

test('getCategoryCounts يعيد التصنيفات الموجودة فقط وبترتيب ثابت', () => {
  const counts = getCategoryCounts(APPS, CATEGORY_LABELS);
  assert.deepEqual(counts, [
    { key: 'lifestyle', label: 'أسلوب حياة', count: 1 },
    { key: 'utilities', label: 'أدوات مساعدة', count: 1 },
    { key: 'photo-video', label: 'صور وفيديو', count: 1 },
  ]);
  assert.deepEqual(getCategoryCounts([], CATEGORY_LABELS), []);
});

test('SORT_OPTIONS تطابق خيارات الواجهة العربية', () => {
  assert.deepEqual(
    SORT_OPTIONS.map((option) => option.value),
    ['curated', 'newest', 'name', 'versions'],
  );
});

test('arabicCount يطبّق صيغ المفرد والمثنى والجمع', () => {
  const forms = { one: 'إصدار واحد', two: 'إصداران', few: '{n} إصدارات', many: '{n} إصدارًا' };
  assert.equal(arabicCount(0, forms), '0 إصدارًا');
  assert.equal(arabicCount(1, forms), 'إصدار واحد');
  assert.equal(arabicCount(2, forms), 'إصداران');
  assert.equal(arabicCount(5, forms), '5 إصدارات');
  assert.equal(arabicCount(11, forms), '11 إصدارًا');
  assert.equal(arabicCount(100, forms), '100 إصدارًا');
  assert.equal(arabicCount(0, { ...forms, zero: 'لا إصدارات' }), 'لا إصدارات');
});

test('formatBytes وformatArabicDate ينتجان نصًا عربيًا مفهومًا', () => {
  assert.equal(formatBytes(0), 'غير محدد');
  assert.equal(formatBytes(null), 'غير محدد');
  assert.equal(formatBytes(512), '512 بايت');
  assert.equal(formatBytes(18 * 1024 * 1024), '18 ميجابايت');
  assert.equal(formatBytes(1536), '1.5 كيلوبايت');

  const date = formatArabicDate('2026-12-10');
  assert.match(date, /2026/);
  assert.match(date, /ديسمبر/);
  assert.equal(formatArabicDate('غير تاريخ'), 'غير تاريخ');
  assert.equal(formatArabicDate(''), 'غير محدد');
});

test('روابط الفتح المباشر تُبنى وتُرمَّز بشكل صحيح', () => {
  const feed = 'https://example.org/loda/catalog/loda-altstore.json';
  assert.equal(
    altstoreSourceLink(feed),
    `altstore://source?url=${encodeURIComponent(feed)}`,
  );
  assert.equal(
    sidestoreSourceLink(feed),
    `sidestore://source?url=${encodeURIComponent(feed)}`,
  );
  assert.equal(featherSourceLink(feed), `feather://source/${feed}`);
  assert.match(altstoreSourceLink(feed), /url=https%3A%2F%2Fexample\.org/);
});

test('isHttpsUrl وisLocalOrReservedHost يتعرفان على الروابط الآمنة والمحلية', () => {
  assert.equal(isHttpsUrl('https://example.org/feed.json'), true);
  assert.equal(isHttpsUrl('http://example.org/feed.json'), false);
  assert.equal(isHttpsUrl('https://user:pass@example.org/feed.json'), false);
  assert.equal(isHttpsUrl('ليس رابطًا'), false);
  assert.equal(isLocalOrReservedHost('localhost'), true);
  assert.equal(isLocalOrReservedHost('127.0.0.1'), true);
  assert.equal(isLocalOrReservedHost('192.168.1.20'), true);
  assert.equal(isLocalOrReservedHost('loda.example'), true);
  assert.equal(isLocalOrReservedHost('example.invalid'), true);
  assert.equal(isLocalOrReservedHost('user.github.io'), false);
  assert.equal(isLocalOrReservedHost(''), true);
});

test('resolveFeedUrls يشتق روابط https من موقع الصفحة العامة', () => {
  const result = resolveFeedUrls({ pageUrl: 'https://user.github.io/loda/web/index.html' });
  assert.equal(result.mode, 'public');
  assert.equal(result.warning, null);
  assert.deepEqual(result.urls, {
    master: 'https://user.github.io/loda/catalog/loda-master.json',
    altstore: 'https://user.github.io/loda/catalog/loda-altstore.json',
    feather: 'https://user.github.io/loda/catalog/loda-feather-esign.json',
  });
});

test('resolveFeedUrls في المعاينة المحلية يعرض الروابط المعلنة مع تنبيه', () => {
  const declared = {
    master: 'https://loda.example/catalog/loda-master.json',
    altstore: 'https://loda.example/catalog/loda-altstore.json',
    feather: 'https://loda.example/catalog/loda-feather-esign.json',
  };
  const local = resolveFeedUrls({ pageUrl: 'http://127.0.0.1:4173/web/', declared });
  assert.equal(local.mode, 'declared');
  assert.deepEqual(local.urls, declared);
  assert.match(local.warning, /محليًا/);
  assert.match(local.warning, /loda\.example/);

  const insecure = resolveFeedUrls({
    pageUrl: 'http://localhost:4173/web/',
    declared: { ...declared, altstore: 'http://insecure.example/feed.json' },
  });
  assert.equal(insecure.urls.altstore, null);
  assert.equal(insecure.urls.master, declared.master);
});

test('resolveFeedUrls بلا بيانات كافية يعيد unavailable مع تنبيه واضح', () => {
  const result = resolveFeedUrls({ pageUrl: 'http://localhost:4173/web/', declared: {} });
  assert.equal(result.mode, 'unavailable');
  assert.equal(result.urls.altstore, null);
  assert.match(result.warning, /HTTPS/);
});
