import { clear, h, icon } from './dom.js';
import {
  CATEGORY_LABELS,
  arabicCount,
  filterAndSortApps,
  formatArabicDate,
  getCategoryCounts,
} from './search.js';
import {
  altstoreSourceLink,
  featherSourceLink,
  resolveFeedUrls,
  sidestoreSourceLink,
} from './links.js';
import {
  buildDialogContent,
  createAppCard,
  createDeviceTile,
  createFeaturedCard,
  createFeedCard,
} from './views.js';
import { renderQrSvg } from './qr.js';

const CATALOG_PATHS = {
  master: '../catalog/loda-master.json',
  altstore: '../catalog/loda-altstore.json',
  feather: '../catalog/loda-feather-esign.json',
};

const STORAGE = {
  theme: 'loda.theme',
  checklist: 'loda.signingChecklist.v1',
};

const APP_FORMS = {
  one: 'تطبيق واحد',
  two: 'تطبيقان',
  few: '{n} تطبيقات',
  many: '{n} تطبيقًا',
};

const QR_LABELS = {
  altstore: 'رمز QR لمغذّى AltStore وSideStore',
  feather: 'رمز QR لمغذّى Feather وESign',
  master: 'رمز QR للكتالوج الرئيسي',
};

const state = {
  status: 'loading',
  master: null,
  altstore: null,
  feather: null,
  feedUrls: {},
  filters: { query: '', category: 'all', featuredOnly: false, sort: 'curated' },
  lastTrigger: null,
};

const els = {};

function cacheElements() {
  const ids = [
    'site-header',
    'site-nav',
    'nav-toggle',
    'theme-toggle',
    'hero-tagline',
    'hero-desc',
    'hero-target',
    'sample-notice',
    'sample-notice-title',
    'disclaimer-text',
    'device-grid',
    'result-count',
    'featured-block',
    'featured-grid',
    'app-search',
    'search-clear',
    'app-sort',
    'featured-toggle',
    'category-chips',
    'apps-loading',
    'apps-error',
    'apps-error-text',
    'apps-retry',
    'apps-empty',
    'reset-filters',
    'apps-grid',
    'app-dialog',
    'dialog-body',
    'dialog-close',
    'feeds-grid',
    'feeds-status',
    'feeds-warning',
    'feeds-warning-text',
    'checklist-root',
    'checklist-status',
    'checklist-progress',
    'checklist-count',
    'checklist-reset',
    'cert-notice',
    'footer-year',
    'footer-source-policy',
    'toast',
  ];
  for (const id of ids) {
    const key = id.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    els[key] = document.getElementById(id);
  }
}

/* ------------------------------------------------------------------ */
/* التنبيهات والنسخ والحافظة                                           */
/* ------------------------------------------------------------------ */

let toastTimer = 0;
function showToast(message, { error = false } = {}) {
  if (!els.toast) return;
  els.toast.textContent = message;
  els.toast.classList.toggle('is-error', error);
  els.toast.classList.add('is-visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => els.toast.classList.remove('is-visible'), 2600);
}

async function copyText(text) {
  if (typeof text !== 'string' || text === '') return false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* ننتقل إلى البديل اليدوي أدناه */
  }
  try {
    const proxy = document.createElement('textarea');
    proxy.value = text;
    proxy.setAttribute('readonly', '');
    proxy.setAttribute('aria-hidden', 'true');
    proxy.className = 'clipboard-proxy';
    document.body.append(proxy);
    proxy.select();
    proxy.setSelectionRange(0, proxy.value.length);
    const ok = document.execCommand('copy');
    proxy.remove();
    return ok;
  } catch {
    return false;
  }
}

const copyResetTimers = new WeakMap();

function markCopied(button) {
  const label = button.querySelector('[data-copy-label]');
  if (!label) return;
  if (!button.dataset.originalLabel) button.dataset.originalLabel = label.textContent;
  label.textContent = 'تم النسخ';
  button.classList.add('is-copied');
  window.clearTimeout(copyResetTimers.get(button));
  copyResetTimers.set(
    button,
    window.setTimeout(() => {
      label.textContent = button.dataset.originalLabel || 'نسخ';
      button.classList.remove('is-copied');
    }, 1900),
  );
}

function bindCopyButtons() {
  document.addEventListener('click', async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const button = target?.closest('[data-copy]');
    if (!button || button.disabled) return;
    const value = button.getAttribute('data-copy');
    const ok = await copyText(value);
    if (ok) {
      showToast('تم النسخ إلى الحافظة');
      markCopied(button);
    } else {
      showToast('تعذّر النسخ التلقائي؛ حدّد الرابط وانسخه يدويًا.', { error: true });
    }
  });
}

/* ------------------------------------------------------------------ */
/* المظهر                                                              */
/* ------------------------------------------------------------------ */

function setTheme(theme, { persist = true } = {}) {
  const next = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  const label = next === 'dark' ? 'تبديل إلى الوضع الفاتح' : 'تبديل إلى الوضع الداكن';
  els.themeToggle.setAttribute('aria-label', label);
  els.themeToggle.setAttribute('title', label);
  if (persist) {
    try {
      window.localStorage.setItem(STORAGE.theme, next);
    } catch {
      /* التخزين المحلي غير متاح */
    }
  }
}

function initTheme() {
  const current = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  setTheme(current, { persist: false });
  els.themeToggle.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    setTheme(next);
  });
}

/* ------------------------------------------------------------------ */
/* قائمة التنقل للجوال                                                 */
/* ------------------------------------------------------------------ */

function closeNav() {
  els.siteHeader.classList.remove('nav-open');
  els.navToggle.setAttribute('aria-expanded', 'false');
  els.navToggle.setAttribute('aria-label', 'فتح قائمة التنقل');
}

function initNav() {
  els.navToggle.addEventListener('click', () => {
    const open = els.siteHeader.classList.toggle('nav-open');
    els.navToggle.setAttribute('aria-expanded', String(open));
    els.navToggle.setAttribute('aria-label', open ? 'إغلاق قائمة التنقل' : 'فتح قائمة التنقل');
  });
  els.siteNav.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('a')) closeNav();
  });
  document.addEventListener('click', (event) => {
    if (!els.siteHeader.classList.contains('nav-open')) return;
    if (event.target instanceof Node && !els.siteHeader.contains(event.target)) closeNav();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeNav();
  });
}

function initScrollSpy() {
  if (!('IntersectionObserver' in window)) return;
  const links = [...els.siteNav.querySelectorAll('a[href^="#"]')];
  const sections = links
    .map((link) => document.querySelector(link.getAttribute('href')))
    .filter(Boolean);
  const setActive = (id) => {
    for (const link of links) link.classList.toggle('is-active', link.getAttribute('href') === `#${id}`);
  };
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) setActive(entry.target.id);
      }
    },
    { rootMargin: '-42% 0px -52% 0px', threshold: 0 },
  );
  for (const section of sections) observer.observe(section);
}

/* ------------------------------------------------------------------ */
/* قائمة التوقيع المحلية                                               */
/* ------------------------------------------------------------------ */

const checklistInputs = [];

function readChecklist() {
  try {
    const raw = window.localStorage.getItem(STORAGE.checklist);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((value) => typeof value === 'string') : []);
  } catch {
    return new Set();
  }
}

function updateChecklist({ persist = false } = {}) {
  const checked = checklistInputs.filter((input) => input.checked).map((input) => input.value);
  if (persist) {
    try {
      window.localStorage.setItem(STORAGE.checklist, JSON.stringify(checked));
    } catch {
      /* نتجاهل تعذّر الحفظ: القائمة تبقى صالحة داخل الجلسة */
    }
  }
  const total = checklistInputs.length;
  const count = checked.length;
  els.checklistProgress.max = total;
  els.checklistProgress.value = count;
  els.checklistProgress.textContent = `${count} من ${total}`;
  els.checklistCount.textContent = `${count} من ${total}`;
  els.checklistReset.disabled = count === 0;
  els.checklistRoot.classList.toggle('is-complete', total > 0 && count === total);
  if (count === 0) {
    els.checklistStatus.textContent = 'ابدأ من أول خطوة: الترخيص والمصدر.';
  } else if (count === total) {
    els.checklistStatus.textContent = 'أنجزت القائمة كاملة — بالتوفيق في التثبيت.';
  } else {
    els.checklistStatus.textContent = `أنجزت ${arabicCount(count, {
      one: 'خطوة واحدة',
      two: 'خطوتين',
      few: '{n} خطوات',
      many: '{n} خطوة',
    })} من أصل ${total}. تابع بهدوء.`;
  }
}

function initChecklist() {
  checklistInputs.push(...document.querySelectorAll('input[name="signing-check"]'));
  const saved = readChecklist();
  for (const input of checklistInputs) {
    input.checked = saved.has(input.value);
    input.addEventListener('change', () => updateChecklist({ persist: true }));
  }
  els.checklistReset.addEventListener('click', () => {
    for (const input of checklistInputs) input.checked = false;
    updateChecklist({ persist: true });
    showToast('أُعيد ضبط قائمة التجهيز');
  });
  updateChecklist();
}

/* ------------------------------------------------------------------ */
/* جلب الكتالوج                                                        */
/* ------------------------------------------------------------------ */

async function fetchJson(path) {
  const label = path.replace('../', '');
  let response;
  try {
    response = await fetch(path, { cache: 'no-store', headers: { accept: 'application/json' } });
  } catch (error) {
    throw new Error(`تعذّر الاتصال بالملف ${label} (${error?.message || 'خطأ شبكة'}).`);
  }
  if (!response.ok) throw new Error(`أعاد الخادم HTTP ${response.status} عند طلب ${label}.`);
  try {
    return await response.json();
  } catch {
    throw new Error(`الملف ${label} ليس JSON صالحًا. أعد بناء المغذيات عبر npm run build.`);
  }
}

function validatePayloads(master, altstore, feather) {
  if (!master || typeof master !== 'object' || !master.meta || !Array.isArray(master.apps)) {
    throw new Error('صيغة الكتالوج الرئيسي غير صالحة: meta أو apps مفقود. أعد البناء عبر npm run build.');
  }
  if (!altstore || typeof altstore !== 'object' || !Array.isArray(altstore.apps)) {
    throw new Error('صيغة مغذّى AltStore/SideStore غير صالحة.');
  }
  if (
    !feather ||
    typeof feather !== 'object' ||
    feather.format !== 'loda-feather-esign' ||
    !Array.isArray(feather.apps)
  ) {
    throw new Error('صيغة مغذّى Feather/ESign غير صالحة.');
  }
}

function setLoadingState() {
  state.status = 'loading';
  els.appsLoading.hidden = false;
  els.appsError.hidden = true;
  els.appsEmpty.hidden = true;
  els.appsGrid.hidden = true;
  els.featuredBlock.hidden = true;
  els.resultCount.textContent = 'جارٍ تحميل الكتالوج…';
  els.feedsStatus.hidden = false;
  els.feedsStatus.textContent = 'جارٍ تحميل روابط المغذيات…';
  els.feedsWarning.hidden = true;
}

function showCatalogError(error) {
  state.status = 'error';
  els.appsLoading.hidden = true;
  els.appsEmpty.hidden = true;
  els.appsGrid.hidden = true;
  els.featuredBlock.hidden = true;
  els.appsError.hidden = false;
  els.resultCount.textContent = 'تعذّر تحميل الكتالوج';
  let message = error?.message || 'خطأ غير معروف أثناء تحميل المغذيات.';
  if (window.location.protocol === 'file:') {
    message +=
      ' يبدو أنك فتحت الصفحة عبر file://، والمتصفح يمنع قراءة ملفات JSON المحلية بهذه الطريقة. شغّل npm run serve ثم افتح http://localhost:4173/web/.';
  }
  els.appsErrorText.textContent = message;
  els.feedsStatus.hidden = false;
  els.feedsStatus.textContent = 'تعذّر تحميل المغذيات؛ أصلح المشكلة ثم أعد تحميل الصفحة.';
  els.feedsWarning.hidden = true;
  clear(els.feedsGrid);
}

async function loadCatalog() {
  setLoadingState();
  try {
    const [master, altstore, feather] = await Promise.all([
      fetchJson(CATALOG_PATHS.master),
      fetchJson(CATALOG_PATHS.altstore),
      fetchJson(CATALOG_PATHS.feather),
    ]);
    validatePayloads(master, altstore, feather);
    state.master = master;
    state.altstore = altstore;
    state.feather = feather;
    renderAll();
    state.status = 'ready';
  } catch (error) {
    showCatalogError(error);
  }
}

/* ------------------------------------------------------------------ */
/* عرض الكتالوج                                                        */
/* ------------------------------------------------------------------ */

function applyMeta() {
  const { meta, apps } = state.master;
  els.heroTagline.textContent = meta.subtitle;
  els.heroDesc.textContent = meta.description;
  els.heroTarget.textContent = `${meta.targetDevice.model} · iOS ${meta.targetDevice.ios}`;
  els.disclaimerText.textContent = meta.disclaimerAr;
  const hasSamples = apps.some((app) => app.isSample === true);
  els.sampleNoticeTitle.textContent = hasSamples
    ? 'بيانات تجريبية — ليست تطبيقات حقيقية'
    : 'تنبيه المصادر والتوقيع';
  els.certNotice.textContent = meta.certificateNoticeAr;
  els.footerSourcePolicy.textContent = meta.sourcePolicyAr;
  els.footerYear.textContent = String(new Date().getFullYear());
}

function renderStats() {
  const { meta, apps } = state.master;
  const versions = apps.reduce((sum, app) => sum + (app.versions?.length ?? 0), 0);
  const categories = new Set(apps.map((app) => app.category)).size;
  const updated = formatArabicDate(meta.updatedAt);
  const stats = { apps: String(apps.length), versions: String(versions), categories: String(categories) };
  for (const node of document.querySelectorAll('[data-stat]')) {
    const key = node.getAttribute('data-stat');
    if (key === 'updated') {
      node.textContent = updated;
      node.setAttribute('title', meta.updatedAt);
    } else if (key in stats) {
      node.textContent = stats[key];
    }
  }
}

function renderDeviceMock() {
  clear(els.deviceGrid);
  const apps = [...state.master.apps];
  const featured = apps.filter((app) => app.featured);
  const ordered = [...featured, ...apps.filter((app) => !app.featured)].slice(0, 6);
  for (const app of ordered) els.deviceGrid.append(createDeviceTile(app));
}

function renderFeatured() {
  const featured = state.master.apps.filter((app) => app.featured);
  clear(els.featuredGrid);
  els.featuredBlock.hidden = featured.length === 0;
  for (const app of featured) els.featuredGrid.append(createFeaturedCard(app));
}

function renderCategoryChips() {
  const counts = getCategoryCounts(state.master.apps, CATEGORY_LABELS);
  clear(els.categoryChips);
  const chip = (key, label, count) =>
    h(
      'button',
      {
        class: 'cat-chip',
        attrs: {
          type: 'button',
          'data-category': key,
          'aria-pressed': String(state.filters.category === key),
        },
      },
      [label, h('span', { class: 'count', text: String(count) })],
    );
  els.categoryChips.append(chip('all', 'الكل', state.master.apps.length));
  for (const entry of counts) {
    els.categoryChips.append(chip(entry.key, entry.label, entry.count));
  }
}

function syncCategoryChips() {
  for (const chip of els.categoryChips.querySelectorAll('button[data-category]')) {
    chip.setAttribute('aria-pressed', String(chip.dataset.category === state.filters.category));
  }
}

function syncControls() {
  els.appSearch.value = state.filters.query;
  els.searchClear.hidden = state.filters.query.length === 0;
  els.appSort.value = state.filters.sort;
  els.featuredToggle.setAttribute('aria-pressed', String(state.filters.featuredOnly));
}

function renderApps() {
  if (!state.master) return;
  const total = state.master.apps.length;
  const filtered = filterAndSortApps(state.master.apps, state.filters, CATEGORY_LABELS);
  const isFiltered =
    state.filters.query.trim() !== '' ||
    state.filters.category !== 'all' ||
    state.filters.featuredOnly;

  clear(els.appsGrid);
  const fragment = document.createDocumentFragment();
  for (const app of filtered) fragment.append(createAppCard(app));
  els.appsGrid.append(fragment);

  els.appsLoading.hidden = true;
  els.appsError.hidden = true;
  const empty = filtered.length === 0;
  els.appsEmpty.hidden = !empty;
  els.appsGrid.hidden = empty;

  if (empty) els.resultCount.textContent = 'لا نتائج مطابقة';
  else if (isFiltered) els.resultCount.textContent = `${arabicCount(filtered.length, APP_FORMS)} من أصل ${total}`;
  else els.resultCount.textContent = `${arabicCount(total, APP_FORMS)} في الكتالوج`;
}

function resetFilters() {
  state.filters = { query: '', category: 'all', featuredOnly: false, sort: 'curated' };
  syncControls();
  syncCategoryChips();
  renderApps();
  els.appSearch.focus({ preventScroll: true });
}

function bindCatalogControls() {
  els.appSearch.addEventListener('input', () => {
    state.filters.query = els.appSearch.value;
    els.searchClear.hidden = els.appSearch.value.length === 0;
    renderApps();
  });
  els.searchClear.addEventListener('click', () => {
    state.filters.query = '';
    syncControls();
    renderApps();
    els.appSearch.focus({ preventScroll: true });
  });
  els.appSort.addEventListener('change', () => {
    state.filters.sort = els.appSort.value;
    renderApps();
  });
  els.featuredToggle.addEventListener('click', () => {
    state.filters.featuredOnly = !state.filters.featuredOnly;
    els.featuredToggle.setAttribute('aria-pressed', String(state.filters.featuredOnly));
    renderApps();
  });
  els.categoryChips.addEventListener('click', (event) => {
    const chip = event.target instanceof Element ? event.target.closest('button[data-category]') : null;
    if (!chip) return;
    state.filters.category = chip.dataset.category || 'all';
    syncCategoryChips();
    renderApps();
  });
  els.resetFilters.addEventListener('click', resetFilters);
  els.appsRetry.addEventListener('click', () => {
    loadCatalog();
  });
}

/* ------------------------------------------------------------------ */
/* بطاقات المغذيات و QR والروابط المباشرة                              */
/* ------------------------------------------------------------------ */

function getDeclaredFeedUrls() {
  const base = String(state.master?.meta?.baseUrl ?? '').replace(/\/+$/, '');
  return {
    master: base ? `${base}/catalog/loda-master.json` : null,
    altstore: state.altstore?.sourceURL ?? null,
    feather: state.feather?.sourceURL ?? null,
  };
}

function feedDefinitions(urls) {
  const has = (key) => typeof urls[key] === 'string' && urls[key].length > 0;
  const altstoreUrl = has('altstore') ? urls.altstore : null;
  const featherUrl = has('feather') ? urls.feather : null;
  return [
    {
      id: 'altstore',
      title: 'مغذّى AltStore و SideStore',
      iconName: 'download',
      badges: [
        { text: 'الأكثر استخدامًا', className: 'badge-warm' },
        { text: 'استيراد مباشر', className: 'badge-soft' },
      ],
      formatFile: 'loda-altstore.json',
      description:
        'رابط مصدر جاهز للإضافة في AltStore أو SideStore. يجمع الحقول الحديثة versions[] والحقول القديمة معًا، دون marketplaceID، وبصلاحيات فارغة افتراضيًا.',
      url: altstoreUrl,
      deepLinks: altstoreUrl
        ? [
            { label: 'إضافة إلى AltStore', href: altstoreSourceLink(altstoreUrl), className: 'btn-primary' },
            { label: 'إضافة إلى SideStore', href: sidestoreSourceLink(altstoreUrl), className: 'btn-ghost' },
          ]
        : [],
      hintText:
        'إن لم يفتح التطبيق تلقائيًا، فانسخ رابط المغذيات وأضفه يدويًا من شاشة «My Apps» ← زر «+» ← «Add Source». يعمل الفتح المباشر عندما يكون الرابط عامًا ومتاحًا على HTTPS.',
      note:
        'يشترط AltStore وSideStore أن تكون روابط المغذيات والأيقونات والتنزيل على HTTPS. حقل marketplaceID محذوف عمدًا لتجنّب رفض المصادر من أدوات مثل SideStore.',
    },
    {
      id: 'feather',
      title: 'مغذّى Feather و ESign',
      iconName: 'layers',
      badges: [
        { text: 'صيغة لودا الموحّدة', className: 'badge-mint' },
        { text: 'استيراد يدوي', className: 'badge-soft' },
      ],
      formatFile: 'loda-feather-esign.json',
      description:
        'صيغة لودا المهيكلة loda-feather-esign بحقول عربية لسجل التغييرات وملاحظات التوقيع، جاهزة للاستيراد أو الربط بأداة Feather/ESign أو بأداتك الخاصة.',
      url: featherUrl,
      deepLinks: featherUrl
        ? [{ label: 'فتح في Feather', href: featherSourceLink(featherUrl), className: 'btn-ghost' }]
        : [],
      hintText:
        'إن لم يفتح Feather تلقائيًا، فانسخ رابط المغذيات وأضفه يدويًا داخل التطبيق. لا يوجد مخطط روابط موثّق لـ ESign، لذا استخدم النسخ أو رمز QR معه.',
      note:
        'تختلف طريقة الاستيراد في Feather وESign حسب إصدار الأداة. الصيغة هنا موثّقة بالكامل في README مع مثال كامل في catalog/loda-feather-esign.json.',
    },
    {
      id: 'master',
      title: 'الكتالوج الرئيسي (Master)',
      iconName: 'code',
      badges: [
        { text: 'المصدر الأساسي', className: 'badge-mint' },
        { text: 'لأدواتك الخاصة', className: 'badge-soft' },
      ],
      formatFile: 'loda-master.json',
      description:
        'ملف JSON كامل يحتوي التعريف بالمتجر وبيانات كل التطبيقات وسجل إصداراتها. تُبنى منه الصيغتان الأخريان، وهو مناسب للأدوات المخصصة وسكربتات التحقق.',
      url: has('master') ? urls.master : null,
      deepLinks: [],
      hintText: '',
      note:
        'عدّل loda-master.json أو ملفات المصادر ثم أعد تشغيل npm run aggregate لتوليد المغذيات الثلاثة والتحقق منها آليًا.',
    },
  ];
}

function renderFeeds() {
  const declared = getDeclaredFeedUrls();
  const resolved = resolveFeedUrls({ pageUrl: window.location.href, declared });
  state.feedUrls = resolved.urls;

  let warning = resolved.warning;
  if (!warning && resolved.mode === 'public') {
    try {
      const builtHost = new URL(state.altstore.sourceURL).host;
      if (builtHost !== window.location.host) {
        const pageBase = new URL('../', window.location.href).toString().replace(/\/+$/, '');
        warning = `المغذيات المبنية تشير إلى العنوان ${builtHost} بينما تعرض الصفحة من ${window.location.host}. أعد توليد المغذيات بالأساس الصحيح: LODA_BASE_URL=${pageBase} npm run build ثم أعد النشر.`;
      }
    } catch {
      /* نتجاهل فشل المقارنة */
    }
  }

  clear(els.feedsGrid);
  const fragment = document.createDocumentFragment();
  for (const def of feedDefinitions(resolved.urls)) fragment.append(createFeedCard(def));
  els.feedsGrid.append(fragment);
  els.feedsStatus.hidden = true;
  els.feedsWarning.hidden = !warning;
  els.feedsWarningText.textContent = warning ?? '';
}

function showDeeplinkHint(feedId) {
  const hint = document.getElementById(`hint-${feedId}`);
  if (hint) hint.hidden = false;
}

function toggleQr(button) {
  const feedId = button.dataset.qrToggle;
  const panel = document.getElementById(`qr-${feedId}`);
  const url = state.feedUrls?.[feedId];
  if (!panel || !url) return;
  const labelSpan = button.querySelector('[data-qr-label]');
  const isOpen = button.getAttribute('aria-expanded') === 'true';

  if (isOpen) {
    button.setAttribute('aria-expanded', 'false');
    if (labelSpan) labelSpan.textContent = 'عرض رمز QR';
    panel.hidden = true;
    return;
  }

  if (panel.childElementCount === 0) {
    let svg;
    try {
      svg = renderQrSvg(url, { label: QR_LABELS[feedId] ?? 'رمز QR لرابط المغذى' });
    } catch {
      showToast('تعذّر توليد رمز QR لهذا الرابط.', { error: true });
      return;
    }
    panel.append(
      svg,
      h('div', { class: 'qr-caption' }, [
        h('strong', { text: 'امسح الرمز بكاميرا الهاتف' }),
        h('span', {
          text: 'يفتح الرابط صفحة المغذى أو يضيفه في أدواتك حسب التطبيق. تأكد أن الرابط عام على HTTPS.',
        }),
        h('code', { class: 'qr-url', text: url, attrs: { dir: 'ltr' } }),
      ]),
    );
  }

  panel.hidden = false;
  button.setAttribute('aria-expanded', 'true');
  if (labelSpan) labelSpan.textContent = 'إخفاء رمز QR';
}

function bindFeeds() {
  els.feedsGrid.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const qrButton = target.closest('[data-qr-toggle]');
    if (qrButton) {
      toggleQr(qrButton);
      return;
    }
    const deepLink = target.closest('[data-deeplink]');
    if (deepLink) showDeeplinkHint(deepLink.dataset.deeplink);
  });
}

/* ------------------------------------------------------------------ */
/* نافذة تفاصيل التطبيق                                                */
/* ------------------------------------------------------------------ */

function handleDialogClosed() {
  document.documentElement.classList.remove('dialog-open');
  clear(els.dialogBody);
  const trigger = state.lastTrigger;
  state.lastTrigger = null;
  if (trigger && trigger.isConnected && typeof trigger.focus === 'function') {
    trigger.focus({ preventScroll: true });
  }
}

function closeDialog() {
  if (els.appDialog.open) {
    els.appDialog.close();
  } else {
    els.appDialog.removeAttribute('open');
    handleDialogClosed();
  }
}

function openApp(slug, trigger) {
  if (!state.master) return;
  const app = state.master.apps.find((entry) => entry.slug === slug);
  if (!app) return;
  state.lastTrigger = trigger ?? null;
  clear(els.dialogBody);
  els.dialogBody.append(buildDialogContent(app, state.master.meta));
  els.dialogBody.scrollTop = 0;
  if (typeof els.appDialog.showModal === 'function') {
    if (!els.appDialog.open) els.appDialog.showModal();
  } else {
    els.appDialog.setAttribute('open', '');
  }
  document.documentElement.classList.add('dialog-open');
  els.dialogClose.focus({ preventScroll: true });
}

function openTriggerFromEvent(event) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return null;
  const grid = target.closest('#apps-grid, #featured-grid');
  if (!grid) return null;
  const explicit = target.closest('[data-open-app]');
  if (explicit) return explicit;
  if (target.closest('a, input, select, textarea')) return null;
  if ((window.getSelection()?.toString() ?? '').trim() !== '') return null;
  const card = target.closest('.app-card, .featured-card');
  if (!card) return null;
  return card.querySelector('[data-open-app]');
}

function bindDialog() {
  const handleGridClick = (event) => {
    const trigger = openTriggerFromEvent(event);
    if (trigger) openApp(trigger.dataset.openApp, trigger);
  };
  els.appsGrid.addEventListener('click', handleGridClick);
  els.featuredGrid.addEventListener('click', handleGridClick);

  els.dialogClose.addEventListener('click', closeDialog);
  els.appDialog.addEventListener('click', (event) => {
    if (event.target === els.appDialog) closeDialog();
  });
  els.appDialog.addEventListener('close', handleDialogClosed);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && els.appDialog.open) closeDialog();
  });
}

/* ------------------------------------------------------------------ */
/* الإقلاع                                                             */
/* ------------------------------------------------------------------ */

function renderAll() {
  applyMeta();
  renderStats();
  renderDeviceMock();
  renderFeatured();
  renderCategoryChips();
  syncControls();
  renderApps();
  renderFeeds();
}

function init() {
  cacheElements();
  initTheme();
  initNav();
  initChecklist();
  bindCopyButtons();
  bindCatalogControls();
  bindFeeds();
  bindDialog();
  initScrollSpy();
  syncControls();
  loadCatalog();
}

init();
