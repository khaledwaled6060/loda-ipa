#!/usr/bin/env node
import path from 'node:path';
import { access } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { ROOT, readJsonFile, writeJsonFile, isPlainObject } from './lib/io.mjs';
import {
  FORMATS,
  formatSchemaIssues,
  masterMetaSchema,
  masterSchema,
} from './lib/schemas.mjs';
import { buildAllFeeds, resolveBaseUrl } from './lib/feeds.mjs';
import { validateFeeds } from './lib/validate.mjs';
import { ADAPTER_TYPES, runAdapter } from '../adapters/index.mjs';
import { createIconResolver } from '../adapters/lib/assets.mjs';
import { makeUniqueSlug, sortAndDedupeVersions } from '../adapters/lib/normalize.mjs';

const HELP = `الاستخدام: node scripts/aggregate.mjs [خيارات]

يقرأ adapters/sources.config.json، يشغّل المحوّلات المفعّلة، يوحّد
المدخلات، يزيل التكرار حسب bundleIdentifier، ثم يعيد توليد:
  catalog/loda-master.json
  catalog/loda-altstore.json
  catalog/loda-feather-esign.json

الخيارات:
  --config <path>    ملف إعداد مصادر بديل (افتراضيًا adapters/sources.config.json)
  --base-url <url>   تجاوز عنوان النشر في المغذيات (أو LODA_BASE_URL)
  -h, --help         عرض هذه المساعدة

أمثلة:
  LODA_BASE_URL=https://user.github.io/loda npm run aggregate
  GITHUB_TOKEN=... npm run aggregate
`;

export function parseAggregateArgs(argv) {
  const options = { config: 'adapters/sources.config.json', baseUrl: undefined, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '-h' || arg === '--help') options.help = true;
    else if (arg === '--config') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error('الخيار --config يحتاج إلى مسار ملف.');
      options.config = value;
      index += 1;
    } else if (arg.startsWith('--config=')) {
      options.config = arg.slice('--config='.length);
    } else if (arg === '--base-url') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error('الخيار --base-url يحتاج إلى عنوان HTTPS بعده.');
      options.baseUrl = value;
      index += 1;
    } else if (arg.startsWith('--base-url=')) {
      options.baseUrl = arg.slice('--base-url='.length);
    } else {
      throw new Error(`خيار غير معروف: ${arg}`);
    }
  }
  return options;
}

async function pathExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

function validateSourceConfig(config) {
  if (!isPlainObject(config) || !Array.isArray(config.sources)) {
    throw new Error('ملف إعداد المصادر يجب أن يحتوي الكائن sources كمصفوفة.');
  }
  const ids = new Set();
  const enabled = [];
  config.sources.forEach((source, index) => {
    const label = `المصدر رقم ${index + 1}`;
    if (!isPlainObject(source)) throw new Error(`${label} ليس كائنًا صالحًا.`);
    if (typeof source.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(source.id)) {
      throw new Error(`${label}: الحقل id مطلوب وبصيغة kebab-case مثل my-source.`);
    }
    if (ids.has(source.id)) throw new Error(`معرّف المصدر مكرر في الإعداد: ${source.id}`);
    ids.add(source.id);
    if (typeof source.enabled !== 'boolean') {
      throw new Error(`المصدر «${source.id}»: الحقل enabled يجب أن يكون true أو false.`);
    }
    if (!ADAPTER_TYPES.includes(source.type)) {
      throw new Error(
        `المصدر «${source.id}»: النوع «${source.type ?? 'غير محدد'}» غير مدعوم. المتاح: ${ADAPTER_TYPES.join('، ')}.`,
      );
    }
    if (typeof source.name !== 'string' || !source.name.trim()) {
      throw new Error(`المصدر «${source.id}»: الحقل name مطلوب.`);
    }
    if (source.enabled) enabled.push(source);
  });
  return enabled;
}

async function loadCatalogMeta(root, config) {
  const masterPath = path.join(root, FORMATS.master.file);
  let sourcePath;
  let loaded;
  if (await pathExists(masterPath)) {
    sourcePath = masterPath;
    try {
      loaded = await readJsonFile(masterPath, { label: FORMATS.master.file });
    } catch (error) {
      throw new Error(
        `تعذّر قراءة الكتالوج الرئيسي الحالي للحفاظ على بيانات المتجر: ${error.message}`,
      );
    }
  } else {
    const fallbackRelative = config.catalogMetaFallback ?? 'adapters/fixtures/sample-catalog.json';
    sourcePath = path.isAbsolute(fallbackRelative) ? fallbackRelative : path.resolve(root, fallbackRelative);
    loaded = await readJsonFile(sourcePath, { label: fallbackRelative });
  }
  const meta = loaded?.meta;
  const result = masterMetaSchema.safeParse(meta);
  if (!result.success) {
    const details = formatSchemaIssues(result.error).slice(0, 8).join('؛ ');
    throw new Error(
      `بيانات المتجر (meta) في ${path.relative(root, sourcePath) || sourcePath} غير صالحة: ${details}`,
    );
  }
  return structuredClone(result.data);
}

function refreshLatest(app) {
  const latest = app.versions[0];
  app.version = latest.version;
  app.buildVersion = latest.buildVersion;
  app.versionDate = latest.date;
  app.size = latest.size;
  app.downloadURL = latest.downloadURL;
  app.sha256 = latest.sha256;
  app.changelogAr = latest.changelogAr;
  app.minOSVersion = latest.minOSVersion;
  app.maxOSVersion = latest.maxOSVersion;
}

function mergeApp(merged, app, warn) {
  const existing = merged.get(app.bundleIdentifier);
  if (!existing) {
    merged.set(app.bundleIdentifier, structuredClone(app));
    return;
  }
  const combined = sortAndDedupeVersions(
    [...existing.versions, ...app.versions],
    (message) => warn(message),
  );
  const added = combined.length - existing.versions.length;
  if (added > 0) {
    warn(
      `تم دمج ${added} إصدارًا إضافيًا للتطبيق «${app.name}» (${app.bundleIdentifier}) من مصدر مكرر؛ الأولوية لبيانات المصدر الأول.`,
    );
  } else {
    warn(
      `تكرار لمعرّف الحزمة «${app.bundleIdentifier}» من مصدر لاحق؛ أُبقي الإدخال الأول ولم تُضف إصدارات جديدة.`,
    );
  }
  existing.versions = combined;
  refreshLatest(existing);
}

/**
 * Aggregates enabled sources, deduplicates by bundleIdentifier, and rewrites
 * all three feeds. Partial source failures keep successful sources and report
 * errors; if no apps remain, existing files are left untouched.
 */
export async function runAggregate({
  root = ROOT,
  configPath = 'adapters/sources.config.json',
  baseUrl,
  env = process.env,
  fetchImpl = globalThis.fetch,
  now,
  logger = () => {},
} = {}) {
  const absoluteConfig = path.isAbsolute(configPath) ? configPath : path.resolve(root, configPath);
  const config = await readJsonFile(absoluteConfig, { label: configPath });
  const enabledSources = validateSourceConfig(config);
  if (enabledSources.length === 0) {
    throw new Error('لا توجد مصادر مفعّلة في الإعداد. فعّل مصدرًا واحدًا على الأقل ثم أعد المحاولة.');
  }
  const meta = await loadCatalogMeta(root, config);
  const merged = new Map();
  const reports = [];
  const errors = [];
  const globalWarnings = [];

  for (const source of enabledSources) {
    logger(`… جلب المصدر «${source.name}» (${source.type})`);
    const report = {
      id: source.id,
      name: source.name,
      type: source.type,
      status: 'ok',
      format: null,
      appCount: 0,
      warnings: [],
      error: null,
    };
    const liveWarnings = report.warnings;
    const warn = (message) => liveWarnings.push(message);
    const resolver = createIconResolver({ root, fetchImpl, warn });
    const sourceUrl =
      source.url ?? source.path ?? (source.repo ? `https://github.com/${source.repo}` : null);
    const context = {
      root,
      env,
      fetchImpl,
      source: { id: source.id, type: source.type, name: source.name, url: sourceUrl },
      defaults: source.defaults ?? {},
      overrides: source.overrides ?? {},
      featuredBundleIDs: new Set(meta.featuredBundleIDs),
      resolveIcon: resolver,
      warn,
    };
    try {
      const result = await runAdapter(source, context);
      report.format = result.detectedFormat;
      report.appCount = result.apps.length;
      if (result.apps.length === 0) {
        report.status = 'empty';
        const message = `لم يُرجع المصدر «${source.name}» أي تطبيق صالح.`;
        liveWarnings.push(message);
        globalWarnings.push(message);
      } else {
        for (const app of result.apps) mergeApp(merged, app, warn);
      }
    } catch (error) {
      report.status = 'failed';
      report.error = error?.message ?? 'خطأ غير معروف';
      errors.push({ sourceId: source.id, name: source.name, message: report.error });
    }
    reports.push(report);
  }

  if (merged.size === 0) {
    const details = errors.map((entry) => `- ${entry.name}: ${entry.message}`).join('\n');
    throw new Error(
      `لم ينتج عن تجميع المصادر أي تطبيق. لم تُكتب أي ملفات حفاظًا على الكتالوج الحالي.${
        details ? `\n${details}` : ''
      }`,
    );
  }

  const apps = [...merged.values()];
  const usedSlugs = new Set();
  for (const app of apps) {
    if (!usedSlugs.has(app.slug)) {
      usedSlugs.add(app.slug);
      continue;
    }
    const previous = app.slug;
    app.slug = makeUniqueSlug(app.slug, usedSlugs);
    globalWarnings.push(
      `تم تعديل الاسم المختصر المكرر «${previous}» إلى «${app.slug}» للتطبيق ${app.bundleIdentifier}.`,
    );
  }

  const availableBundles = new Set(apps.map((app) => app.bundleIdentifier));
  const originalFeatured = meta.featuredBundleIDs;
  meta.featuredBundleIDs = originalFeatured.filter((bundleId) => availableBundles.has(bundleId));
  if (meta.featuredBundleIDs.length !== originalFeatured.length) {
    globalWarnings.push(
      `أُزيل ${originalFeatured.length - meta.featuredBundleIDs.length} معرّفًا من قائمة التطبيقات المميزة لأنه لم يعد موجودًا في المصادر المفعّلة.`,
    );
  }

  const nowValue = now ?? env.LODA_NOW ?? new Date().toISOString();
  const nowDate = new Date(nowValue);
  if (Number.isNaN(nowDate.getTime())) {
    throw new Error(`قيمة الوقت المستخدمة في updatedAt غير صالحة: ${nowValue}`);
  }
  meta.updatedAt = nowDate.toISOString();

  const masterDoc = {
    schemaVersion: '1.0.0',
    meta,
    apps,
  };
  const masterCheck = masterSchema.safeParse(masterDoc);
  if (!masterCheck.success) {
    const details = formatSchemaIssues(masterCheck.error).slice(0, 15).join('\n  - ');
    throw new Error(`الكتالوج الناتج لم يجتز التحقق، ولم تُكتب الملفات:\n  - ${details}`);
  }

  const built = buildAllFeeds(masterCheck.data, { baseUrl, env });
  const masterPath = await writeJsonFile(path.join(root, FORMATS.master.file), built.master);
  const altstorePath = await writeJsonFile(path.join(root, FORMATS.altstore.file), built.altstore);
  const featherPath = await writeJsonFile(
    path.join(root, FORMATS.featherEsign.file),
    built.featherEsign,
  );

  const validation = await validateFeeds({ root, env, baseUrl: built.baseUrl });
  const ok = errors.length === 0 && validation.ok;

  return {
    ok,
    errors,
    reports,
    warnings: globalWarnings,
    appsCount: built.master.apps.length,
    versionsCount: built.master.apps.reduce((sum, app) => sum + app.versions.length, 0),
    updatedAt: built.master.meta.updatedAt,
    baseUrl: built.baseUrl,
    files: { masterPath, altstorePath, featherPath },
    validation,
  };
}

export function renderAggregateReport(result) {
  const lines = [];
  for (const report of result.reports) {
    const icon = report.status === 'ok' ? '✓' : report.status === 'empty' ? '!' : '✖';
    const format = report.format ? ` — ${report.format}` : '';
    lines.push(
      `${icon} ${report.name} [${report.type}${format}]: ${
        report.status === 'ok' ? `${report.appCount} تطبيق` : report.status === 'empty' ? 'لا تطبيقات' : 'فشل'
      }`,
    );
    for (const warning of report.warnings) lines.push(`    • ${warning}`);
    if (report.error) lines.push(`    ✖ ${report.error}`);
  }
  if (result.warnings.length > 0) {
    lines.push('', 'تنبيهات التجميع:');
    for (const warning of result.warnings) lines.push(`  • ${warning}`);
  }
  lines.push('');
  lines.push(
    `✓ كُتبت الملفات: ${result.appsCount} تطبيقًا، ${result.versionsCount} إصدارًا، updatedAt=${result.updatedAt}`,
  );
  lines.push(`  الأساس: ${result.baseUrl}`);
  lines.push(`  ${FORMATS.master.file}`);
  lines.push(`  ${FORMATS.altstore.file}`);
  lines.push(`  ${FORMATS.featherEsign.file}`);
  if (!result.validation.ok) {
    lines.push('', 'فشل التحقق بعد الكتابة:');
    for (const error of result.validation.errors) {
      lines.push(`  ✖ ${[error.file, error.field].filter(Boolean).join(' ← ')}: ${error.message}`);
    }
  }
  if (result.errors.length > 0) {
    lines.push(
      '',
      `✖ اكتمل التجميع جزئيًا: فشل ${result.errors.length} مصدر. المغذيات الناتجة تشمل المصادر الناجحة فقط؛ أصلح الأخطاء ثم أعد التشغيل.`,
    );
  }
  return `${lines.join('\n')}\n`;
}

async function main() {
  let options;
  try {
    options = parseAggregateArgs(process.argv.slice(2));
  } catch (error) {
    await new Promise((resolve) => process.stderr.write(`✖ ${error.message}\n`, resolve));
    process.exit(1);
  }
  if (options.help) {
    console.log(HELP);
    return;
  }
  try {
    const result = await runAggregate({
      configPath: options.config,
      baseUrl: options.baseUrl,
      logger: (line) => console.log(line),
    });
    const output = renderAggregateReport(result);
    await new Promise((resolve) => process.stdout.write(output, resolve));
    // إنهاء صريح حتى لا تؤخر اتصالات المصادر الخاملة خروج الأمر.
    process.exit(result.ok ? 0 : 1);
  } catch (error) {
    await new Promise((resolve) =>
      process.stderr.write(`✖ فشل التجميع:\n${error.message}\n`, resolve),
    );
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
