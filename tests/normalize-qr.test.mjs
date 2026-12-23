import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ICON_PATH,
  detectFeedFormat,
  makeUniqueSlug,
  normalizeArabic,
  normalizeBundleId,
  normalizeCategory,
  normalizeDate,
  normalizeHttpsUrl,
  normalizeOsVersion,
  normalizeSha256,
  normalizeSize,
  normalizeTintColor,
  slugify,
  sortAndDedupeVersions,
} from '../adapters/lib/normalize.mjs';
import { buildQrModel, renderQrSvg } from '../web/js/qr.js';
import { toWebAsset, compatibilityText } from '../web/js/views.js';

test('normalizeArabic يوحّد الهمزات والتشكيل للبحث', () => {
  assert.equal(normalizeArabic('مِرقاب'), normalizeArabic('مرقاب'));
  assert.equal(normalizeArabic('أَكْثَر'), 'اكثر');
  assert.equal(normalizeArabic('مكتبة'), 'مكتبه');
  assert.equal(normalizeArabic(null), '');
});

test('normalizeBundleId وslugify يتحققان من الصيغ', () => {
  assert.equal(normalizeBundleId('com.example.app'), 'com.example.app');
  assert.equal(normalizeBundleId('com.example.my-app2'), 'com.example.my-app2');
  assert.equal(normalizeBundleId('بدون-نقاط'), null);
  assert.equal(normalizeBundleId('com..app'), null);
  assert.equal(normalizeBundleId('has space.app'), null);
  assert.equal(normalizeBundleId(123), null);

  assert.equal(slugify('My App 2'), 'my-app-2');
  assert.equal(slugify('  ---  '), 'app');
  assert.equal(slugify('تطبيق عربي'), 'app');
  assert.equal(slugify('تطبيق عربي', 'loda'), 'loda');

  const used = new Set(['app']);
  assert.equal(makeUniqueSlug('app', used), 'app-2');
  assert.equal(makeUniqueSlug('app', used), 'app-3');
  assert.equal(used.size, 3);
});

test('normalizeDate وnormalizeSize وnormalizeOsVersion يتعاملان مع القيم الحدّية', () => {
  assert.equal(normalizeDate('2026-12-10'), '2026-12-10');
  assert.equal(normalizeDate('2026-1-5T23:30:00Z'), '2026-01-05');
  assert.equal(normalizeDate('2026-02-30'), null);
  assert.equal(normalizeDate('ليس تاريخًا'), null);
  assert.equal(normalizeDate('', '2026-01-01'), '2026-01-01');

  assert.equal(normalizeSize(1024), 1024);
  assert.equal(normalizeSize('2048'), 2048);
  assert.equal(normalizeSize('2048.9'), 2048);
  assert.equal(normalizeSize(0), null);
  assert.equal(normalizeSize(-5), null);
  assert.equal(normalizeSize('abc'), null);
  assert.equal(normalizeSize(Number.MAX_SAFE_INTEGER + 10), null);

  assert.equal(normalizeOsVersion('16.0'), '16.0');
  assert.equal(normalizeOsVersion('27.3.1'), '27.3.1');
  assert.equal(normalizeOsVersion('16.0.0.1'), null);
  assert.equal(normalizeOsVersion('iOS 16'), null);
});

test('normalizeSha256 وnormalizeTintColor يطبّعان الصيغ ويستخدمان البدائل', () => {
  const hex = 'A'.repeat(64);
  assert.equal(normalizeSha256(`sha256:${hex}`), 'a'.repeat(64));
  assert.equal(normalizeSha256('a'.repeat(63)), null);
  assert.equal(normalizeSha256('z'.repeat(64)), null);
  assert.equal(normalizeSha256(undefined), null);

  assert.equal(normalizeTintColor('#2bb6a3'), '#2BB6A3');
  assert.equal(normalizeTintColor('2bb6a3'), '#2BB6A3');
  assert.equal(normalizeTintColor('غير لون', '#123456'), '#123456');
  assert.equal(normalizeTintColor(null, '#123456'), '#123456');
});

test('normalizeCategory يقبل التصنيفات والمرادفات والتسميات العربية', () => {
  assert.equal(normalizeCategory('photo-video'), 'photo-video');
  assert.equal(normalizeCategory('productivity'), 'utilities');
  assert.equal(normalizeCategory('Game'), 'games');
  assert.equal(normalizeCategory('أدوات'), 'utilities');
  assert.equal(normalizeCategory('ترفيه'), 'entertainment');
  assert.equal(normalizeCategory('غير-موجود'), 'other');
  assert.equal(normalizeCategory(null, 'lifestyle'), 'lifestyle');
});

test('normalizeHttpsUrl يرفض HTTP وبيانات الاعتماد ويقبل HTTPS', () => {
  assert.equal(normalizeHttpsUrl('https://example.org/app.ipa'), 'https://example.org/app.ipa');
  assert.equal(normalizeHttpsUrl(' http://example.org/app.ipa '), null);
  assert.equal(normalizeHttpsUrl('https://user:pass@example.org/app.ipa'), null);
  assert.equal(normalizeHttpsUrl('ليس رابطًا'), null);
  assert.equal(normalizeHttpsUrl(123), null);
});

test('sortAndDedupeVersions يرتّب تنازليًا ويزيل التكرار مع تنبيه', () => {
  const versions = [
    { version: '1.2.0', buildVersion: '120', date: '2026-01-01' },
    { version: '1.10.0', buildVersion: '1100', date: '2026-03-01' },
    { version: '1.2.0', buildVersion: '120', date: '2026-01-01' },
    { version: '1.9.0', buildVersion: '190', date: '2026-03-01' },
  ];
  const warnings = [];
  const sorted = sortAndDedupeVersions(versions, (message) => warnings.push(message));
  assert.deepEqual(
    sorted.map((version) => version.version),
    ['1.10.0', '1.9.0', '1.2.0'],
  );
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /مكرر/);
});

test('detectFeedFormat يتعرف على الصيغ الثلاث', () => {
  assert.equal(detectFeedFormat({ format: 'loda-feather-esign', apps: [] }), 'feather-esign');
  assert.equal(detectFeedFormat({ schemaVersion: '1.0.0', meta: {}, apps: [] }), 'master');
  assert.equal(detectFeedFormat({ name: 'x', identifier: 'a.b', apps: [] }), 'altstore');
  assert.equal(detectFeedFormat({ identifier: 'a.b', apps: [] }), 'altstore');
  assert.equal(detectFeedFormat([]), 'unknown');
  assert.equal(detectFeedFormat(null), 'unknown');
  assert.equal(detectFeedFormat({ apps: [] }), 'unknown');
});

test('DEFAULT_ICON_PATH مسار نسبي آمن', () => {
  assert.equal(DEFAULT_ICON_PATH, 'catalog/assets/loda-icon.png');
});

/* ------------------------------ QR ------------------------------ */

test('buildQrModel ينتج مصفوفة مربعة ثابتة لنفس النص', () => {
  const text = 'https://khaledwaled6060.github.io/loda-ipa/catalog/loda-altstore.json';
  const model = buildQrModel(text);
  assert.equal(model.text, text);
  assert.equal(model.quietZone, 4);
  assert.ok(model.count >= 21 && model.count <= 177);
  assert.equal(model.rows.length, model.count);
  assert.ok(model.rows.every((row) => row.length === model.count && /^[01]+$/.test(row)));

  const again = buildQrModel(text);
  assert.deepEqual(again.rows, model.rows);

  const other = buildQrModel(`${text}?v=2`);
  assert.notDeepEqual(other.rows, model.rows);

  assert.throws(() => buildQrModel(''), /فارغ/);
  assert.throws(() => buildQrModel('نص', 'Z'), /تصحيح/);
});

class FakeNode {
  constructor(tagName) {
    this.tagName = tagName;
    this.attrs = {};
    this.children = [];
    this._text = '';
  }
  setAttribute(name, value) {
    this.attrs[name] = String(value);
  }
  append(...nodes) {
    this.children.push(...nodes);
  }
  set textContent(value) {
    this._text = String(value);
  }
  get textContent() {
    return this._text;
  }
}

test('renderQrSvg يرسم SVG آمنًا بخلفية بيضاء ووحدات داكنة دون innerHTML', () => {
  const fakeDocument = { createElementNS: (ns, tag) => new FakeNode(`${ns}:${tag}`) };
  const label = 'رمز QR لمغذّى AltStore';
  const svg = renderQrSvg('https://example.org/loda/catalog/loda-altstore.json', {
    label,
    documentRef: fakeDocument,
  });
  const model = buildQrModel('https://example.org/loda/catalog/loda-altstore.json');
  const total = model.count + 8;

  assert.equal(svg.tagName, 'http://www.w3.org/2000/svg:svg');
  assert.equal(svg.attrs.class, 'qr-svg');
  assert.equal(svg.attrs.role, 'img');
  assert.equal(svg.attrs['aria-label'], label);
  assert.equal(svg.attrs.viewBox, `0 0 ${total} ${total}`);
  assert.equal(svg.attrs['shape-rendering'], 'crispEdges');
  assert.equal(svg.children.length, 3);

  const [title, background, modules] = svg.children;
  assert.equal(title.tagName, 'http://www.w3.org/2000/svg:title');
  assert.equal(title.textContent, label);
  assert.equal(background.attrs.fill, '#FFFFFF');
  assert.equal(background.attrs.width, String(total));
  assert.equal(background.attrs.height, String(total));
  assert.equal(modules.attrs.fill, '#0B1220');
  assert.match(modules.attrs.d, /^M\d+ \d+h\d+v1h-\d+z/);
  assert.equal(modules.attrs.d.includes('<'), false);
});

/* ------------------------------ أدوات views الخالصة ------------------------------ */

test('toWebAsset يحوّل المسارات النسبية الآمنة فقط', () => {
  assert.equal(toWebAsset('catalog/assets/icons/miraqab.png'), '../catalog/assets/icons/miraqab.png');
  assert.equal(toWebAsset('/catalog/assets/icons/x.png'), '../catalog/assets/icons/x.png');
  assert.equal(toWebAsset('../package.json'), '../catalog/assets/loda-icon.png');
  assert.equal(toWebAsset('https://evil.example/x.png'), '../catalog/assets/loda-icon.png');
  assert.equal(toWebAsset(''), '../catalog/assets/loda-icon.png');
  assert.equal(toWebAsset(null), '../catalog/assets/loda-icon.png');
});

test('compatibilityText يصيغ نطاق توافق iOS بالعربية', () => {
  assert.equal(compatibilityText({ minOSVersion: '16.0', maxOSVersion: null }), 'iOS 16.0 فأحدث');
  assert.equal(compatibilityText({ minOSVersion: '16.0', maxOSVersion: '18.0' }), 'iOS 16.0 – 18.0');
  assert.equal(compatibilityText({ minOSVersion: '17.0', maxOSVersion: '17.0' }), 'iOS 17.0');
  assert.equal(compatibilityText({ minOSVersion: null, maxOSVersion: '18.0' }), 'حتى iOS 18.0');
  assert.equal(compatibilityText({ minOSVersion: null, maxOSVersion: null }), 'غير محددة');
});
