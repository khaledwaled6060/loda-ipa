import { fetchJson, SourceError } from './lib/http.mjs';
import {
  normalizeBundleId,
  normalizeDate,
  normalizeFeed,
  normalizeHttpsUrl,
  normalizeSha256,
  normalizeSize,
} from './lib/normalize.mjs';

export const type = 'github-releases';
export const descriptionAr = 'قراءة إصدارات مستودع GitHub العام واستخراج ملفات IPA المرفقة به رسميًا.';

const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z._+-]{0,63}$/;
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const DEFAULT_CHANGELOG_TEMPLATE =
  'إصدار {version} من {name} منشور عبر GitHub Releases. راجع الترخيص وملاحظات الإصدار الأصلية قبل التثبيت.';

function applyTemplate(template, values) {
  return String(template).replace(/\{(version|tag|name)\}/g, (_, key) => values[key] ?? '');
}

function extractVersion(release, source) {
  const tag = typeof release.tag_name === 'string' ? release.tag_name.trim() : '';
  let candidate = tag;
  if (typeof source.stripPrefix === 'string' && source.stripPrefix && candidate.startsWith(source.stripPrefix)) {
    candidate = candidate.slice(source.stripPrefix.length);
  } else {
    candidate = candidate.replace(/^v(?=\d)/i, '');
  }
  if (VERSION_RE.test(candidate)) return candidate;
  const fallback = tag.match(/(\d+(?:\.\d+){1,3}(?:[-+][0-9A-Za-z.-]+)?)/);
  if (fallback && VERSION_RE.test(fallback[1])) return fallback[1];
  return null;
}

/**
 * Maps release assets to one AltStore-shaped app, then runs the same
 * normalisation pipeline as every other source.
 *
 * Limitation: the GitHub Releases API does not expose CFBundleVersion from an
 * IPA. The release id is therefore used as `buildVersion` so feeds stay unique;
 * for exact update behaviour, publish an accurate local/master manifest or
 * override the version metadata before distribution.
 */
export async function load(source, context) {
  const repo = typeof source.repo === 'string' ? source.repo.trim() : '';
  if (!REPO_RE.test(repo)) {
    throw new SourceError('مصدر github-releases يحتاج repo بالشكل owner/repository.');
  }
  const bundleIdentifier = normalizeBundleId(source.bundleIdentifier);
  if (!bundleIdentifier) {
    throw new SourceError('مصدر github-releases يحتاج bundleIdentifier صالحًا مثل com.example.app.');
  }
  const nameAr = typeof source.nameAr === 'string' && source.nameAr.trim() ? source.nameAr.trim() : source.name;
  if (!nameAr) {
    throw new SourceError('مصدر github-releases يحتاج nameAr (اسم التطبيق بالعربية).');
  }
  const patternText = source.assetPattern ?? '\\.ipa$';
  let assetPattern;
  try {
    assetPattern = new RegExp(patternText, 'i');
  } catch (error) {
    throw new SourceError(`نمط الأصول assetPattern غير صالح: ${error.message}`);
  }
  const limit = source.releases ?? 10;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new SourceError('عدد الإصدارات releases يجب أن يكون عددًا صحيحًا بين 1 و100.');
  }
  const apiBase = (source.apiBase ?? 'https://api.github.com').replace(/\/+$/, '');
  if (normalizeHttpsUrl(`${apiBase}/`) === null) {
    throw new SourceError('apiBase يجب أن يكون عنوان HTTPS صالحًا.');
  }
  const tokenEnv = source.tokenEnv ?? 'GITHUB_TOKEN';
  const token = context.env?.[tokenEnv];
  const headers = { 'x-github-api-version': '2022-11-28' };
  if (typeof token === 'string' && token.trim()) headers.authorization = `Bearer ${token.trim()}`;

  const releasesUrl = `${apiBase}/repos/${repo}/releases?per_page=${limit}`;
  let releases;
  try {
    releases = await fetchJson(releasesUrl, {
      fetchImpl: context.fetchImpl,
      headers,
      timeoutMs: source.timeoutMs ?? 20000,
      label: `GitHub API (${repo})`,
    });
  } catch (error) {
    if (error instanceof SourceError && error.status === 404) {
      throw new SourceError(
        `تعذّر العثور على مستودع GitHub «${repo}». تحقّق من الاسم وأن المستودع عام وليس خاصًا.`,
        { status: 404, cause: error },
      );
    }
    if (error instanceof SourceError && (error.status === 403 || error.status === 429)) {
      throw new SourceError(
        `${error.message} لطلب GitHub يمكنك ضبط المتغير ${tokenEnv} برمز وصول قراءة فقط.`,
        { status: error.status, cause: error },
      );
    }
    throw error;
  }
  if (!Array.isArray(releases)) {
    throw new SourceError('استجابة GitHub Releases ليست قائمة إصدارات متوقعة.');
  }

  const warnings = [];
  const rawVersions = [];
  for (const release of releases) {
    if (!release || typeof release !== 'object') continue;
    if (release.draft) continue;
    if (release.prerelease && source.includePrereleases !== true) continue;
    const version = extractVersion(release, source);
    if (!version) {
      warnings.push(
        `أُهمل الإصدار «${release.tag_name ?? release.name ?? 'بدون وسم'}» من ${repo}: تعذّر اشتقاق رقم إصدار صالح من الوسم.`,
      );
      continue;
    }
    const date = normalizeDate(release.published_at ?? release.created_at, null);
    if (!date) {
      warnings.push(`أُهمل الإصدار ${version} من ${repo}: تاريخ النشر غير صالح.`);
      continue;
    }
    const buildVersion = String(release.id ?? version);
    if (!VERSION_RE.test(buildVersion)) continue;
    const assets = Array.isArray(release.assets) ? release.assets : [];
    const matched = assets.filter(
      (asset) =>
        asset &&
        typeof asset.name === 'string' &&
        assetPattern.test(asset.name) &&
        !/\.sha256$/i.test(asset.name),
    );
    if (matched.length === 0) {
      warnings.push(`لم يحتوي الإصدار ${version} من ${repo} على أصول تطابق النمط «${patternText}».`);
      continue;
    }
    const template = source.changelogArTemplate ?? DEFAULT_CHANGELOG_TEMPLATE;
    for (const asset of matched) {
      const downloadURL = normalizeHttpsUrl(asset.browser_download_url);
      const size = normalizeSize(asset.size);
      if (!downloadURL || !size) {
        warnings.push(
          `أُهمل الأصل «${asset.name}» من الإصدار ${version}: رابط التنزيل أو الحجم غير صالح.`,
        );
        continue;
      }
      const rawSha = typeof asset.digest === 'string' ? normalizeSha256(asset.digest) : null;
      if (asset.digest && !rawSha) {
        warnings.push(`بصمة الأصل «${asset.name}» ليست SHA-256 صالحة؛ سيُترك الحقل فارغًا.`);
      }
      rawVersions.push({
        version,
        buildVersion,
        date,
        size,
        downloadURL,
        sha256: rawSha,
        localizedDescription: applyTemplate(template, {
          version,
          tag: release.tag_name ?? version,
          name: nameAr,
        }),
      });
    }
  }

  if (rawVersions.length === 0) {
    throw new SourceError(
      `لم يُعثر على ملفات IPA صالحة في إصدارات المستودع «${repo}» (النمط: ${patternText}). تحقّق من النمط ومن أن الإصدارات عامة.`,
    );
  }

  const owner = repo.split('/')[0];
  const subtitle = source.subtitleAr ?? `إصدارات ${nameAr} الرسمية من GitHub.`;
  const rawApp = {
    name: nameAr,
    nameEn: source.nameEn ?? nameAr,
    bundleIdentifier,
    developerName: source.developerNameAr ?? source.name ?? 'فريق التطوير',
    subtitle,
    localizedDescription: source.descriptionAr ?? subtitle,
    iconURL: source.iconURL ?? `https://github.com/${owner}.png?size=256`,
    tintColor: source.tintColor,
    category: source.category,
    tags: source.tags,
    versions: rawVersions,
    signingNotesAr: source.signingNotesAr,
  };
  const normalized = await normalizeFeed({ name: source.name, apps: [rawApp] }, context, {
    format: 'altstore',
  });
  warnings.push(...normalized.warnings);
  if (normalized.apps.length === 0) {
    throw new SourceError(
      `تعذّر توحيد إصدارات المستودع «${repo}». راجع التنبيهات لمعرفة الحقول الناقصة.`,
    );
  }
  return {
    apps: normalized.apps,
    warnings,
    detectedFormat: 'github-releases',
  };
}
