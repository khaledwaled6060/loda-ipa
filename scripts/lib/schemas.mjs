import { z } from 'zod';

/**
 * Loda catalog contracts.
 * These Zod schemas are the executable source of truth. `catalog/schema.zod.json`
 * is the matching strict JSON Schema (Draft 2020-12) for editors and external tools.
 */

export const CATEGORIES = [
  'developer',
  'entertainment',
  'games',
  'lifestyle',
  'other',
  'photo-video',
  'social',
  'utilities',
];

export const CATEGORY_LABELS_AR = {
  developer: 'أدوات المطوّرين',
  entertainment: 'ترفيه',
  games: 'ألعاب',
  lifestyle: 'أسلوب حياة',
  other: 'أخرى',
  'photo-video': 'صور وفيديو',
  social: 'تواصل اجتماعي',
  utilities: 'أدوات',
};

export const FORMATS = {
  master: {
    file: 'catalog/loda-master.json',
    labelAr: 'الكتالوج الرئيسي',
  },
  altstore: {
    file: 'catalog/loda-altstore.json',
    labelAr: 'AltStore / SideStore',
  },
  featherEsign: {
    file: 'catalog/loda-feather-esign.json',
    labelAr: 'Feather / ESign',
  },
};

const HEX_SHA256 = /^[a-f0-9]{64}$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const VERSION = /^[0-9A-Za-z][0-9A-Za-z._+-]{0,63}$/;
const OS_VERSION = /^\d+(?:\.\d+){0,2}$/;
const TINT = /^#[0-9A-Fa-f]{6}$/;
const BUNDLE_ID = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
const IDENTIFIER = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RELATIVE_PATH = /^(?![A-Za-z][A-Za-z0-9+.-]*:)(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._/-]+$/;

export function isValidDateOnly(value) {
  if (!DATE_ONLY.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function isIsoTimestamp(value) {
  return ISO_TIMESTAMP.test(value) && !Number.isNaN(Date.parse(value));
}

export function compareOsVersions(a, b) {
  const left = String(a).split('.').map(Number);
  const right = String(b).split('.').map(Number);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const l = left[index] ?? 0;
    const r = right[index] ?? 0;
    if (l !== r) return l < r ? -1 : 1;
  }
  return 0;
}

const nonEmpty = (max = 8000) => z.string().trim().min(1).max(max);
const httpsUrl = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && Boolean(url.hostname);
  } catch {
    return false;
  }
}, 'يجب أن يكون الرابط عنوان HTTPS مطلقًا وصالحًا');

const dateOnly = z.string().refine(isValidDateOnly, 'التاريخ يجب أن يكون بصيغة YYYY-MM-DD وصالحًا');
const altDate = z.string().refine(
  (value) => isValidDateOnly(value) || isIsoTimestamp(value),
  'التاريخ يجب أن يكون بصيغة ISO 8601 صالحة',
);
const timestamp = z.string().refine(isIsoTimestamp, 'الطابع الزمني يجب أن يكون ISO 8601 مع المنطقة الزمنية');
const versionString = z.string().regex(VERSION, 'رقم إصدار غير صالح');
const osVersion = z.string().regex(OS_VERSION, 'رقم نظام تشغيل غير صالح مثل 16.0');
const tintColor = z.string().regex(TINT, 'اللون يجب أن يكون بصيغة ‎#RRGGBB‎');
const bundleIdentifier = z.string().regex(BUNDLE_ID, 'معرّف حزمة غير صالح');
const identifier = z.string().regex(IDENTIFIER, 'معرّف عكسي النطاق غير صالح');
const sha256 = z.string().regex(HEX_SHA256, 'بصمة SHA-256 يجب أن تتكون من 64 حرفًا ست عشريًا صغيرًا');
const relativePath = z.string().regex(RELATIVE_PATH, 'المسار يجب أن يكون نسبيًا وآمنًا داخل المستودع');
const positiveSize = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const category = z.enum(CATEGORIES, 'تصنيف غير معروف');

function checkOsRange(value, ctx) {
  if (
    value.minOSVersion &&
    value.maxOSVersion &&
    compareOsVersions(value.minOSVersion, value.maxOSVersion) > 0
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['maxOSVersion'],
      message: 'maxOSVersion يجب أن يكون أكبر من أو يساوي minOSVersion',
    });
  }
}

function report(ctx, path, message) {
  ctx.addIssue({ code: 'custom', path, message });
}

/* ------------------------------------------------------------------ */
/* Master catalog                                                      */
/* ------------------------------------------------------------------ */

export const masterVersionSchema = z
  .strictObject({
    version: versionString,
    buildVersion: versionString,
    date: dateOnly,
    size: positiveSize,
    downloadURL: httpsUrl,
    sha256: sha256.nullable(),
    changelogAr: nonEmpty(6000),
    minOSVersion: osVersion.nullable(),
    maxOSVersion: osVersion.nullable(),
  })
  .superRefine(checkOsRange);

export const masterSourceSchema = z.strictObject({
  id: z.string().regex(SLUG, 'معرّف المصدر يجب أن يكون بصيغة kebab-case'),
  type: z.enum(['local-manifest', 'json-feed', 'github-releases']),
  name: nonEmpty(160),
  url: z.string().min(1).max(2048).nullable(),
});

export const masterAppSchema = z
  .strictObject({
    slug: z.string().regex(SLUG, 'الاسم المختصر يجب أن يكون kebab-case'),
    name: nonEmpty(120),
    nameEn: nonEmpty(120),
    bundleIdentifier,
    developerName: nonEmpty(120),
    subtitle: nonEmpty(220),
    localizedDescription: nonEmpty(6000),
    iconPath: relativePath,
    tintColor,
    category,
    tags: z.array(nonEmpty(40)).min(1).max(12),
    size: positiveSize,
    version: versionString,
    buildVersion: versionString,
    versionDate: dateOnly,
    downloadURL: httpsUrl,
    sha256: sha256.nullable(),
    changelogAr: nonEmpty(6000),
    signingNotesAr: nonEmpty(2000),
    minOSVersion: osVersion.nullable(),
    maxOSVersion: osVersion.nullable(),
    versions: z.array(masterVersionSchema).min(1).max(100),
    isSample: z.boolean(),
    featured: z.boolean(),
    source: masterSourceSchema,
  })
  .superRefine((app, ctx) => {
    const seen = new Set();
    for (let index = 0; index < app.versions.length; index += 1) {
      const current = app.versions[index];
      const previous = app.versions[index - 1];
      const key = `${current.version}::${current.buildVersion}`;
      if (seen.has(key)) {
        report(ctx, ['versions', index], `إصدار مكرر: ${current.version} (${current.buildVersion})`);
      }
      seen.add(key);
      if (previous && previous.date < current.date) {
        report(ctx, ['versions', index, 'date'], 'الإصدارات يجب أن تكون مرتبة من الأحدث إلى الأقدم');
      }
    }

    const latest = app.versions[0];
    const mirrors = [
      ['version', latest.version],
      ['buildVersion', latest.buildVersion],
      ['versionDate', latest.date],
      ['size', latest.size],
      ['downloadURL', latest.downloadURL],
      ['sha256', latest.sha256],
      ['changelogAr', latest.changelogAr],
      ['minOSVersion', latest.minOSVersion],
      ['maxOSVersion', latest.maxOSVersion],
    ];
    for (const [field, expected] of mirrors) {
      if (app[field] !== expected) {
        report(ctx, [field], `الحقل ${field} يجب أن يطابق أحدث إصدار في versions[0]`);
      }
    }

    if (new Set(app.tags).size !== app.tags.length) {
      report(ctx, ['tags'], 'الوسوم يجب ألا تتكرر');
    }
  });

export const masterMetaSchema = z.strictObject({
  name: nonEmpty(120),
  nameEn: nonEmpty(120),
  identifier,
  subtitle: nonEmpty(220),
  description: nonEmpty(6000),
  baseUrl: httpsUrl.refine((value) => !value.endsWith('/'), 'baseUrl يجب ألا ينتهي بشرطة مائلة'),
  websitePath: relativePath,
  iconPath: relativePath,
  headerPath: relativePath,
  tintColor,
  locale: z.literal('ar'),
  dir: z.literal('rtl'),
  nsfw: z.literal(false),
  updatedAt: timestamp,
  targetDevice: z.strictObject({
    model: nonEmpty(80),
    ios: osVersion,
  }),
  featuredBundleIDs: z.array(bundleIdentifier).max(5),
  certificateNoticeAr: nonEmpty(2000),
  disclaimerAr: nonEmpty(2000),
  sourcePolicyAr: nonEmpty(2000),
});

export const masterSchema = z
  .strictObject({
    schemaVersion: z.literal('1.0.0'),
    meta: masterMetaSchema,
    apps: z.array(masterAppSchema).min(1).max(1000),
  })
  .superRefine((doc, ctx) => {
    const bundles = new Map();
    const slugs = new Map();
    doc.apps.forEach((app, index) => {
      if (bundles.has(app.bundleIdentifier)) {
        report(
          ctx,
          ['apps', index, 'bundleIdentifier'],
          `معرّف الحزمة مكرر: ${app.bundleIdentifier} (أول ظهور عند ${bundles.get(app.bundleIdentifier)})`,
        );
      } else {
        bundles.set(app.bundleIdentifier, index);
      }
      if (slugs.has(app.slug)) {
        report(ctx, ['apps', index, 'slug'], `الاسم المختصر مكرر: ${app.slug}`);
      } else {
        slugs.set(app.slug, index);
      }
    });

    const featured = new Set();
    doc.meta.featuredBundleIDs.forEach((bundleId, index) => {
      if (featured.has(bundleId)) {
        report(ctx, ['meta', 'featuredBundleIDs', index], `معرّف مميز مكرر: ${bundleId}`);
      }
      featured.add(bundleId);
      if (!bundles.has(bundleId)) {
        report(
          ctx,
          ['meta', 'featuredBundleIDs', index],
          `التطبيق المميز غير موجود في apps: ${bundleId}`,
        );
      }
    });
  });

/* ------------------------------------------------------------------ */
/* AltStore / SideStore source                                         */
/* ------------------------------------------------------------------ */

export const altstoreVersionSchema = z
  .strictObject({
    version: versionString,
    buildVersion: versionString,
    date: altDate,
    localizedDescription: nonEmpty(6000),
    downloadURL: httpsUrl,
    size: positiveSize,
    minOSVersion: osVersion.optional(),
    maxOSVersion: osVersion.optional(),
    sha256: sha256.optional(),
  })
  .superRefine(checkOsRange);

export const altstoreNewsSchema = z.strictObject({
  title: nonEmpty(160),
  identifier: nonEmpty(120),
  caption: nonEmpty(1000),
  date: altDate,
  tintColor: tintColor.optional(),
  imageURL: httpsUrl.optional(),
  url: httpsUrl.optional(),
  appID: bundleIdentifier.optional(),
});

export const altstoreAppSchema = z
  .strictObject({
    name: nonEmpty(120),
    bundleIdentifier,
    developerName: nonEmpty(120),
    subtitle: nonEmpty(220),
    localizedDescription: nonEmpty(6000),
    iconURL: httpsUrl,
    tintColor,
    category,
    screenshots: z.array(httpsUrl).max(10).optional(),
    version: versionString,
    versionDate: altDate,
    downloadURL: httpsUrl,
    size: positiveSize,
    sha256: sha256.optional(),
    versions: z.array(altstoreVersionSchema).min(1).max(100),
    appPermissions: z.strictObject({
      entitlements: z.array(nonEmpty(300)).max(100),
      privacy: z.record(z.string().min(1).max(300), z.string().max(2000)),
    }),
    beta: z.boolean().optional(),
  })
  .superRefine((app, ctx) => {
    const seen = new Set();
    app.versions.forEach((item, index) => {
      const key = `${item.version}::${item.buildVersion}`;
      if (seen.has(key)) {
        report(ctx, ['versions', index], `إصدار مكرر: ${item.version} (${item.buildVersion})`);
      }
      seen.add(key);
      const previous = app.versions[index - 1];
      if (previous && previous.date.slice(0, 10) < item.date.slice(0, 10)) {
        report(ctx, ['versions', index, 'date'], 'الإصدارات يجب أن تكون مرتبة من الأحدث إلى الأقدم');
      }
      if (index === 0) {
        const latest = item;
        const mirrors = [
          ['version', latest.version],
          ['versionDate', latest.date],
          ['downloadURL', latest.downloadURL],
          ['size', latest.size],
          ['sha256', latest.sha256],
        ];
        for (const [field, expected] of mirrors) {
          if (app[field] !== expected) {
            report(ctx, [field], `الحقل ${field} يجب أن يطابق أحدث إصدار في versions[0]`);
          }
        }
      }
    });
  });

export const altstoreSchema = z
  .strictObject({
    name: nonEmpty(120),
    subtitle: nonEmpty(220),
    description: nonEmpty(6000),
    identifier,
    sourceURL: httpsUrl,
    website: httpsUrl,
    iconURL: httpsUrl,
    headerURL: httpsUrl,
    tintColor,
    nsfw: z.literal(false),
    featuredApps: z.array(bundleIdentifier).max(5),
    apps: z.array(altstoreAppSchema).min(1).max(1000),
    news: z.array(altstoreNewsSchema).max(50),
  })
  .superRefine((doc, ctx) => {
    const seen = new Map();
    doc.apps.forEach((app, index) => {
      if (seen.has(app.bundleIdentifier)) {
        report(
          ctx,
          ['apps', index, 'bundleIdentifier'],
          `معرّف الحزمة مكرر: ${app.bundleIdentifier} (أول ظهور عند ${seen.get(app.bundleIdentifier)})`,
        );
      } else {
        seen.set(app.bundleIdentifier, index);
      }
    });
    doc.featuredApps.forEach((bundleId, index) => {
      if (!seen.has(bundleId)) {
        report(ctx, ['featuredApps', index], `التطبيق المميز غير موجود في apps: ${bundleId}`);
      }
    });
    if (new Set(doc.featuredApps).size !== doc.featuredApps.length) {
      report(ctx, ['featuredApps'], 'قائمة التطبيقات المميزة تحتوي تكرارًا');
    }
  });

/* ------------------------------------------------------------------ */
/* Feather / ESign structured feed                                     */
/* ------------------------------------------------------------------ */

export const featherEsignAppSchema = z.strictObject({
  name: nonEmpty(120),
  bundleID: bundleIdentifier,
  version: versionString,
  category,
  categoryAr: nonEmpty(80),
  sizeBytes: positiveSize,
  sha256: sha256.nullable(),
  downloadURL: httpsUrl,
  iconURL: httpsUrl,
  changelogAr: nonEmpty(6000),
  signingNotesAr: nonEmpty(2000),
});

export const featherEsignSchema = z
  .strictObject({
    format: z.literal('loda-feather-esign'),
    formatVersion: z.literal('1.0.0'),
    repoName: nonEmpty(120),
    repoIdentifier: identifier,
    updatedAt: timestamp,
    sourceURL: httpsUrl,
    website: httpsUrl,
    iconURL: httpsUrl,
    apps: z.array(featherEsignAppSchema).min(1).max(1000),
  })
  .superRefine((doc, ctx) => {
    const seen = new Map();
    doc.apps.forEach((app, index) => {
      if (seen.has(app.bundleID)) {
        report(
          ctx,
          ['apps', index, 'bundleID'],
          `معرّف الحزمة مكرر: ${app.bundleID} (أول ظهور عند ${seen.get(app.bundleID)})`,
        );
      } else {
        seen.set(app.bundleID, index);
      }
    });
  });

export const schemasByFormat = {
  master: masterSchema,
  altstore: altstoreSchema,
  featherEsign: featherEsignSchema,
};

/**
 * Formats Zod issues into stable, CLI-friendly lines.
 */
export function formatSchemaIssues(error) {
  return error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join('.') : '(الجذر)';
    return `${path}: ${issue.message}`;
  });
}
