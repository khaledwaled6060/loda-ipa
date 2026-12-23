/**
 * بناء روابط المغذيات وروابط الفتح المباشر في أدوات التثبيت الجانبي.
 * دوال خالصة (بلا DOM) لتُختبر بسهولة في Node.js.
 */

export const CATALOG_FILES = {
  master: 'loda-master.json',
  altstore: 'loda-altstore.json',
  feather: 'loda-feather-esign.json',
};

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]']);
const RESERVED_SUFFIXES = ['.localhost', '.local', '.invalid', '.example', '.test'];

export function isLocalOrReservedHost(hostname) {
  const host = String(hostname ?? '').toLowerCase();
  if (!host) return true;
  if (LOCAL_HOSTNAMES.has(host)) return true;
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) return true;
  return RESERVED_SUFFIXES.some((suffix) => host.endsWith(suffix)) || host === 'example.com' || host === 'example.org' || host === 'example.net';
}

export function isHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** AltStore: altstore://source?url=<encoded> */
export function altstoreSourceLink(feedUrl) {
  return `altstore://source?url=${encodeURIComponent(feedUrl)}`;
}

/** SideStore: sidestore://source?url=<encoded> */
export function sidestoreSourceLink(feedUrl) {
  return `sidestore://source?url=${encodeURIComponent(feedUrl)}`;
}

/**
 * Feather: feather://source/<url> حسب توثيق Feather.
 * لا يوجد مخطط روابط موثّق لـ ESign، لذلك لا نخترع واحدًا ونعتمد النسخ و QR.
 */
export function featherSourceLink(feedUrl) {
  return `feather://source/${feedUrl}`;
}

/**
 * يحدّد روابط المغذيات التي ستُعرض للمستخدم:
 * - على نطاق HTTPS عام: تُشتق الروابط من موقع الصفحة الحالية (المجلد ../catalog/).
 * - في المعاينة المحلية: تُستخدم الروابط المعلنة داخل الملفات (sourceURL) مع تنبيه.
 */
export function resolveFeedUrls({ pageUrl, declared = {} } = {}) {
  let page;
  try {
    page = new URL(pageUrl);
  } catch {
    page = null;
  }
  const pageIsPublicHttps =
    page && page.protocol === 'https:' && !isLocalOrReservedHost(page.hostname);

  if (pageIsPublicHttps) {
    const urls = {};
    for (const [key, file] of Object.entries(CATALOG_FILES)) {
      urls[key] = new URL(`../catalog/${file}`, page).toString();
    }
    return { mode: 'public', urls, warning: null, pageIsPublicHttps: true };
  }

  const cleanDeclared = {};
  for (const key of Object.keys(CATALOG_FILES)) {
    const value = typeof declared[key] === 'string' ? declared[key].trim() : '';
    cleanDeclared[key] = isHttpsUrl(value) ? value : null;
  }

  if (page && (page.protocol === 'http:' || page.protocol === 'https:') && Object.values(cleanDeclared).some(Boolean)) {
    const declaredHosts = Object.values(cleanDeclared)
      .filter(Boolean)
      .map((value) => new URL(value).hostname);
    const allReservedOrLocal = declaredHosts.every((host) => isLocalOrReservedHost(host));
    const sampleHost = declaredHosts.find((host) => isLocalOrReservedHost(host)) ?? declaredHosts[0];
    const warning = allReservedOrLocal
      ? `أنت تعاين المتجر محليًا. الروابط المعروضة هي عناوين النشر المعلنة في الكتالوج (${sampleHost}) وليست روابط محلية عامة، ولن تعمل على iPhone قبل النشر على HTTPS وإعادة البناء بعنوانك الصحيح (LODA_BASE_URL أو meta.baseUrl).`
      : `أنت تعاين الصفحة محليًا. الروابط المعروضة مأخوذة من الكتالوج المنشور (${sampleHost})؛ تأكد من نشر النسخة المحدّثة من الملفات على العنوان نفسه.`;
    return { mode: 'declared', urls: cleanDeclared, warning, pageIsPublicHttps: false };
  }

  // لا يمكن اشتقاق روابط عامة (ملف محلي أو بيانات ناقصة): أعد null مع تنبيه واضح.
  return {
    mode: 'unavailable',
    urls: cleanDeclared,
    warning:
      'تعذّر تحديد روابط المغذيات: الصفحة ليست على خادم HTTPS عام والكتالوج لا يحتوي عناوين نشر صالحة. شغّل المتجر عبر npm run serve ثم انشره على HTTPS.',
    pageIsPublicHttps: false,
  };
}
