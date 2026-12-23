/**
 * دوال البحث والتصفية والترتيب — ES module خالٍ من DOM ليعمل في المتصفح
 * وفي اختبارات Node.js معًا.
 */

export const CATEGORY_LABELS = {
  developer: 'أدوات المطورين',
  entertainment: 'ترفيه',
  games: 'ألعاب',
  lifestyle: 'أسلوب حياة',
  other: 'أخرى',
  'photo-video': 'صور وفيديو',
  social: 'تواصل اجتماعي',
  utilities: 'أدوات مساعدة',
};

export const CATEGORY_ORDER = [
  'lifestyle',
  'utilities',
  'photo-video',
  'games',
  'social',
  'developer',
  'entertainment',
  'other',
];

export const SORT_OPTIONS = [
  { value: 'curated', label: 'الترتيب المختار' },
  { value: 'newest', label: 'الأحدث تحديثًا' },
  { value: 'name', label: 'الاسم أبجديًا' },
  { value: 'versions', label: 'الأكثر إصدارات' },
];

/**
 * يزيل التشكيل والتطويل ويوحّد الألف والياء والتاء المربوطة والهمزات
 * حتى يجد المستخدم «مرقاب» عند كتابة «مِرقاب» والعكس.
 */
export function normalizeArabic(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    .replace(/[\u0640]/g, '')
    .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
    .replace(/[\u0649\u0626]/g, '\u064A')
    .replace(/\u0629/g, '\u0647')
    .replace(/\u0624/g, '\u0648')
    .toLowerCase()
    .replace(/\u200c|\u200d|\u200e|\u200f/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(query) {
  const normalized = normalizeArabic(query);
  if (!normalized) return [];
  return [...new Set(normalized.split(' ').filter(Boolean))];
}

function categoryLabel(app, categoryLabels = CATEGORY_LABELS) {
  return categoryLabels[app.category] ?? app.category ?? '';
}

/**
 * يبني حقول البحث مع أوزانها. كل كلمة من الاستعلام يجب أن تظهر في حقل
 * واحد على الأقل، والمجموع يرتّب النتائج الأقرب أولًا.
 */
export function searchFields(app, categoryLabels = CATEGORY_LABELS) {
  return [
    { weight: 100, text: normalizeArabic(app.name) },
    { weight: 80, text: normalizeArabic(app.nameEn) },
    { weight: 65, text: normalizeArabic(app.developerName) },
    { weight: 58, text: normalizeArabic((app.tags ?? []).join(' ')) },
    { weight: 52, text: normalizeArabic(app.subtitle) },
    { weight: 36, text: normalizeArabic(categoryLabel(app, categoryLabels)) },
    { weight: 30, text: normalizeArabic(app.localizedDescription) },
    { weight: 24, text: normalizeArabic(app.bundleIdentifier) },
  ];
}

export function scoreApp(app, tokens, categoryLabels = CATEGORY_LABELS) {
  if (!Array.isArray(tokens) || tokens.length === 0) return 0;
  const fields = searchFields(app, categoryLabels);
  let total = 0;
  for (const token of tokens) {
    let best = 0;
    for (const field of fields) {
      if (!field.text) continue;
      if (field.text === token) {
        best = Math.max(best, field.weight + 40);
      } else if (field.text.startsWith(token)) {
        best = Math.max(best, field.weight + 20);
      } else if (field.text.includes(token)) {
        best = Math.max(best, field.weight);
      } else if (field.weight >= 52 && field.text.split(' ').some((word) => word.startsWith(token))) {
        best = Math.max(best, field.weight - 6);
      }
    }
    if (best === 0) return 0;
    total += best;
  }
  return total;
}

export function compareVersionsDesc(a, b) {
  return String(b ?? '').localeCompare(String(a ?? ''), 'en', { numeric: true, sensitivity: 'base' });
}

function compareDateDesc(a, b) {
  return String(b ?? '').localeCompare(String(a ?? ''));
}

/**
 * يطبّق البحث والتصفية والترتيب مع الحفاظ على ترتيب الكتالوج الأصلي عند
 * التعادل. لا يعدّل المصفوفة الأصلية.
 */
export function filterAndSortApps(apps, options = {}, categoryLabels = CATEGORY_LABELS) {
  const {
    query = '',
    category = 'all',
    featuredOnly = false,
    sort = 'curated',
    sortDirection = 'asc',
  } = options;
  const tokens = tokenize(query);
  const direction = sortDirection === 'desc' ? -1 : 1;

  const scored = [];
  (Array.isArray(apps) ? apps : []).forEach((app, index) => {
    if (!app || typeof app !== 'object') return;
    if (category !== 'all' && app.category !== category) return;
    if (featuredOnly && app.featured !== true) return;
    const score = tokens.length > 0 ? scoreApp(app, tokens, categoryLabels) : 0;
    if (tokens.length > 0 && score === 0) return;
    scored.push({ app, index, score });
  });

  scored.sort((a, b) => {
    if (tokens.length > 0 && b.score !== a.score) return b.score - a.score;
    let comparison = 0;
    if (sort === 'newest') {
      comparison =
        compareDateDesc(a.app.versionDate, b.app.versionDate) ||
        compareVersionsDesc(a.app.version, b.app.version);
    } else if (sort === 'name') {
      comparison = String(a.app.name ?? '').localeCompare(String(b.app.name ?? ''), 'ar');
    } else if (sort === 'versions') {
      comparison =
        (b.app.versions?.length ?? 0) - (a.app.versions?.length ?? 0) ||
        compareDateDesc(a.app.versionDate, b.app.versionDate);
    } else {
      // الترتيب المختار: المميزة أولًا ثم ترتيب الكتالوج.
      const featuredDiff = Number(Boolean(b.app.featured)) - Number(Boolean(a.app.featured));
      comparison = featuredDiff;
    }
    if (comparison !== 0) return comparison * (sort === 'curated' && tokens.length === 0 ? 1 : direction);
    return a.index - b.index;
  });

  return scored.map((entry) => entry.app);
}

/**
 * يعيد قائمة التصنيفات الموجودة فعلًا في الكتالوج بترتيب ثابت مع عددها.
 */
export function getCategoryCounts(apps, categoryLabels = CATEGORY_LABELS) {
  const counts = new Map();
  for (const app of Array.isArray(apps) ? apps : []) {
    const key = app?.category ?? 'other';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const ordered = [];
  for (const key of CATEGORY_ORDER) {
    if (counts.has(key)) {
      ordered.push({ key, label: categoryLabels[key] ?? key, count: counts.get(key) });
    }
  }
  for (const [key, count] of counts) {
    if (!CATEGORY_ORDER.includes(key)) {
      ordered.push({ key, label: categoryLabels[key] ?? key, count });
    }
  }
  return ordered;
}

/**
 * تنسيق الحجم بالعربية مع أرقام لاتينية لسهولة القراءة بجانب أرقام الإصدارات.
 */
/**
 * صيغ العد العربية: مفرد، مثنى، جمع قلة (3–10)، تمييز مفرد منصوب (11+).
 * مثال: arabicCount(3, { one:'إصدار واحد', two:'إصداران', few:'{n} إصدارات', many:'{n} إصدارًا' })
 */
export function arabicCount(count, forms) {
  const n = Math.max(0, Math.trunc(Number(count) || 0));
  if (n === 0) return forms.zero ?? forms.many.replace('{n}', String(n));
  if (n === 1) return forms.one;
  if (n === 2) return forms.two;
  if (n >= 3 && n <= 10) return forms.few.replace('{n}', String(n));
  return forms.many.replace('{n}', String(n));
}

export function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return 'غير محدد';
  const units = ['بايت', 'كيلوبايت', 'ميجابايت', 'جيجابايت'];
  let size = value;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  const formatter = new Intl.NumberFormat('ar-u-nu-latn', {
    maximumFractionDigits: unit === 0 ? 0 : 1,
  });
  return `${formatter.format(size)} ${units[unit]}`;
}

export function formatArabicDate(value, options = {}) {
  const raw = String(value ?? '').trim();
  if (!raw) return 'غير محدد';
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(raw);
  const date = new Date(dateOnly ? `${raw}T00:00:00Z` : raw);
  if (Number.isNaN(date.getTime())) return raw;
  try {
    return new Intl.DateTimeFormat('ar-u-nu-latn', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      ...(dateOnly ? { timeZone: 'UTC' } : {}),
      ...options,
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}
