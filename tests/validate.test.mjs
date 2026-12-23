import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { validateFeeds } from '../scripts/lib/validate.mjs';
import { buildAllFeeds } from '../scripts/lib/feeds.mjs';

const CATALOG_DIR = new URL('../catalog/', import.meta.url);
const readCatalog = async (name) => JSON.parse(await readFile(new URL(name, CATALOG_DIR), 'utf8'));

async function makeTempRoot() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'loda-validate-'));
  await cp(new URL('../catalog/', import.meta.url), path.join(dir, 'catalog'), { recursive: true });
  return dir;
}

test('الكتالوج الحقيقي يجتاز التحقق دون اتصال', async () => {
  const result = await validateFeeds({ env: {} });
  assert.equal(result.ok, true, result.errors.map((error) => `${error.file} ${error.field}: ${error.message}`).join('\n'));
  assert.equal(result.stats.apps, 8);
  assert.equal(result.stats.versions, 22);
  assert.ok(result.stats.urls >= 30);
  assert.equal(result.stats.checksums, 0);
  assert.equal(result.errors.length, 0);
  const ids = result.checks.map((check) => check.id);
  assert.deepEqual(ids, ['json', 'schema', 'https', 'duplicates', 'sha256']);
  assert.ok(result.checks.every((check) => check.ok));
});

test('التحقق يكتشف معرّف الحزمة المكرر', async () => {
  const root = await makeTempRoot();
  try {
    const masterPath = path.join(root, 'catalog', 'loda-master.json');
    const master = JSON.parse(await readFile(masterPath, 'utf8'));
    master.apps[1].bundleIdentifier = master.apps[0].bundleIdentifier;
    await writeFile(masterPath, JSON.stringify(master, null, 2));
    const result = await validateFeeds({ root, env: {} });
    assert.equal(result.ok, false);
    assert.ok(
      result.errors.some((error) => /مكرر/.test(error.message)),
      result.errors.map((error) => error.message).join('\n'),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('التحقق يفشل عند رابط HTTP أو JSON تالف أو ملف مفقود', async () => {
  const root = await makeTempRoot();
  try {
    const altPath = path.join(root, 'catalog', 'loda-altstore.json');
    const alt = JSON.parse(await readFile(altPath, 'utf8'));
    alt.apps[0].downloadURL = 'http://insecure.example.org/app.ipa';
    await writeFile(altPath, JSON.stringify(alt, null, 2));

    const featherPath = path.join(root, 'catalog', 'loda-feather-esign.json');
    await writeFile(featherPath, '{ ليس JSON صالحًا');

    const result = await validateFeeds({ root, env: {} });
    assert.equal(result.ok, false);
    assert.ok(result.errors.length > 0);
    assert.equal(result.checks.find((check) => check.id === 'json').ok, false);
    assert.equal(result.checks.find((check) => check.id === 'schema').ok, false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('الوضع الشبكي يتخطى الروابط التجريبية المحجوزة', async () => {
  const master = structuredClone(await readCatalog('loda-master.json'));
  master.meta.baseUrl = 'https://loda.example';
  const built = buildAllFeeds(master, { env: {} });

  const dir = await mkdtemp(path.join(os.tmpdir(), 'loda-placeholder-'));
  try {
    await cp(new URL('../catalog/', import.meta.url), path.join(dir, 'catalog'), { recursive: true });
    await writeFile(path.join(dir, 'catalog', 'loda-master.json'), JSON.stringify(built.master, null, 2));
    await writeFile(path.join(dir, 'catalog', 'loda-altstore.json'), JSON.stringify(built.altstore, null, 2));
    await writeFile(
      path.join(dir, 'catalog', 'loda-feather-esign.json'),
      JSON.stringify(built.featherEsign, null, 2),
    );

    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return new Response(null, { status: 200 });
    };
    const result = await validateFeeds({ root: dir, env: {}, online: true, fetchImpl });
    assert.equal(result.ok, true, result.errors.map((error) => error.message).join('\n'));
    assert.equal(calls, 0);
    assert.ok(result.stats.onlineSkipped >= 30);
    assert.ok(result.warnings.some((warning) => /تخطي/.test(warning)));
    assert.equal(result.checks.find((check) => check.id === 'online').ok, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('المهلة تعمل حتى لو تجاهل fetch إشارة الإلغاء', async () => {
  const master = structuredClone(await readCatalog('loda-master.json'));
  master.meta.baseUrl = 'https://cdn.example.org/loda';
  const built = buildAllFeeds(master, { env: {} });
  const dir = await mkdtemp(path.join(os.tmpdir(), 'loda-timeout-'));
  try {
    await cp(new URL('../catalog/', import.meta.url), path.join(dir, 'catalog'), { recursive: true });
    await writeFile(path.join(dir, 'catalog', 'loda-master.json'), JSON.stringify(built.master, null, 2));
    await writeFile(path.join(dir, 'catalog', 'loda-altstore.json'), JSON.stringify(built.altstore, null, 2));
    await writeFile(
      path.join(dir, 'catalog', 'loda-feather-esign.json'),
      JSON.stringify(built.featherEsign, null, 2),
    );
    const neverSettles = () => new Promise(() => {});
    const started = Date.now();
    const result = await validateFeeds({
      root: dir,
      env: {},
      online: true,
      fetchImpl: neverSettles,
      timeoutMs: 25,
    });
    assert.ok(Date.now() - started < 5000, 'يجب أن تنتهي المهلة دون انتظار وعد لا يُحل أبدًا');
    assert.equal(result.ok, false);
    assert.equal(result.stats.onlineFailed, result.stats.onlineChecked);
    assert.ok(result.errors.some((error) => /انتهت مهلة الاتصال/.test(error.message)));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('الوضع الشبكي يفحص الروابط الحقيقية ويفشل عند 404', async () => {
  const master = structuredClone(await readCatalog('loda-master.json'));
  const baseUrl = 'https://cdn.example.org/loda';
  master.apps[0].downloadURL = 'https://cdn.example.org/loda/ipa/app.ipa';
  master.apps[0].versions[0].downloadURL = master.apps[0].downloadURL;
  const built = buildAllFeeds(master, { baseUrl, env: {} });

  const dir = await mkdtemp(path.join(os.tmpdir(), 'loda-online-'));
  try {
    await cp(new URL('../catalog/', import.meta.url), path.join(dir, 'catalog'), { recursive: true });
    await writeFile(path.join(dir, 'catalog', 'loda-master.json'), JSON.stringify(built.master, null, 2));
    await writeFile(path.join(dir, 'catalog', 'loda-altstore.json'), JSON.stringify(built.altstore, null, 2));
    await writeFile(path.join(dir, 'catalog', 'loda-feather-esign.json'), JSON.stringify(built.featherEsign, null, 2));

    const requested = [];
    const okFetch = async (url, options) => {
      requested.push(`${options.method} ${url}`);
      return new Response(null, { status: 200 });
    };
    const okResult = await validateFeeds({ root: dir, env: {}, baseUrl, online: true, fetchImpl: okFetch });
    assert.equal(okResult.ok, true, okResult.errors.map((error) => error.message).join('\n'));
    assert.ok(requested.some((entry) => entry === 'HEAD https://cdn.example.org/loda/ipa/app.ipa'));
    assert.ok(okResult.stats.onlineChecked >= 1);

    const badFetch = async () => new Response(null, { status: 404 });
    const badResult = await validateFeeds({ root: dir, env: {}, baseUrl, online: true, fetchImpl: badFetch });
    assert.equal(badResult.ok, false);
    assert.ok(badResult.errors.some((error) => /HTTP 404/.test(error.message)));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('التحقق من بصمة SHA-256 ينزّل الملف ويقارن البصمة', async () => {
  const payload = Buffer.from('loda-test-ipa-payload');
  const hash = createHash('sha256').update(payload).digest('hex');
  const master = structuredClone(await readCatalog('loda-master.json'));
  const baseUrl = 'https://cdn.example.org/loda';
  master.apps[0].downloadURL = 'https://cdn.example.org/loda/ipa/app.ipa';
  master.apps[0].versions[0].downloadURL = master.apps[0].downloadURL;
  master.apps[0].sha256 = hash;
  master.apps[0].versions[0].sha256 = hash;
  const built = buildAllFeeds(master, { baseUrl, env: {} });

  const dir = await mkdtemp(path.join(os.tmpdir(), 'loda-sha-'));
  try {
    await cp(new URL('../catalog/', import.meta.url), path.join(dir, 'catalog'), { recursive: true });
    await writeFile(path.join(dir, 'catalog', 'loda-master.json'), JSON.stringify(built.master, null, 2));
    await writeFile(path.join(dir, 'catalog', 'loda-altstore.json'), JSON.stringify(built.altstore, null, 2));
    await writeFile(path.join(dir, 'catalog', 'loda-feather-esign.json'), JSON.stringify(built.featherEsign, null, 2));

    const goodFetch = async (url, options) => {
      assert.equal(options.method, 'GET');
      return new Response(payload, { status: 200 });
    };
    const good = await validateFeeds({
      root: dir,
      env: {},
      baseUrl,
      verifySha256: true,
      fetchImpl: goodFetch,
    });
    assert.equal(good.ok, true, good.errors.map((error) => error.message).join('\n'));
    // البصمة نفسها تظهر في المغذيات الثلاثة (master + altstore + feather)، لكن التنزيل والتحقق مرة واحدة.
    assert.equal(good.stats.checksums, 3);
    assert.equal(good.stats.checksumsVerified, 1);
    assert.equal(good.checks.find((check) => check.id === 'sha256-remote').ok, true);

    const tamperedFetch = async () => new Response(Buffer.from('محتوى مختلف'), { status: 200 });
    const bad = await validateFeeds({
      root: dir,
      env: {},
      baseUrl,
      verifySha256: true,
      fetchImpl: tamperedFetch,
    });
    assert.equal(bad.ok, false);
    assert.ok(bad.errors.some((error) => /لا تطابق/.test(error.message)));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('التحقق من البصمات على الكتالوج التجريبي يعطي تنبيهًا واضحًا', async () => {
  const result = await validateFeeds({ env: {}, verifySha256: true });
  assert.equal(result.ok, true);
  assert.equal(result.stats.checksumsVerified, 0);
  assert.ok(result.warnings.some((warning) => /SHA-256/.test(warning)));
});
