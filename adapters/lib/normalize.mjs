import { CATEGORIES, CATEGORY_LABELS_AR, masterAppSchema, formatSchemaIssues } from '../../scripts/lib/schemas.mjs';

export const DEFAULT_ICON_PATH = 'catalog/assets/loda-icon.png';
export const DEFAULT_TINT = '#F5B942';
export const DEFAULT_SIGNING_NOTE =
  'راجع ترخيص التطبيق ومصدره قبل التوقيع، وتأكد من توافق الشهادة مع معرّف الحزمة.';

const BUNDLE_RE = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const OS_RE = /^\d+(?:\.\d+){0,2}$/;
const SHA_RE = /^[a-f0-9]{64}$/;
const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z._+-]{0,63}$/;
const SAFE_RELATIVE_PATH_RE = /^(?![A-Za-z][A-Za-z0-9+.-]*:)(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._/-]+$/;

function text(value, fallback = '', max = 6000) {
  const raw = typeof value === 'string' ? value.trim() : '';
  const chosen = raw || String(fallback ?? '').trim();
  return chosen.slice(0, max);
}

function stripDiacritics(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    .replace(/[\u0640]/g, '');
}

/**
 * Normalises Arabic text for forgiving search: removes harakat/tatweel,
 * unifies alef/yaa/taa marbuta forms and collapses whitespace.
 */
export function normalizeArabic(value) {
  return stripDiacritics(value)
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ىئ]/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ؤ]/g, 'و')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeBundleId(value) {
  const candidate = text(value, '', 180);
  return BUNDLE_RE.test(candidate) ? candidate : null;
}

export function slugify(value, fallback = 'app') {
  const slug = stripDiacritics(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  return SLUG_RE.test(slug) ? slug : fallback;
}

export function makeUniqueSlug(base, used) {
  let candidate = slugify(base, 'app');
  if (!used.has(candidate)) {
    used.add(candidate);
    return candidate;
  }
  let counter = 2;
  while (used.has(`${candidate}-${counter}`)) counter += 1;
  const unique = `${candidate}-${counter}`;
  used.add(unique);
  return unique;
}

export function normalizeDate(value, fallback = null) {
  if (typeof value !== 'string') return fallback;
  const candidate = value.trim();
  const match = candidate.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|T)/);
  if (match) {
    const padded = `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
    const date = new Date(`${padded}T00:00:00Z`);
    if (!Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === padded) return padded;
    // تاريخ بصيغة YYYY-MM-DD لكنه غير موجود في التقويم (مثل 30 فبراير): لا نحاول تفسيره كتاريخ عام.
    return fallback;
  }
  if (candidate === '') return fallback;
  const parsed = new Date(candidate);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return fallback;
}

export function normalizeSize(value) {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isFinite(number)) return null;
  const rounded = Math.trunc(number);
  if (rounded <= 0 || rounded > Number.MAX_SAFE_INTEGER) return null;
  return rounded;
}

export function normalizeOsVersion(value) {
  if (typeof value !== 'string') return null;
  const candidate = value.trim();
  return OS_RE.test(candidate) ? candidate : null;
}

export function normalizeSha256(value) {
  if (typeof value !== 'string') return null;
  const candidate = value.trim().toLowerCase().replace(/^sha256:/, '');
  return SHA_RE.test(candidate) ? candidate : null;
}

export function normalizeTintColor(value, fallback = DEFAULT_TINT) {
  if (typeof value !== 'string') return fallback;
  const candidate = value.trim().replace(/^#/, '').toUpperCase();
  return /^[0-9A-F]{6}$/.test(candidate) ? `#${candidate}` : fallback;
}

export function normalizeCategory(value, fallback = 'other') {
  if (typeof value !== 'string') return fallback;
  const lower = value.trim().toLowerCase();
  if (CATEGORIES.includes(lower)) return lower;
  const aliases = {
    productivity: 'utilities',
    utility: 'utilities',
    tools: 'utilities',
    photo: 'photo-video',
    video: 'photo-video',
    photography: 'photo-video',
    game: 'games',
    gaming: 'games',
    social_networking: 'social',
    lifestyle: 'lifestyle',
    developer: 'developer',
    development: 'developer',
    entertainment: 'entertainment',
  };
  if (aliases[lower]) return aliases[lower];
  for (const [key, label] of Object.entries(CATEGORY_LABELS_AR)) {
    if (label === value.trim()) return key;
  }
  return fallback;
}

export function normalizeHttpsUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || !url.hostname) return null;
    if (url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function versionCompareDesc(a, b) {
  return String(b).localeCompare(String(a), 'en', { numeric: true, sensitivity: 'base' });
}

export function sortAndDedupeVersions(versions, warn = () => {}) {
  const sorted = [...versions].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    const byVersion = versionCompareDesc(a.version, b.version);
    if (byVersion !== 0) return byVersion;
    return versionCompareDesc(a.buildVersion, b.buildVersion);
  });
  const seen = new Map();
  const unique = [];
  for (const version of sorted) {
    const key = `${version.version}::${version.buildVersion}`;
    if (seen.has(key)) {
      warn(`أُهمل إصدار مكرر (${version.version} / ${version.buildVersion}) ضمن التطبيق نفسه.`);
      continue;
    }
    seen.set(key, true);
    unique.push(version);
  }
  return unique;
}

function iconKey(slug) {
  return slug || null;
}

function defaultsFor(context) {
  return context.defaults ?? {};
}

function overrideFor(context, bundleId) {
  return context.overrides?.[bundleId] ?? {};
}

function makeSource(context) {
  return { ...context.source };
}

function normalizeTags(value, fallback) {
  const source = Array.isArray(value) ? value : [];
  const cleaned = source
    .filter((item) => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => item.slice(0, 40));
  const unique = [...new Set(cleaned)].slice(0, 12);
  if (unique.length > 0) return unique;
  return [fallback].filter(Boolean).slice(0, 12);
}

function validateApp(app, context, originalLabel) {
  const result = masterAppSchema.safeParse(app);
  if (!result.success) {
    const details = formatSchemaIssues(result.error).slice(0, 3).join('؛ ');
    context.warn?.(`أُهمل التطبيق «${originalLabel}»: ${details}`);
    return null;
  }
  return result.data;
}

function canonicalApp({
  slug,
  name,
  nameEn,
  bundleIdentifier,
  developerName,
  subtitle,
  localizedDescription,
  iconPath,
  tintColor,
  category,
  tags,
  versions,
  signingNotesAr,
  isSample,
  featured,
  source,
}) {
  const sorted = versions;
  const latest = sorted[0];
  return {
    slug,
    name,
    nameEn,
    bundleIdentifier,
    developerName,
    subtitle,
    localizedDescription,
    iconPath,
    tintColor,
    category,
    tags,
    size: latest.size,
    version: latest.version,
    buildVersion: latest.buildVersion,
    versionDate: latest.date,
    downloadURL: latest.downloadURL,
    sha256: latest.sha256,
    changelogAr: latest.changelogAr,
    signingNotesAr,
    minOSVersion: latest.minOSVersion,
    maxOSVersion: latest.maxOSVersion,
    versions: sorted,
    isSample: Boolean(isSample),
    featured: Boolean(featured),
    source,
  };
}

function resolveSlugSafely(raw, bundleId, context) {
  if (typeof raw === 'string' && SLUG_RE.test(raw.trim())) return raw.trim();
  const parts = bundleId.split('.');
  return slugify(parts[parts.length - 1] || parts[0] || 'app', 'app');
}

async function safeResolveIcon(context, { slug, iconPath, iconURL }) {
  if (typeof context.resolveIcon === 'function') {
    return context.resolveIcon({ slug, iconPath, iconURL });
  }
  if (typeof iconPath === 'string' && SAFE_RELATIVE_PATH_RE.test(iconPath)) return iconPath;
  return DEFAULT_ICON_PATH;
}

function isFeatured(context, override, rawFlag) {
  if (typeof override.featured === 'boolean') return override.featured;
  if (typeof rawFlag === 'boolean') return rawFlag;
  if (typeof defaultsFor(context).featured === 'boolean') return defaultsFor(context).featured;
  return Boolean(context.featuredBundleIDs?.has?.(override.__bundleId));
}

function normalizeFlags(context, bundleId, override, rawFlag) {
  if (typeof override.featured === 'boolean') return override.featured;
  if (typeof rawFlag === 'boolean') return rawFlag;
  if (typeof defaultsFor(context).featured === 'boolean') return defaultsFor(context).featured;
  return Boolean(context.featuredBundleIDs?.has?.(bundleId));
}

/* ------------------------------------------------------------------ */
/* Canonical master app                                                */
/* ------------------------------------------------------------------ */

export async function normalizeMasterApp(raw, context) {
  if (!raw || typeof raw !== 'object') {
    context.warn?.('أُهمل عنصر تطبيق غير صالح في الكتالوج الرئيسي.');
    return null;
  }
  const bundle = normalizeBundleId(raw.bundleIdentifier);
  if (!bundle) {
    context.warn?.(`أُهمل تطبيق بمعرّف حزمة غير صالح: ${JSON.stringify(raw.bundleIdentifier)}`);
    return null;
  }
  const override = overrideFor(context, bundle);
  const merged = { ...raw, ...override };
  const slugBase = resolveSlugSafely(raw.slug, bundle, context);
  const iconPath = await safeResolveIcon(context, {
    slug: iconKey(slugBase),
    iconPath: override.iconPath ?? raw.iconPath,
    iconURL: override.iconURL,
  });
  const candidate = {
    ...merged,
    bundleIdentifier: bundle,
    slug: override.slug && SLUG_RE.test(override.slug) ? override.slug : slugBase,
    nameEn: text(override.nameEn ?? raw.nameEn, merged.name ?? bundle, 120),
    iconPath,
    source: makeSource(context),
    isSample: Boolean(raw.isSample),
    featured: normalizeFlags(context, bundle, override, raw.featured),
  };
  return validateApp(candidate, context, candidate.name ?? bundle);
}

/* ------------------------------------------------------------------ */
/* AltStore / SideStore source                                         */
/* ------------------------------------------------------------------ */

function normalizeAltstoreVersion(raw, context, bundleId) {
  if (!raw || typeof raw !== 'object') return null;
  const version = text(raw.version, '', 64);
  if (!VERSION_RE.test(version)) {
    context.warn?.(`أُهمل إصدار من «${bundleId}» لعدم وجود رقم إصدار صالح.`);
    return null;
  }
  const downloadURL = normalizeHttpsUrl(raw.downloadURL);
  if (!downloadURL) {
    context.warn?.(
      `أُهمل الإصدار ${version} من «${bundleId}»: رابط التنزيل غير صالح أو لا يستخدم HTTPS.`,
    );
    return null;
  }
  const size = normalizeSize(raw.size);
  if (!size) {
    context.warn?.(`أُهمل الإصدار ${version} من «${bundleId}»: الحجم size مفقود أو غير صالح.`);
    return null;
  }
  const date = normalizeDate(raw.date ?? raw.versionDate, null);
  if (!date) {
    context.warn?.(`أُهمل الإصدار ${version} من «${bundleId}»: التاريخ date مفقود أو غير صالح.`);
    return null;
  }
  const buildCandidate = text(raw.buildVersion, version, 64);
  const buildVersion = VERSION_RE.test(buildCandidate) ? buildCandidate : version;
  const defaults = defaultsFor(context);
  const rawSha = raw.sha256;
  const sha256 = normalizeSha256(rawSha);
  if (rawSha && !sha256) {
    context.warn?.(
      `بصمة SHA-256 للإصدار ${version} من «${bundleId}» غير صالحة (يجب 64 حرفًا hex)؛ سيُترك الحقل فارغًا.`,
    );
  }
  return {
    version,
    buildVersion,
    date,
    size,
    downloadURL,
    sha256,
    changelogAr: text(
      raw.localizedDescription ?? raw.changelogAr,
      `إصدار ${version} من التطبيق.`,
      6000,
    ),
    minOSVersion: normalizeOsVersion(raw.minOSVersion) ?? normalizeOsVersion(defaults.minOSVersion),
    maxOSVersion: normalizeOsVersion(raw.maxOSVersion) ?? normalizeOsVersion(defaults.maxOSVersion),
  };
}

export async function normalizeAltstoreApp(raw, context) {
  if (!raw || typeof raw !== 'object') {
    context.warn?.('أُهمل عنصر تطبيق غير صالح في مغذّى AltStore.');
    return null;
  }
  const bundle = normalizeBundleId(raw.bundleIdentifier);
  if (!bundle) {
    context.warn?.(`أُهمل تطبيق بمعرّف حزمة غير صالح: ${JSON.stringify(raw.bundleIdentifier)}`);
    return null;
  }
  const override = overrideFor(context, bundle);
  const defaults = defaultsFor(context);
  const name = text(override.name ?? raw.name, '', 120);
  if (!name) {
    context.warn?.(`أُهمل التطبيق «${bundle}» لعدم وجود اسم.`);
    return null;
  }
  const versionsRaw =
    Array.isArray(raw.versions) && raw.versions.length > 0
      ? raw.versions
      : [
          {
            version: raw.version,
            buildVersion: raw.buildVersion,
            date: raw.versionDate,
            localizedDescription: raw.localizedDescription,
            downloadURL: raw.downloadURL,
            size: raw.size,
            minOSVersion: raw.minOSVersion,
            maxOSVersion: raw.maxOSVersion,
            sha256: raw.sha256,
          },
        ];
  const versions = versionsRaw
    .map((version) => normalizeAltstoreVersion(version, context, bundle))
    .filter(Boolean);
  if (versions.length === 0) {
    context.warn?.(`أُهمل التطبيق «${name}» (${bundle}): لا يوجد إصدار صالح واحد.`);
    return null;
  }
  const sorted = sortAndDedupeVersions(versions, (message) =>
    context.warn?.(`${name} (${bundle}): ${message}`),
  );
  const category = normalizeCategory(override.category ?? raw.category ?? defaults.category, 'other');
  const slug = resolveSlugSafely(
    override.slug ?? raw.slug,
    bundle,
    context,
  );
  const iconPath = await safeResolveIcon(context, {
    slug: iconKey(slug),
    iconPath: override.iconPath ?? null,
    iconURL: override.iconURL ?? raw.iconURL ?? defaults.iconURL,
  });
  const subtitle = text(
    override.subtitle ?? raw.subtitle,
    `تطبيق ${name} ضمن ${context.source.name}.`,
    220,
  );
  const localizedDescription = text(
    override.localizedDescription ?? raw.localizedDescription,
    subtitle,
    6000,
  );
  const candidate = canonicalApp({
    slug,
    name,
    nameEn: text(override.nameEn ?? raw.nameEn, name, 120),
    bundleIdentifier: bundle,
    developerName: text(
      override.developerName ?? raw.developerName,
      defaults.developerNameAr ?? 'مطوّر غير معروف',
      120,
    ),
    subtitle,
    localizedDescription,
    iconPath,
    tintColor: normalizeTintColor(
      override.tintColor ?? raw.tintColor ?? defaults.tintColor,
      DEFAULT_TINT,
    ),
    category,
    tags: normalizeTags(override.tags ?? raw.tags, CATEGORY_LABELS_AR[category]),
    versions: sorted,
    signingNotesAr: text(
      override.signingNotesAr ?? raw.signingNotesAr,
      defaults.signingNotesAr ?? DEFAULT_SIGNING_NOTE,
      2000,
    ),
    isSample: raw.isSample === true || override.isSample === true,
    featured: normalizeFlags(context, bundle, override, raw.featured),
    source: makeSource(context),
  });
  // Top-level changelog should describe the latest version even after overrides.
  if (override.changelogAr) {
    candidate.versions[0] = { ...candidate.versions[0], changelogAr: text(override.changelogAr, '', 6000) };
    candidate.changelogAr = candidate.versions[0].changelogAr;
  }
  return validateApp(candidate, context, name);
}

/* ------------------------------------------------------------------ */
/* Feather / ESign structured feed                                     */
/* ------------------------------------------------------------------ */

export async function normalizeFeatherApp(raw, context, feed) {
  if (!raw || typeof raw !== 'object') {
    context.warn?.('أُهمل عنصر تطبيق غير صالح في مغذّى Feather/ESign.');
    return null;
  }
  const bundle = normalizeBundleId(raw.bundleID ?? raw.bundleIdentifier);
  if (!bundle) {
    context.warn?.(`أُهمل تطبيق بمعرّف حزمة غير صالح: ${JSON.stringify(raw.bundleID)}`);
    return null;
  }
  const override = overrideFor(context, bundle);
  const defaults = defaultsFor(context);
  const name = text(override.name ?? raw.name, '', 120);
  if (!name) {
    context.warn?.(`أُهمل التطبيق «${bundle}» لعدم وجود اسم.`);
    return null;
  }
  const version = text(raw.version, '', 64);
  if (!VERSION_RE.test(version)) {
    context.warn?.(`أُهمل التطبيق «${name}» (${bundle}): رقم الإصدار غير صالح.`);
    return null;
  }
  const downloadURL = normalizeHttpsUrl(raw.downloadURL);
  if (!downloadURL) {
    context.warn?.(
      `أُهمل التطبيق «${name}» (${bundle}): رابط التنزيل غير صالح أو لا يستخدم HTTPS.`,
    );
    return null;
  }
  const size = normalizeSize(raw.sizeBytes ?? raw.size);
  if (!size) {
    context.warn?.(`أُهمل التطبيق «${name}» (${bundle}): الحجم sizeBytes مفقود أو غير صالح.`);
    return null;
  }
  const fallbackDate =
    normalizeDate(feed?.updatedAt, null) ?? new Date().toISOString().slice(0, 10);
  const date = normalizeDate(raw.versionDate ?? raw.date, fallbackDate);
  const buildCandidate = text(raw.buildVersion, version, 64);
  const buildVersion = VERSION_RE.test(buildCandidate) ? buildCandidate : version;
  const rawSha = raw.sha256;
  const sha256 = normalizeSha256(rawSha);
  if (rawSha && !sha256) {
    context.warn?.(
      `بصمة SHA-256 للتطبيق «${name}» غير صالحة (يجب 64 حرفًا hex)؛ سيُترك الحقل فارغًا.`,
    );
  }
  const category = normalizeCategory(raw.category ?? raw.categoryAr ?? defaults.category, 'other');
  const slug = resolveSlugSafely(override.slug ?? raw.slug, bundle, context);
  const iconPath = await safeResolveIcon(context, {
    slug: iconKey(slug),
    iconPath: override.iconPath ?? null,
    iconURL: override.iconURL ?? raw.iconURL ?? defaults.iconURL,
  });
  const versionEntry = {
    version,
    buildVersion,
    date,
    size,
    downloadURL,
    sha256,
    changelogAr: text(
      override.changelogAr ?? raw.changelogAr ?? raw.localizedDescription,
      `إصدار ${version} من التطبيق.`,
      6000,
    ),
    minOSVersion:
      normalizeOsVersion(raw.minOSVersion) ?? normalizeOsVersion(defaults.minOSVersion),
    maxOSVersion:
      normalizeOsVersion(raw.maxOSVersion) ?? normalizeOsVersion(defaults.maxOSVersion),
  };
  const subtitle = text(
    override.subtitle ?? raw.subtitle,
    `تطبيق ${name} ضمن ${context.source.name}.`,
    220,
  );
  const candidate = canonicalApp({
    slug,
    name,
    nameEn: text(override.nameEn ?? raw.nameEn, name, 120),
    bundleIdentifier: bundle,
    developerName: text(
      override.developerName ?? raw.developerName,
      defaults.developerNameAr ?? 'مطوّر غير معروف',
      120,
    ),
    subtitle,
    localizedDescription: text(
      override.localizedDescription ?? raw.localizedDescription,
      subtitle,
      6000,
    ),
    iconPath,
    tintColor: normalizeTintColor(
      override.tintColor ?? raw.tintColor ?? defaults.tintColor,
      DEFAULT_TINT,
    ),
    category,
    tags: normalizeTags(override.tags ?? raw.tags, CATEGORY_LABELS_AR[category]),
    versions: [versionEntry],
    signingNotesAr: text(
      override.signingNotesAr ?? raw.signingNotesAr,
      defaults.signingNotesAr ?? DEFAULT_SIGNING_NOTE,
      2000,
    ),
    isSample: raw.isSample === true || override.isSample === true,
    featured: normalizeFlags(context, bundle, override, raw.featured),
    source: makeSource(context),
  });
  return validateApp(candidate, context, name);
}

/* ------------------------------------------------------------------ */
/* Format detection + dispatch                                         */
/* ------------------------------------------------------------------ */

export function detectFeedFormat(data) {
  if (Array.isArray(data)) return 'unknown';
  if (!data || typeof data !== 'object') return 'unknown';
  if (data.format === 'loda-feather-esign') return 'feather-esign';
  if (data.meta && data.schemaVersion && Array.isArray(data.apps)) return 'master';
  if (Array.isArray(data.apps) && (data.identifier || data.sourceURL || data.name)) return 'altstore';
  return 'unknown';
}

export function normalizeFeedName(format) {
  return (
    {
      master: 'الكتالوج الرئيسي',
      altstore: 'AltStore/SideStore',
      'feather-esign': 'Feather/ESign',
    }[format] ?? format
  );
}

/**
 * Normalises an arbitrary supported feed into canonical master apps.
 * Unknown/invalid entries are skipped with Arabic warnings instead of aborting.
 */
export async function normalizeFeed(data, context, { format = 'auto' } = {}) {
  const detected = format === 'auto' ? detectFeedFormat(data) : format;
  if (detected === 'unknown') {
    throw new Error(
      'صيغة المغذّى غير معروفة. الصيغ المدعومة: master أو altstore أو feather-esign (أو feather).',
    );
  }
  const canonicalFormat =
    detected === 'feather' || detected === 'featherEsign' || detected === 'feather-esign'
      ? 'feather-esign'
      : detected === 'featherEsign'
        ? 'feather-esign'
        : detected;
  if (canonicalFormat !== 'master' && canonicalFormat !== 'altstore' && canonicalFormat !== 'feather-esign') {
    throw new Error(`صيغة المغذّى «${detected}» غير مدعومة.`);
  }
  if (!data || !Array.isArray(data.apps)) {
    throw new Error('المغذّى لا يحتوي على مصفوفة apps صالحة.');
  }
  const apps = [];
  const warnings = [];
  const localContext = {
    ...context,
    warn: (message) => {
      warnings.push(message);
      context.warn?.(message);
    },
  };
  for (const raw of data.apps) {
    let app = null;
    if (canonicalFormat === 'master') app = await normalizeMasterApp(raw, localContext);
    else if (canonicalFormat === 'altstore') app = await normalizeAltstoreApp(raw, localContext);
    else app = await normalizeFeatherApp(raw, localContext, data);
    if (app) apps.push(app);
  }
  return { format: canonicalFormat, apps, warnings };
}
