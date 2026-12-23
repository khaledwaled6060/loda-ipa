import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  altstoreSchema,
  featherEsignSchema,
  formatSchemaIssues,
  masterSchema,
} from '../scripts/lib/schemas.mjs';
import {
  buildAllFeeds,
  buildAltstore,
  buildFeatherEsign,
  joinBase,
  normalizeBaseUrl,
  resolveBaseUrl,
} from '../scripts/lib/feeds.mjs';

const catalogUrl = (name) => new URL(`../catalog/${name}`, import.meta.url);

async function readCatalog(name) {
  return JSON.parse(await readFile(catalogUrl(name), 'utf8'));
}

function walkKeys(node, visitor) {
  if (Array.isArray(node)) {
    for (const item of node) walkKeys(item, visitor);
  } else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      visitor(key, value);
      walkKeys(value, visitor);
    }
  }
}

test('الملفات الثلاثة المولّدة تجتاز المخططات الصارمة', async () => {
  const master = masterSchema.safeParse(await readCatalog('loda-master.json'));
  assert.equal(master.success, true, master.success ? '' : formatSchemaIssues(master.error).join('\n'));
  const altstore = altstoreSchema.safeParse(await readCatalog('loda-altstore.json'));
  assert.equal(altstore.success, true, altstore.success ? '' : formatSchemaIssues(altstore.error).join('\n'));
  const feather = featherEsignSchema.safeParse(await readCatalog('loda-feather-esign.json'));
  assert.equal(feather.success, true, feather.success ? '' : formatSchemaIssues(feather.error).join('\n'));
  assert.ok(master.data.apps.length >= 1);
  assert.ok(master.data.apps.every((app) => app.versions.length >= 1));
  assert.ok(master.data.apps.some((app) => app.isSample === true));
});

test('buildAllFeeds يشتق العناوين من baseUrl ويتجنب marketplaceID', async () => {
  const master = await readCatalog('loda-master.json');
  const built = buildAllFeeds(master, { baseUrl: 'https://cdn.example.org/loda/', env: {} });
  assert.equal(built.baseUrl, 'https://cdn.example.org/loda');
  assert.equal(built.altstore.sourceURL, 'https://cdn.example.org/loda/catalog/loda-altstore.json');
  assert.equal(built.altstore.website, 'https://cdn.example.org/loda/web/');
  assert.equal(built.featherEsign.sourceURL, 'https://cdn.example.org/loda/catalog/loda-feather-esign.json');
  assert.equal(built.altstore.apps.length, master.apps.length);
  assert.equal(built.featherEsign.apps.length, master.apps.length);

  walkKeys(built.altstore, (key, value) => {
    assert.notEqual(key, 'marketplaceID', 'حقل marketplaceID يجب ألا يظهر في مغذّى AltStore');
    if (key.toLowerCase().endsWith('url') && typeof value === 'string') {
      assert.ok(value.startsWith('https://'), `الرابط يجب أن يكون HTTPS: ${value}`);
    }
  });

  for (const [index, app] of built.altstore.apps.entries()) {
    const source = master.apps[index];
    assert.equal(app.versions.length, source.versions.length);
    const latest = app.versions[0];
    assert.equal(app.version, latest.version);
    assert.equal(app.versionDate, latest.date);
    assert.equal(app.size, latest.size);
    assert.equal(app.downloadURL, latest.downloadURL);
    assert.equal(app.iconURL, `https://cdn.example.org/loda/${source.iconPath}`);
    assert.deepEqual(app.appPermissions, { entitlements: [], privacy: {} });
  }
});

test('normalizeBaseUrl يرفض HTTP والمعاملات وبيانات الاعتماد ويقبل مسارًا فرعيًا', () => {
  assert.equal(normalizeBaseUrl('https://user.github.io/loda/'), 'https://user.github.io/loda');
  assert.equal(normalizeBaseUrl(' https://example.org '), 'https://example.org');
  assert.throws(() => normalizeBaseUrl('http://example.org'), /https/);
  assert.throws(() => normalizeBaseUrl('https://example.org/?x=1'), /استعلام/);
  assert.throws(() => normalizeBaseUrl('https://example.org/#top'), /استعلام|مرساة/);
  assert.throws(() => normalizeBaseUrl('https://user:pass@example.org'), /اسم مستخدم/);
  assert.throws(() => normalizeBaseUrl(''), /مفقود/);
  assert.throws(() => normalizeBaseUrl('ليس رابطًا'), /صالحًا/);
});

test('resolveBaseUrl يحترم أولوية baseUrl ثم متغير البيئة ثم meta.baseUrl', async () => {
  const master = await readCatalog('loda-master.json');
  assert.equal(
    resolveBaseUrl(master, { env: { LODA_BASE_URL: 'https://env.example.org/site' } }),
    'https://env.example.org/site',
  );
  assert.equal(
    resolveBaseUrl(master, {
      baseUrl: 'https://arg.example.org/',
      env: { LODA_BASE_URL: 'https://env.example.org/site' },
    }),
    'https://arg.example.org',
  );
  assert.equal(resolveBaseUrl(master, { env: {} }), normalizeBaseUrl(master.meta.baseUrl));
});

test('joinBase يوحّد الشرطات المائلة', () => {
  assert.equal(joinBase('https://example.org/app/', 'catalog/x.json'), 'https://example.org/app/catalog/x.json');
  assert.equal(joinBase('https://example.org/app', '/catalog/x.json'), 'https://example.org/app/catalog/x.json');
  assert.equal(joinBase('https://example.org/app', ''), 'https://example.org/app/');
});

test('المخطط الرئيسي يرفض معرّف حزمة مكررًا', async () => {
  const master = structuredClone(await readCatalog('loda-master.json'));
  master.apps[1].bundleIdentifier = master.apps[0].bundleIdentifier;
  const result = masterSchema.safeParse(master);
  assert.equal(result.success, false);
  assert.match(formatSchemaIssues(result.error).join('\n'), /مكرر/);
});

test('المخطط الرئيسي يرفض روابط HTTP وبصمات غير صالحة وتواريخ غير صالحة وحقولًا إضافية', async () => {
  const base = await readCatalog('loda-master.json');

  const httpClone = structuredClone(base);
  httpClone.apps[0].downloadURL = 'http://example.invalid/app.ipa';
  assert.equal(masterSchema.safeParse(httpClone).success, false);

  const shaClone = structuredClone(base);
  shaClone.apps[0].sha256 = 'abc123';
  shaClone.apps[0].versions[0].sha256 = 'abc123';
  assert.equal(masterSchema.safeParse(shaClone).success, false);

  const dateClone = structuredClone(base);
  dateClone.apps[0].versionDate = '2026-02-30';
  dateClone.apps[0].versions[0].date = '2026-02-30';
  assert.equal(masterSchema.safeParse(dateClone).success, false);

  const extraClone = structuredClone(base);
  extraClone.apps[0].marketplaceID = 'should-not-exist';
  assert.equal(masterSchema.safeParse(extraClone).success, false);

  const osClone = structuredClone(base);
  osClone.apps[0].minOSVersion = '20.0';
  osClone.apps[0].maxOSVersion = '18.0';
  osClone.apps[0].versions[0].minOSVersion = '20.0';
  osClone.apps[0].versions[0].maxOSVersion = '18.0';
  assert.equal(masterSchema.safeParse(osClone).success, false);
});

test('المخطط الرئيسي يرفض ترتيب الإصدارات غير التنازلي وعدم تطابق الحقول العليا', async () => {
  const base = await readCatalog('loda-master.json');
  assert.ok(base.apps[0].versions.length >= 2, 'العينة تحتاج إصدارين على الأقل');

  const unsorted = structuredClone(base);
  [unsorted.apps[0].versions[0], unsorted.apps[0].versions[1]] = [
    unsorted.apps[0].versions[1],
    unsorted.apps[0].versions[0],
  ];
  assert.equal(masterSchema.safeParse(unsorted).success, false);

  const mismatch = structuredClone(base);
  mismatch.apps[0].size += 1;
  const result = masterSchema.safeParse(mismatch);
  assert.equal(result.success, false);
  assert.match(formatSchemaIssues(result.error).join('\n'), /versions\[0\]/);
});

test('بناء المغذيات يرفض الكتالوج الرئيسي غير الصالح قبل الكتابة', async () => {
  const master = await readCatalog('loda-master.json');
  master.apps[0].downloadURL = 'http://insecure.example/app.ipa';
  assert.throws(() => buildAllFeeds(master, { baseUrl: 'https://example.org', env: {} }), /لم يجتز التحقق/);
});

test('buildAltstore وbuildFeatherEsign منفردين يعيدان نفس البنية المتوقعة', async () => {
  const master = await readCatalog('loda-master.json');
  const altstore = buildAltstore(master, 'https://example.org/loda');
  assert.equal(altstore.nsfw, false);
  assert.equal(altstore.apps.length, master.apps.length);
  const feather = buildFeatherEsign(master, 'https://example.org/loda');
  assert.equal(feather.format, 'loda-feather-esign');
  assert.equal(feather.formatVersion, '1.0.0');
  assert.ok(feather.apps.every((app) => typeof app.changelogAr === 'string' && app.changelogAr.length > 0));
  assert.ok(feather.apps.every((app) => app.sha256 === null || /^[a-f0-9]{64}$/.test(app.sha256)));
});
