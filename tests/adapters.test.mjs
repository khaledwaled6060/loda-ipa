import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { runAdapter, ADAPTER_TYPES } from '../adapters/index.mjs';
import { SourceError, fetchJson } from '../adapters/lib/http.mjs';
import { load as loadJsonFeed } from '../adapters/json-feed.mjs';
import { load as loadGithub } from '../adapters/github-releases.mjs';
import { load as loadLocal } from '../adapters/local-manifest.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const readJson = async (relative) => JSON.parse(await readFile(new URL(`../${relative}`, import.meta.url), 'utf8'));

function makeContext(overrides = {}) {
  return {
    root: ROOT,
    env: {},
    fetchImpl: async () => {
      throw new Error('لم يكن يُفترض إجراء طلب شبكة في هذا الاختبار');
    },
    source: { id: 'test-source', type: 'local-manifest', name: 'مصدر اختبار', url: 'test' },
    defaults: {},
    overrides: {},
    featuredBundleIDs: new Set(),
    resolveIcon: async ({ iconPath }) => iconPath ?? 'catalog/assets/loda-icon.png',
    warn: () => {},
    ...overrides,
  };
}

test('ADAPTER_TYPES تشمل المحوّلات الثلاثة المطلوبة', () => {
  assert.deepEqual([...ADAPTER_TYPES].sort(), ['github-releases', 'json-feed', 'local-manifest']);
});

test('local-manifest يستورد ملف العينة الرئيسي ويحوّله إلى صيغة موحّدة', async () => {
  const result = await runAdapter(
    {
      id: 'samples',
      type: 'local-manifest',
      name: 'العينة',
      path: 'adapters/fixtures/sample-catalog.json',
      format: 'master',
    },
    makeContext(),
  );
  assert.equal(result.detectedFormat, 'master');
  assert.equal(result.apps.length, 8);
  for (const app of result.apps) {
    assert.equal(app.source.id, 'test-source');
    assert.equal(app.isSample, true);
    assert.ok(app.bundleIdentifier.startsWith('com.loda.sample.'));
    assert.ok(app.versions.length >= 1);
    assert.ok(app.iconPath.startsWith('catalog/assets/icons/'));
  }
  assert.deepEqual(result.warnings, []);
});

test('local-manifest يرفض المسار المفقود والصيغة غير المعروفة برسائل عربية', async () => {
  await assert.rejects(
    () => loadLocal({ type: 'local-manifest', name: 'بدون مسار' }, makeContext()),
    (error) => error instanceof SourceError && /path/.test(error.message),
  );
  await assert.rejects(
    () => loadLocal({ path: 'adapters/fixtures/sample-catalog.json', format: 'xml' }, makeContext()),
    (error) => error instanceof SourceError && /غير مدعومة/.test(error.message),
  );
  await assert.rejects(
    () => loadLocal({ path: 'adapters/fixtures/does-not-exist.json' }, makeContext()),
    (error) => error instanceof SourceError && /تعذّر|غير موجود|ENOENT/.test(error.message),
  );
});

test('json-feed يجلب مغذّى AltStore ويمكن الكشف التلقائي عن صيغته', async () => {
  const altstore = await readJson('catalog/loda-altstore.json');
  const calls = [];
  const result = await runAdapter(
    {
      id: 'remote-altstore',
      type: 'json-feed',
      name: 'مغذّى بعيد',
      url: 'https://feeds.example.org/loda-altstore.json',
      format: 'auto',
      headers: { 'x-custom': 'ok', 'bad header': 'ignored' },
    },
    makeContext({
      fetchImpl: async (url, options) => {
        calls.push({ url, options });
        return new Response(JSON.stringify(altstore), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      },
    }),
  );
  assert.equal(result.detectedFormat, 'altstore');
  assert.equal(result.apps.length, altstore.apps.length);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.headers['x-custom'], 'ok');
  assert.equal(calls[0].options.headers['bad header'], undefined);
  assert.equal(result.apps[0].version, altstore.apps[0].version);
  assert.ok(result.apps.every((app) => app.slug && app.bundleIdentifier));
});

test('json-feed يحوّل مغذّى Feather/ESign إلى الصيغة الموحّدة', async () => {
  const feather = await readJson('catalog/loda-feather-esign.json');
  const result = await runAdapter(
    { id: 'remote-feather', type: 'json-feed', name: 'Feather', url: 'https://feeds.example.org/feather.json' },
    makeContext({
      fetchImpl: async () => new Response(JSON.stringify(feather), { status: 200 }),
    }),
  );
  assert.equal(result.detectedFormat, 'feather-esign');
  assert.equal(result.apps.length, feather.apps.length);
  assert.equal(result.apps[0].changelogAr, feather.apps[0].changelogAr);
});

test('json-feed يرفض HTTP ويرجع أخطاء عربية للاستجابات غير JSON', async () => {
  await assert.rejects(
    () => loadJsonFeed({ url: 'http://insecure.example.org/feed.json' }, makeContext()),
    (error) => error instanceof SourceError && /HTTPS/.test(error.message),
  );
  await assert.rejects(
    () => loadJsonFeed({ url: 'https://feeds.example.org/feed.json' }, makeContext()),
    (error) => error instanceof SourceError && /تعذّر الاتصال/.test(error.message),
  );
  await assert.rejects(
    () =>
      loadJsonFeed(
        { url: 'https://feeds.example.org/feed.json' },
        makeContext({
          fetchImpl: async () =>
            new Response('<!doctype html><title>Not JSON</title>', {
              status: 200,
              headers: { 'content-type': 'text/html' },
            }),
        }),
      ),
    (error) => error instanceof SourceError && /JSON/.test(error.message),
  );
});

function releaseFixture(overrides = {}) {
  return {
    id: 987654321,
    tag_name: 'v1.2.0',
    name: 'Loda 1.2.0',
    draft: false,
    prerelease: false,
    published_at: '2026-12-01T10:00:00Z',
    assets: [
      {
        name: 'loda-1.2.0.ipa',
        size: 12345678,
        browser_download_url: 'https://github.com/OWNER/REPO/releases/download/v1.2.0/loda-1.2.0.ipa',
        digest: 'sha256:' + 'a'.repeat(64),
      },
      {
        name: 'loda-1.2.0.ipa.sha256',
        size: 80,
        browser_download_url: 'https://github.com/OWNER/REPO/releases/download/v1.2.0/loda-1.2.0.ipa.sha256',
      },
      {
        name: 'notes.txt',
        size: 200,
        browser_download_url: 'https://github.com/OWNER/REPO/releases/download/v1.2.0/notes.txt',
      },
    ],
    ...overrides,
  };
}

const GITHUB_SOURCE = {
  id: 'gh-demo',
  type: 'github-releases',
  name: 'إصدارات تجريبية',
  repo: 'OWNER/REPO',
  bundleIdentifier: 'org.example.loda.demo',
  nameAr: 'تطبيق تجريبي',
  nameEn: 'Demo App',
  developerNameAr: 'فريق تجريبي',
  category: 'utilities',
  tags: ['مفتوح المصدر'],
  releases: 2,
  assetPattern: '\\.ipa$',
};

test('github-releases يحوّل الإصدارات والأصول إلى تطبيق موحّد مع البصمة', async () => {
  const calls = [];
  const result = await runAdapter(GITHUB_SOURCE, makeContext({
    env: { GITHUB_TOKEN: 'test-token' },
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return new Response(JSON.stringify([releaseFixture()]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  }));
  assert.equal(result.detectedFormat, 'github-releases');
  assert.equal(result.apps.length, 1);
  const app = result.apps[0];
  assert.equal(app.bundleIdentifier, 'org.example.loda.demo');
  assert.equal(app.name, 'تطبيق تجريبي');
  assert.equal(app.version, '1.2.0');
  assert.equal(app.versionDate, '2026-12-01');
  assert.equal(app.buildVersion, '987654321');
  assert.equal(app.size, 12345678);
  assert.equal(app.downloadURL, 'https://github.com/OWNER/REPO/releases/download/v1.2.0/loda-1.2.0.ipa');
  assert.equal(app.sha256, 'a'.repeat(64));
  assert.equal(app.versions.length, 1);
  assert.equal(app.source.type, 'local-manifest', 'المصدر في السياق يُمرَّر كما هو من المجمّع');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.github.com/repos/OWNER/REPO/releases?per_page=2');
  assert.equal(calls[0].options.headers.authorization, 'Bearer test-token');
  assert.equal(calls[0].options.headers['x-github-api-version'], '2022-11-28');
});

test('github-releases يرشّح المسودات والإصدارات الأولية ويرفض ما لا يحتوي IPA', async () => {
  const releases = [
    releaseFixture({ id: 2, tag_name: 'v1.3.0', draft: true }),
    releaseFixture({ id: 3, tag_name: 'v1.4.0-beta.1', prerelease: true }),
    releaseFixture({ id: 1, tag_name: 'v1.2.0' }),
  ];
  const result = await loadGithub({ ...GITHUB_SOURCE, includePrereleases: false }, makeContext({
    fetchImpl: async () => new Response(JSON.stringify(releases), { status: 200 }),
  }));
  assert.deepEqual(result.apps[0].versions.map((version) => version.version), ['1.2.0']);

  await assert.rejects(
    () =>
      loadGithub(GITHUB_SOURCE, makeContext({
        fetchImpl: async () =>
          new Response(
            JSON.stringify([releaseFixture({ id: 5, tag_name: 'v1.0.0', assets: [] })]),
            { status: 200 },
          ),
      })),
    (error) => error instanceof SourceError && /لم يُعثر على ملفات IPA/.test(error.message),
  );
});

test('github-releases يترجم حد الطلبات و404 إلى رسائل عربية عملية', async () => {
  const rateLimited = makeContext({
    fetchImpl: async () =>
      new Response(JSON.stringify({ message: 'API rate limit exceeded' }), {
        status: 403,
        headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1798066800' },
      }),
  });
  await assert.rejects(
    () => loadGithub(GITHUB_SOURCE, rateLimited),
    (error) =>
      error instanceof SourceError &&
      error.status === 403 &&
      /حد طلبات/.test(error.message) &&
      /GITHUB_TOKEN/.test(error.message),
  );

  const notFound = makeContext({
    fetchImpl: async () => new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 }),
  });
  await assert.rejects(
    () => loadGithub(GITHUB_SOURCE, notFound),
    (error) =>
      error instanceof SourceError && error.status === 404 && /تعذّر العثور على مستودع GitHub/.test(error.message),
  );
});

test('fetchJson يرفض العناوين غير الصالحة ويرسل أخطاء مهلة وشبكة عربية', async () => {
  await assert.rejects(
    () => fetchJson('ليس-رابطًا', { fetchImpl: async () => new Response('{}') }),
    (error) => error instanceof SourceError && /غير صالح/.test(error.message),
  );
  await assert.rejects(
    () =>
      fetchJson('https://api.example.org/x', {
        fetchImpl: async () => {
          const error = new Error('getaddrinfo ENOTFOUND api.example.org');
          error.code = 'ENOTFOUND';
          throw error;
        },
        label: 'اختبار',
      }),
    (error) => error instanceof SourceError && /ENOTFOUND|تعذّر/.test(error.message) && /اختبار/.test(error.message),
  );
  await assert.rejects(
    () =>
      fetchJson('https://api.example.org/x', {
        fetchImpl: async (url, options) =>
          new Promise((resolve, reject) => {
            options.signal.addEventListener('abort', () => {
              const error = new Error('aborted');
              error.name = 'AbortError';
              reject(error);
            });
          }),
        timeoutMs: 15,
      }),
    (error) => error instanceof SourceError && /انتهت مهلة الاتصال/.test(error.message),
  );
  await assert.rejects(
    () =>
      fetchJson('https://api.example.org/x', {
        fetchImpl: () => new Promise(() => {}),
        timeoutMs: 15,
      }),
    (error) => error instanceof SourceError && /انتهت مهلة الاتصال/.test(error.message),
  );
});

test('runAdapter يرفض الأنواع غير المعروفة برسالة عربية', async () => {
  await assert.rejects(
    () => runAdapter({ type: 'unknown-type', name: 'x' }, makeContext()),
    (error) => error instanceof SourceError && /غير مدعوم/.test(error.message),
  );
  await assert.rejects(
    () => runAdapter(null, makeContext()),
    (error) => error instanceof SourceError && /غير صالح/.test(error.message),
  );
});

test('json-feed وhttp يستخدمان الترويسات الصحيحة ويحافظان على رمز الحالة', async () => {
  const response = new Response(JSON.stringify({ message: 'Bad credentials' }), { status: 401 });
  const customFetch = async (url, options) => {
    assert.equal(options.headers.accept, 'application/json');
    return response;
  };
  await assert.rejects(
    () =>
      fetchJson('https://api.example.org/feed.json', {
        headers: { accept: 'application/json' },
        fetchImpl: customFetch,
      }),
    /HTTP 401/,
  );
  await assert.rejects(
    () =>
      loadJsonFeed(
        { url: 'https://api.example.org/feed.json', headers: { accept: 'application/json' } },
        makeContext({ fetchImpl: customFetch }),
      ),
    /HTTP 401/,
  );
});
