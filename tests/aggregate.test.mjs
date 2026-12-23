import test from 'node:test';
import assert from 'node:assert/strict';
import { access, cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAggregate } from '../scripts/aggregate.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));
const exists = async (file) =>
  access(file).then(
    () => true,
    () => false,
  );

async function makeTempRoot() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'loda-aggregate-'));
  await cp(path.join(ROOT, 'adapters', 'fixtures', 'sample-catalog.json'), path.join(dir, 'adapters', 'fixtures', 'sample-catalog.json'));
  await cp(path.join(ROOT, 'catalog', 'assets'), path.join(dir, 'catalog', 'assets'), { recursive: true });
  return dir;
}

async function writeConfig(root, sources) {
  const config = {
    catalogMetaFallback: 'adapters/fixtures/sample-catalog.json',
    sources,
  };
  const target = path.join(root, 'adapters', 'sources.config.json');
  await writeFile(target, JSON.stringify(config, null, 2));
  return target;
}

test('runAggregate يبني المغذيات الثلاثة من العينة التجريبية بالقيم المحددة', async () => {
  const root = await makeTempRoot();
  try {
    const configPath = await writeConfig(root, [
      {
        id: 'samples',
        type: 'local-manifest',
        enabled: true,
        name: 'العينة',
        path: 'adapters/fixtures/sample-catalog.json',
        format: 'master',
      },
    ]);

    const result = await runAggregate({
      root,
      configPath,
      baseUrl: 'https://user.github.io/loda/',
      env: {},
      now: '2026-12-23T12:00:00.000Z',
    });

    assert.equal(result.ok, true, result.validation.errors.map((error) => error.message).join('\n'));
    assert.equal(result.appsCount, 8);
    assert.equal(result.versionsCount, 22);
    assert.equal(result.baseUrl, 'https://user.github.io/loda');
    assert.equal(result.updatedAt, '2026-12-23T12:00:00.000Z');
    assert.equal(result.reports.length, 1);
    assert.equal(result.reports[0].status, 'ok');
    assert.equal(result.reports[0].format, 'master');
    assert.equal(result.reports[0].appCount, 8);

    const master = await readJson(path.join(root, 'catalog', 'loda-master.json'));
    assert.equal(master.meta.updatedAt, '2026-12-23T12:00:00.000Z');
    assert.equal(master.apps.length, 8);
    assert.deepEqual(
      master.meta.featuredBundleIDs,
      [
        'com.loda.sample.miraqab',
        'com.loda.sample.daftar',
        'com.loda.sample.rattil',
        'com.loda.sample.diyaa',
      ],
    );
    assert.ok(master.apps.every((app) => app.source.id === 'samples'));
    assert.ok(master.apps.every((app) => app.versions[0].version === app.version));

    const altstore = await readJson(path.join(root, 'catalog', 'loda-altstore.json'));
    assert.equal(altstore.sourceURL, 'https://user.github.io/loda/catalog/loda-altstore.json');
    assert.equal(altstore.website, 'https://user.github.io/loda/web/');
    assert.equal(altstore.apps.length, 8);

    const feather = await readJson(path.join(root, 'catalog', 'loda-feather-esign.json'));
    assert.equal(feather.format, 'loda-feather-esign');
    assert.equal(feather.apps.length, 8);
    assert.equal(feather.sourceURL, 'https://user.github.io/loda/catalog/loda-feather-esign.json');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('runAggregate يدمج إصدارات معرّف الحزمة المكرر ويحافظ على بيانات المصدر الأول', async () => {
  const root = await makeTempRoot();
  try {
    const fixture = await readJson(path.join(root, 'adapters', 'fixtures', 'sample-catalog.json'));
    const baseApp = fixture.apps[0];
    const latest = { ...baseApp.versions[0], version: '2.5.0', buildVersion: '250' };
    const manifestA = {
      schemaVersion: '1.0.0',
      meta: fixture.meta,
      apps: [
        {
          ...baseApp,
          version: '2.4.0',
          buildVersion: '240',
          versions: [baseApp.versions[0]],
        },
      ],
    };
    const appB = {
      ...baseApp,
      name: 'اسم من المصدر الثاني',
      developerName: 'مطوّر آخر',
      version: '2.5.0',
      buildVersion: '250',
      versionDate: latest.date,
      downloadURL: latest.downloadURL,
      versions: [latest, baseApp.versions[0]],
    };
    const manifestB = { schemaVersion: '1.0.0', meta: fixture.meta, apps: [appB] };

    await writeFile(path.join(root, 'adapters', 'fixtures', 'a.json'), JSON.stringify(manifestA));
    await writeFile(path.join(root, 'adapters', 'fixtures', 'b.json'), JSON.stringify(manifestB));
    const configPath = await writeConfig(root, [
      {
        id: 'first',
        type: 'local-manifest',
        enabled: true,
        name: 'الأول',
        path: 'adapters/fixtures/a.json',
        format: 'master',
      },
      {
        id: 'second',
        type: 'local-manifest',
        enabled: true,
        name: 'الثاني',
        path: 'adapters/fixtures/b.json',
        format: 'master',
      },
    ]);

    const result = await runAggregate({
      root,
      configPath,
      baseUrl: 'https://user.github.io/loda',
      env: {},
      now: '2026-12-23T12:00:00.000Z',
    });

    assert.equal(result.ok, true, result.validation.errors.map((error) => error.message).join('\n'));
    assert.equal(result.appsCount, 1);
    assert.equal(result.versionsCount, 2);

    const master = await readJson(path.join(root, 'catalog', 'loda-master.json'));
    assert.equal(master.apps.length, 1);
    const [app] = master.apps;
    assert.equal(app.bundleIdentifier, baseApp.bundleIdentifier);
    assert.equal(app.name, baseApp.name, 'بيانات المصدر الأول لها الأولوية');
    assert.equal(app.developerName, baseApp.developerName);
    assert.equal(app.version, '2.5.0');
    assert.equal(app.downloadURL, latest.downloadURL);
    assert.deepEqual(
      app.versions.map((version) => version.version),
      ['2.5.0', '2.4.0'],
    );
    assert.ok(
      result.reports[1].warnings.some((warning) => /دمج .*إصدارًا إضافيًا/.test(warning)),
      result.reports[1].warnings.join('\n'),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('runAggregate يتابع عند فشل مصدر جزئيًا ويعيد ok=false', async () => {
  const root = await makeTempRoot();
  try {
    const configPath = await writeConfig(root, [
      {
        id: 'broken',
        type: 'local-manifest',
        enabled: true,
        name: 'مصدر مفقود',
        path: 'adapters/fixtures/missing.json',
        format: 'master',
      },
      {
        id: 'samples',
        type: 'local-manifest',
        enabled: true,
        name: 'العينة',
        path: 'adapters/fixtures/sample-catalog.json',
        format: 'master',
      },
    ]);

    const result = await runAggregate({
      root,
      configPath,
      baseUrl: 'https://user.github.io/loda',
      env: {},
      now: '2026-12-23T12:00:00.000Z',
    });

    assert.equal(result.ok, false);
    assert.equal(result.errors.length, 1);
    assert.equal(result.errors[0].sourceId, 'broken');
    assert.equal(result.reports[0].status, 'failed');
    assert.equal(result.reports[1].status, 'ok');
    assert.equal(result.appsCount, 8);
    assert.equal(await exists(path.join(root, 'catalog', 'loda-master.json')), true);
    assert.equal(await exists(path.join(root, 'catalog', 'loda-altstore.json')), true);
    assert.equal(await exists(path.join(root, 'catalog', 'loda-feather-esign.json')), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('runAggregate يرفض الكتابة إذا لم ينتج أي تطبيق', async () => {
  const root = await makeTempRoot();
  try {
    const configPath = await writeConfig(root, [
      {
        id: 'broken',
        type: 'local-manifest',
        enabled: true,
        name: 'مصدر مفقود',
        path: 'adapters/fixtures/missing.json',
        format: 'master',
      },
    ]);

    await assert.rejects(
      () =>
        runAggregate({
          root,
          configPath,
          baseUrl: 'https://user.github.io/loda',
          env: {},
          now: '2026-12-23T12:00:00.000Z',
        }),
      /لم ينتج عن تجميع المصادر أي تطبيق/,
    );
    assert.equal(await exists(path.join(root, 'catalog', 'loda-master.json')), false);
    assert.equal(await exists(path.join(root, 'catalog', 'loda-altstore.json')), false);
    assert.equal(await exists(path.join(root, 'catalog', 'loda-feather-esign.json')), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('runAggregate يرفض الإعداد غير الصالح ولا يوجد مصادر مفعّلة', async () => {
  const root = await makeTempRoot();
  try {
    const emptyConfig = await writeConfig(root, [
      {
        id: 'disabled',
        type: 'local-manifest',
        enabled: false,
        name: 'معطّل',
        path: 'adapters/fixtures/sample-catalog.json',
      },
    ]);
    await assert.rejects(
      () => runAggregate({ root, configPath: emptyConfig, env: {} }),
      /لا توجد مصادر مفعّلة/,
    );

    const badConfig = await writeConfig(root, [
      { id: 'Bad_ID', type: 'local-manifest', enabled: true, name: 'معرّف خاطئ' },
    ]);
    await assert.rejects(
      () => runAggregate({ root, configPath: badConfig, env: {} }),
      /kebab-case/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
