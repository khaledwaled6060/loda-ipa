import path from 'node:path';
import { createHash } from 'node:crypto';
import { ROOT, readJsonFile } from './io.mjs';
import {
  FORMATS,
  altstoreSchema,
  featherEsignSchema,
  formatSchemaIssues,
  masterSchema,
} from './schemas.mjs';
import { joinBase, normalizeBaseUrl } from './feeds.mjs';

const SHA256_RE = /^[a-f0-9]{64}$/;

const DEFINITIONS = [
  { key: 'master', file: FORMATS.master.file, schema: masterSchema, label: 'الكتالوج الرئيسي' },
  { key: 'altstore', file: FORMATS.altstore.file, schema: altstoreSchema, label: 'مغذّى AltStore/SideStore' },
  {
    key: 'feather',
    file: FORMATS.featherEsign.file,
    schema: featherEsignSchema,
    label: 'مغذّى Feather/ESign',
  },
];

function short(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (text === undefined) return 'غير موجود';
  return text.length > 110 ? `${text.slice(0, 107)}…` : text;
}

function walkStrings(node, visitor, key = '') {
  if (typeof node === 'string') {
    visitor(node, key);
  } else if (Array.isArray(node)) {
    node.forEach((item) => walkStrings(item, visitor, key));
  } else if (node && typeof node === 'object') {
    for (const [childKey, value] of Object.entries(node)) {
      walkStrings(value, visitor, childKey);
    }
  }
}

function collectHttpsUrls(docs) {
  const urls = new Set();
  const insecure = [];
  for (const doc of Object.values(docs)) {
    if (!doc) continue;
    walkStrings(doc, (value) => {
      if (/^https:\/\/\S+$/i.test(value)) urls.add(value);
      else if (/^http:\/\//i.test(value)) insecure.push(value);
    });
  }
  return { urls, insecure };
}

function findDuplicates(items, key) {
  const seen = new Map();
  const duplicates = [];
  items.forEach((item, index) => {
    const value = item?.[key];
    if (seen.has(value)) duplicates.push({ value, first: seen.get(value), second: index });
    else seen.set(value, index);
  });
  return duplicates;
}

export function isPlaceholderUrl(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host.endsWith('.invalid') || host.endsWith('.example') || host === 'example.invalid';
  } catch {
    return false;
  }
}

async function fetchWithTimeout(fetchImpl, url, options, timeoutMs) {
  const controller = new AbortController();
  let timer;
  // Race against a real timer as well as aborting: custom fetch implementations
  // (and some proxies) may ignore AbortSignal, and a probe must still time out.
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      const error = new Error('انتهت مهلة الاتصال');
      error.name = 'TimeoutError';
      reject(error);
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      fetchImpl(url, { ...options, signal: controller.signal, redirect: 'follow' }),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function probeUrl(fetchImpl, url, timeoutMs) {
  try {
    let response = await fetchWithTimeout(
      fetchImpl,
      url,
      { method: 'HEAD', headers: { 'user-agent': 'LodaFeedValidator/1.0', connection: 'close' } },
      timeoutMs,
    );
    // Some CDNs reject HEAD; retry with a one-byte range request and cancel the body.
    if ([400, 403, 405, 501].includes(response.status)) {
      try {
        await response.body?.cancel();
      } catch {
        /* ignore body cancellation errors */
      }
      response = await fetchWithTimeout(
        fetchImpl,
        url,
        {
          method: 'GET',
          headers: {
            'user-agent': 'LodaFeedValidator/1.0',
            range: 'bytes=0-0',
            connection: 'close',
          },
        },
        timeoutMs,
      );
    }
    try {
      await response.body?.cancel();
    } catch {
      /* ignore body cancellation errors */
    }
    if (response.status >= 200 && response.status < 400) return { ok: true, status: response.status };
    return { ok: false, reason: `HTTP ${response.status}` };
  } catch (error) {
    if (error?.name === 'AbortError' || error?.name === 'TimeoutError') {
      return { ok: false, reason: 'انتهت مهلة الاتصال' };
    }
    return { ok: false, reason: `تعذّر الاتصال (${error?.cause?.code || error?.message || 'خطأ شبكة'})` };
  }
}

async function verifyRemoteSha256(fetchImpl, url, expected, timeoutMs) {
  try {
    const response = await fetchWithTimeout(
      fetchImpl,
      url,
      { method: 'GET', headers: { 'user-agent': 'LodaFeedValidator/1.0', connection: 'close' } },
      timeoutMs,
    );
    if (!response.ok) return { ok: false, reason: `HTTP ${response.status}` };
    if (!response.body) return { ok: false, reason: 'لم يُرجع الخادم محتوى قابلًا للقراءة' };
    const hash = createHash('sha256');
    for await (const chunk of response.body) hash.update(chunk);
    const actual = hash.digest('hex');
    return { ok: actual === expected, actual };
  } catch (error) {
    if (error?.name === 'AbortError' || error?.name === 'TimeoutError') {
      return { ok: false, reason: 'انتهت مهلة تنزيل الملف' };
    }
    return { ok: false, reason: `تعذّر تنزيل الملف (${error?.cause?.code || error?.message || 'خطأ شبكة'})` };
  }
}

function crossCheck(master, altstore, feather, effectiveBase, addError) {
  const meta = master.meta;
  const expected = {
    sourceURL: joinBase(effectiveBase, FORMATS.altstore.file),
    website: joinBase(effectiveBase, meta.websitePath),
    iconURL: joinBase(effectiveBase, meta.iconPath),
    headerURL: joinBase(effectiveBase, meta.headerPath),
  };

  if (altstore) {
    const top = [
      ['name', meta.name],
      ['subtitle', meta.subtitle],
      ['description', meta.description],
      ['identifier', meta.identifier],
      ['sourceURL', expected.sourceURL],
      ['website', expected.website],
      ['iconURL', expected.iconURL],
      ['headerURL', expected.headerURL],
      ['tintColor', meta.tintColor],
      ['nsfw', meta.nsfw],
    ];
    for (const [field, value] of top) {
      if (altstore[field] !== value) {
        addError(
          FORMATS.altstore.file,
          field,
          `القيمة «${short(altstore[field])}» لا تطابق الكتالوج الرئيسي أو العنوان الأساسي «${short(value)}»`,
        );
      }
    }
    if (JSON.stringify(altstore.featuredApps) !== JSON.stringify(meta.featuredBundleIDs)) {
      addError(
        FORMATS.altstore.file,
        'featuredApps',
        'قائمة التطبيقات المميزة لا تطابق meta.featuredBundleIDs في الكتالوج الرئيسي',
      );
    }
    if (altstore.apps.length !== master.apps.length) {
      addError(
        FORMATS.altstore.file,
        'apps',
        `عدد التطبيقات (${altstore.apps.length}) لا يطابق الكتالوج الرئيسي (${master.apps.length})`,
      );
    }
    const altByBundle = new Map(altstore.apps.map((app) => [app.bundleIdentifier, app]));
    master.apps.forEach((app, index) => {
      const alt = altByBundle.get(app.bundleIdentifier);
      if (!alt) {
        addError(FORMATS.altstore.file, `apps[${index}]`, `التطبيق ${app.bundleIdentifier} مفقود من مغذّى AltStore`);
        return;
      }
      const fields = [
        ['name', app.name],
        ['developerName', app.developerName],
        ['subtitle', app.subtitle],
        ['localizedDescription', app.localizedDescription],
        ['iconURL', joinBase(effectiveBase, app.iconPath)],
        ['tintColor', app.tintColor],
        ['category', app.category],
        ['version', app.version],
        ['versionDate', app.versionDate],
        ['downloadURL', app.downloadURL],
        ['size', app.size],
        ['sha256', app.sha256 ?? undefined],
      ];
      for (const [field, value] of fields) {
        if (alt[field] !== value) {
          addError(
            FORMATS.altstore.file,
            `apps[${app.bundleIdentifier}].${field}`,
            `القيمة «${short(alt[field])}» لا تطابق الكتالوج الرئيسي «${short(value)}»`,
          );
        }
      }
      if (alt.versions.length !== app.versions.length) {
        addError(
          FORMATS.altstore.file,
          `apps[${app.bundleIdentifier}].versions`,
          `عدد الإصدارات (${alt.versions.length}) لا يطابق الكتالوج الرئيسي (${app.versions.length})`,
        );
        return;
      }
      app.versions.forEach((version, versionIndex) => {
        const altVersion = alt.versions[versionIndex];
        const versionFields = [
          ['version', version.version],
          ['buildVersion', version.buildVersion],
          ['date', version.date],
          ['localizedDescription', version.changelogAr],
          ['downloadURL', version.downloadURL],
          ['size', version.size],
          ['minOSVersion', version.minOSVersion ?? undefined],
          ['maxOSVersion', version.maxOSVersion ?? undefined],
          ['sha256', version.sha256 ?? undefined],
        ];
        for (const [field, value] of versionFields) {
          if (altVersion[field] !== value) {
            addError(
              FORMATS.altstore.file,
              `apps[${app.bundleIdentifier}].versions[${version.version}].${field}`,
              `القيمة «${short(altVersion[field])}» لا تطابق الكتالوج الرئيسي «${short(value)}»`,
            );
          }
        }
      });
    });
    for (const alt of altstore.apps) {
      if (!master.apps.some((app) => app.bundleIdentifier === alt.bundleIdentifier)) {
        addError(
          FORMATS.altstore.file,
          `apps[${alt.bundleIdentifier}]`,
          'هذا التطبيق موجود في مغذّى AltStore وغير موجود في الكتالوج الرئيسي',
        );
      }
    }
  }

  if (feather) {
    const top = [
      ['format', 'loda-feather-esign'],
      ['formatVersion', '1.0.0'],
      ['repoName', meta.name],
      ['repoIdentifier', meta.identifier],
      ['updatedAt', meta.updatedAt],
      ['sourceURL', joinBase(effectiveBase, FORMATS.featherEsign.file)],
      ['website', expected.website],
      ['iconURL', expected.iconURL],
    ];
    for (const [field, value] of top) {
      if (feather[field] !== value) {
        addError(
          FORMATS.featherEsign.file,
          field,
          `القيمة «${short(feather[field])}» لا تطابق الكتالوج الرئيسي أو العنوان الأساسي «${short(value)}»`,
        );
      }
    }
    if (feather.apps.length !== master.apps.length) {
      addError(
        FORMATS.featherEsign.file,
        'apps',
        `عدد التطبيقات (${feather.apps.length}) لا يطابق الكتالوج الرئيسي (${master.apps.length})`,
      );
    }
    const featherByBundle = new Map(feather.apps.map((app) => [app.bundleID, app]));
    master.apps.forEach((app, index) => {
      const item = featherByBundle.get(app.bundleIdentifier);
      if (!item) {
        addError(
          FORMATS.featherEsign.file,
          `apps[${index}]`,
          `التطبيق ${app.bundleIdentifier} مفقود من مغذّى Feather/ESign`,
        );
        return;
      }
      const fields = [
        ['name', app.name],
        ['version', app.version],
        ['category', app.category],
        ['sizeBytes', app.size],
        ['sha256', app.sha256],
        ['downloadURL', app.downloadURL],
        ['iconURL', joinBase(effectiveBase, app.iconPath)],
        ['changelogAr', app.changelogAr],
        ['signingNotesAr', app.signingNotesAr],
      ];
      for (const [field, value] of fields) {
        if (item[field] !== value) {
          addError(
            FORMATS.featherEsign.file,
            `apps[${app.bundleIdentifier}].${field}`,
            `القيمة «${short(item[field])}» لا تطابق الكتالوج الرئيسي «${short(value)}»`,
          );
        }
      }
    });
    for (const item of feather.apps) {
      if (!master.apps.some((app) => app.bundleIdentifier === item.bundleID)) {
        addError(
          FORMATS.featherEsign.file,
          `apps[${item.bundleID}]`,
          'هذا التطبيق موجود في مغذّى Feather/ESign وغير موجود في الكتالوج الرئيسي',
        );
      }
    }
  }
}

/**
 * Validates all catalog feeds. Offline checks are deterministic and never touch
 * the network. `online` verifies HTTP reachability; `verifySha256` downloads
 * IPAs that declare a checksum and hashes them.
 */
export async function validateFeeds({
  root = ROOT,
  env = process.env,
  baseUrl,
  online = false,
  verifySha256 = false,
  fetchImpl = globalThis.fetch,
  timeoutMs = 12000,
  downloadTimeoutMs = 180000,
  logger = () => {},
} = {}) {
  const errors = [];
  const warnings = [];
  const docs = {};
  const parsedFlags = {};
  const schemaFlags = {};
  const addError = (file, field, message) => {
    errors.push({ file, field, message });
  };

  for (const definition of DEFINITIONS) {
    try {
      const raw = await readJsonFile(path.join(root, definition.file), { label: definition.file });
      parsedFlags[definition.key] = true;
      const result = definition.schema.safeParse(raw);
      if (!result.success) {
        schemaFlags[definition.key] = false;
        for (const issue of formatSchemaIssues(result.error)) {
          addError(definition.file, undefined, issue);
        }
      } else {
        schemaFlags[definition.key] = true;
        docs[definition.key] = result.data;
      }
    } catch (error) {
      parsedFlags[definition.key] = false;
      schemaFlags[definition.key] = false;
      addError(definition.file, undefined, error.message);
    }
  }

  const master = docs.master;
  let effectiveBase;
  if (master) {
    try {
      effectiveBase = normalizeBaseUrl(baseUrl || env.LODA_BASE_URL || master.meta.baseUrl);
    } catch (error) {
      addError(FORMATS.master.file, 'meta.baseUrl', error.message);
    }
  }

  if (master && effectiveBase) {
    crossCheck(master, docs.altstore, docs.feather, effectiveBase, addError);
  }

  // Independent structural checks, reported separately from schema output.
  const duplicateErrorsBefore = errors.length;
  for (const definition of DEFINITIONS) {
    const doc = docs[definition.key];
    if (!doc) continue;
    if (definition.key === 'master') {
      for (const duplicate of findDuplicates(doc.apps, 'bundleIdentifier')) {
        addError(
          definition.file,
          `apps[${duplicate.second}].bundleIdentifier`,
          `معرّف حزمة مكرر: ${duplicate.value} (أول ظهور عند ${duplicate.first})`,
        );
      }
    } else if (definition.key === 'altstore') {
      for (const duplicate of findDuplicates(doc.apps, 'bundleIdentifier')) {
        addError(
          definition.file,
          `apps[${duplicate.second}].bundleIdentifier`,
          `معرّف حزمة مكرر: ${duplicate.value} (أول ظهور عند ${duplicate.first})`,
        );
      }
    } else {
      for (const duplicate of findDuplicates(doc.apps, 'bundleID')) {
        addError(
          definition.file,
          `apps[${duplicate.second}].bundleID`,
          `معرّف حزمة مكرر: ${duplicate.value} (أول ظهور عند ${duplicate.first})`,
        );
      }
    }
  }
  const duplicatesOk =
    Object.values(docs).length === 3 &&
    Object.values(docs).every((doc) => {
      const key = doc === docs.feather ? 'bundleID' : 'bundleIdentifier';
      return findDuplicates(doc.apps, key).length === 0;
    });

  // HTTPS + checksums
  const { urls, insecure } = collectHttpsUrls(docs);
  for (const value of new Set(insecure)) {
    addError('(متعدد الملفات)', 'URL', `رابط غير آمن http:// يجب استبداله بـ https://: ${short(value)}`);
  }
  const checksums = [];
  for (const definition of DEFINITIONS) {
    const doc = docs[definition.key];
    if (!doc) continue;
    if (definition.key === 'master') {
      for (const app of doc.apps) {
        for (const version of app.versions) {
          if (version.sha256 !== null) checksums.push(version.sha256);
        }
      }
    } else if (definition.key === 'altstore') {
      for (const app of doc.apps) {
        for (const version of app.versions) {
          if (version.sha256 !== undefined) checksums.push(version.sha256);
        }
      }
    } else {
      for (const app of doc.apps) checksums.push(app.sha256);
    }
  }
  const checksumsFormatOk = checksums.every((value) => value === null || SHA256_RE.test(value));

  let onlineChecked = 0;
  let onlineSkipped = 0;
  let onlineFailed = 0;
  if (online) {
    if (typeof fetchImpl !== 'function') {
      addError('(الفحص الشبكي)', undefined, 'بيئة التشغيل الحالية لا توفر fetch لفحص الروابط.');
    } else {
      const candidates = [...urls].filter((url) => !isPlaceholderUrl(url));
      onlineSkipped = urls.size - candidates.length;
      if (onlineSkipped > 0) {
        warnings.push(
          `تم تخطي ${onlineSkipped} رابطًا تجريبيًا على نطاقات محفوظة (example.invalid أو loda.example) أثناء الفحص الشبكي.`,
        );
      }
      if (candidates.length === 0 && urls.size > 0) {
        warnings.push('لا توجد روابط حقيقية قابلة للفحص الشبكي؛ كل الروابط الحالية تجريبية.');
      }
      const queue = [...candidates];
      const worker = async () => {
        while (queue.length > 0) {
          const url = queue.shift();
          const result = await probeUrl(fetchImpl, url, timeoutMs);
          onlineChecked += 1;
          logger(`  … فحص ${url}`);
          if (!result.ok) {
            onlineFailed += 1;
            addError('(الفحص الشبكي)', 'URL', `الرابط غير متاح (${result.reason}): ${url}`);
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, queue.length) }, () => worker()));
    }
  }

  let checksumsVerified = 0;
  if (verifySha256) {
    if (!master) {
      warnings.push('تعذّر التحقق من بصمات SHA-256 لأن الكتالوج الرئيسي غير صالح.');
    } else if (typeof fetchImpl !== 'function') {
      addError('(بصمات SHA-256)', undefined, 'بيئة التشغيل الحالية لا توفر fetch للتحقق من البصمات.');
    } else {
      const withHash = master.apps.filter((app) => app.sha256 !== null);
      if (withHash.length === 0) {
        warnings.push('لا توجد بصمات SHA-256 في الكتالوج الرئيسي؛ لم يُنزَّل أي ملف IPA للتحقق.');
      }
      for (const app of withHash) {
        if (isPlaceholderUrl(app.downloadURL)) {
          warnings.push(
            `تم تخطي التحقق من بصمة «${app.name}» لأن رابط التنزيل تجريبي (${app.downloadURL}).`,
          );
          continue;
        }
        logger(`  … التحقق من بصمة ${app.name} (${app.version})`);
        const result = await verifyRemoteSha256(fetchImpl, app.downloadURL, app.sha256, downloadTimeoutMs);
        if (result.ok) {
          checksumsVerified += 1;
        } else if (result.actual) {
          addError(
            FORMATS.master.file,
            `apps[${app.bundleIdentifier}].sha256`,
            `بصمة الملف الفعلية (${result.actual}) لا تطابق البصمة المعلنة (${app.sha256}).`,
          );
        } else {
          addError(
            FORMATS.master.file,
            `apps[${app.bundleIdentifier}].sha256`,
            `تعذّر التحقق من البصمة: ${result.reason}`,
          );
        }
      }
    }
  }

  const allParsed = DEFINITIONS.every((definition) => parsedFlags[definition.key]);
  const allSchemasOk = DEFINITIONS.every((definition) => schemaFlags[definition.key]);
  const checks = [
    {
      id: 'json',
      ok: allParsed,
      labelAr: 'صياغة JSON للملفات الثلاثة',
      details: DEFINITIONS.map((d) => (parsedFlags[d.key] ? '✓' : '✖')).join(' '),
    },
    {
      id: 'schema',
      ok: allSchemasOk,
      labelAr: 'المخططات الصارمة للملفات الثلاثة (Zod)',
      details: DEFINITIONS.map((d) => (schemaFlags[d.key] ? '✓' : '✖')).join(' '),
    },
    {
      id: 'https',
      ok: insecure.length === 0 && Object.keys(docs).length === 3,
      labelAr: 'جميع الروابط المعلنة آمنة (HTTPS)',
      details: `${urls.size} رابطًا فريدًا`,
    },
    {
      id: 'duplicates',
      ok: duplicatesOk,
      labelAr: 'لا توجد معرّفات حزمة (bundle ID) مكررة في أي مغذّى',
      details: duplicatesOk ? '0 تكرار' : 'توجد تكرارات',
    },
    {
      id: 'sha256',
      ok: checksumsFormatOk && Object.keys(docs).length === 3,
      labelAr: 'بصمات SHA-256 الاختيارية بصيغة صحيحة ومتطابقة بين المغذيات',
      details: `${checksums.filter((value) => value !== null).length} بصمة معلنة`,
    },
  ];
  if (online) {
    checks.push({
      id: 'online',
      ok: onlineFailed === 0,
      labelAr: 'فحص الروابط الشبكية (HEAD مع بديل Range)',
      details: `${onlineChecked} تم فحصه، ${onlineSkipped} تجريبي متخطى، ${onlineFailed} فشل`,
    });
  }
  if (verifySha256) {
    checks.push({
      id: 'sha256-remote',
      ok: errors.every((entry) => !String(entry.field ?? '').endsWith('.sha256')),
      labelAr: 'التحقق من بصمات SHA-256 للملفات المنزّلة',
      details: `${checksumsVerified} ملفًا مطابقًا`,
    });
  }

  // Suppress unused variable warning while keeping count available for debugging.
  void duplicateErrorsBefore;

  const stats = {
    apps: master?.apps.length ?? 0,
    versions: master?.apps.reduce((sum, app) => sum + app.versions.length, 0) ?? 0,
    urls: urls.size,
    checksums: checksums.filter((value) => value !== null).length,
    onlineChecked,
    onlineSkipped,
    onlineFailed,
    checksumsVerified,
    baseUrl: effectiveBase ?? null,
  };

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    checks,
    stats,
    docs,
  };
}
