import { FALLBACK_ICON, appIcon, h, icon } from './dom.js';
import {
  CATEGORY_LABELS,
  arabicCount,
  formatArabicDate,
  formatBytes,
} from './search.js';

/** يحوّل مسارًا نسبيًا من جذر المشروع (catalog/…) إلى مسار صالح من /web/. */
export function toWebAsset(relativePath) {
  if (typeof relativePath !== 'string') return FALLBACK_ICON;
  const cleaned = relativePath.trim().replace(/^\.?\//, '');
  if (!cleaned || cleaned.includes('..') || cleaned.includes(':') || cleaned.startsWith('//')) {
    return FALLBACK_ICON;
  }
  return `../${cleaned}`;
}

export function categoryLabel(app) {
  return CATEGORY_LABELS[app.category] ?? 'أخرى';
}

export function compatibilityText(app) {
  const min = app.minOSVersion;
  const max = app.maxOSVersion;
  if (min && max) return min === max ? `iOS ${min}` : `iOS ${min} – ${max}`;
  if (min) return `iOS ${min} فأحدث`;
  if (max) return `حتى iOS ${max}`;
  return 'غير محددة';
}

function categoryBadge(app) {
  return h('span', { class: 'cat-badge', text: categoryLabel(app) });
}

export function createTagRow(tags, { max = 4 } = {}) {
  const list = Array.isArray(tags) ? tags.filter((tag) => typeof tag === 'string' && tag.trim()) : [];
  if (list.length === 0) return null;
  const visible = list.slice(0, max);
  const extra = list.length - visible.length;
  return h(
    'div',
    { class: 'tag-row' },
    visible.map((tag) => h('span', { class: 'tag', text: tag })).concat(
      extra > 0 ? [h('span', { class: 'tag tag-more', text: `+${extra}` })] : [],
    ),
  );
}

export function createDeviceTile(app) {
  return h('div', { class: 'mini-app' }, [
    appIcon(toWebAsset(app.iconPath), { width: 56, height: 56, loading: 'lazy' }),
    h('span', { text: app.name }),
  ]);
}

export function createFeaturedCard(app) {
  const badges = [h('span', { class: 'badge badge-featured', text: 'مميز' }), categoryBadge(app)];
  if (app.isSample) badges.push(h('span', { class: 'badge badge-soft', text: 'تجريبي' }));

  return h(
    'article',
    { class: 'featured-card', dataset: { category: app.category, slug: app.slug } },
    [
      h('div', { class: 'featured-top' }, [
        appIcon(toWebAsset(app.iconPath), {
          className: 'featured-icon',
          width: 82,
          height: 82,
          loading: 'lazy',
        }),
        h('div', { class: 'featured-info' }, [
          h('div', { class: 'badge-row' }, badges),
          h('h3', {}, [
            app.name,
            app.nameEn ? h('span', { class: 'latin-name', text: app.nameEn }) : null,
          ]),
          h('p', { text: app.subtitle }),
        ]),
      ]),
      h('p', { class: 'featured-desc', text: app.localizedDescription }),
      h('div', { class: 'featured-foot' }, [
        h('div', { class: 'meta-pills' }, [
          h('span', {
            class: 'version-pill',
            text: `v${app.version}`,
            attrs: { title: 'أحدث إصدار' },
          }),
          h('span', { class: 'meta-text' }, [icon('download'), formatBytes(app.size)]),
          h('span', { class: 'meta-text' }, [icon('clock'), formatArabicDate(app.versionDate)]),
        ]),
        h(
          'button',
          {
            class: 'btn btn-soft btn-sm',
            attrs: {
              type: 'button',
              'data-open-app': app.slug,
              'aria-label': `عرض تفاصيل ${app.name}`,
            },
          },
          ['عرض التفاصيل', icon('arrow-left')],
        ),
      ]),
    ],
  );
}

export function createAppCard(app) {
  const side = [h('span', { class: 'version-pill', text: `v${app.version}` })];
  if (app.isSample) side.push(h('span', { class: 'badge badge-soft', text: 'تجريبي' }));

  return h('article', { class: 'app-card', dataset: { category: app.category, slug: app.slug } }, [
    h('div', { class: 'app-card-head' }, [
      appIcon(toWebAsset(app.iconPath), { className: 'app-icon', width: 62, height: 62 }),
      h('div', { class: 'app-card-title' }, [
        h('h3', {}, [
          app.name,
          app.nameEn ? h('span', { class: 'latin-name', text: app.nameEn }) : null,
        ]),
        h('p', { class: 'app-en', text: app.developerName }),
      ]),
      h('div', { class: 'app-side' }, side),
    ]),
    h('p', { class: 'app-subtitle', text: app.subtitle }),
    createTagRow(app.tags, { max: 3 }),
    h('div', { class: 'app-card-foot' }, [
      categoryBadge(app),
      h('span', { class: 'foot-meta' }, [icon('download'), formatBytes(app.size)]),
      h('span', { class: 'foot-meta' }, [formatArabicDate(app.versionDate)]),
      h(
        'button',
        {
          class: 'card-open',
          attrs: {
            type: 'button',
            'data-open-app': app.slug,
            'aria-label': `عرض تفاصيل ${app.name}`,
          },
        },
        ['التفاصيل', icon('arrow-left')],
      ),
    ]),
  ]);
}

/* ------------------------------------------------------------------ */
/* بطاقات المغذيات                                                     */
/* ------------------------------------------------------------------ */

export function createFeedCard(def) {
  const hasUrl = typeof def.url === 'string' && def.url.length > 0;
  const codeId = `feed-url-${def.id}`;
  const qrPanelId = `qr-${def.id}`;
  const hintId = `hint-${def.id}`;

  const copyButton = h(
    'button',
    {
      class: 'copy-btn',
      attrs: {
        type: 'button',
        'data-copy': hasUrl ? def.url : null,
        'aria-label': hasUrl ? `نسخ رابط ${def.title}` : `رابط ${def.title} غير متاح`,
        disabled: !hasUrl,
      },
    },
    [
      icon('copy', 'icon-copy'),
      icon('check', 'icon-check'),
      h('span', { text: 'نسخ', attrs: { 'data-copy-label': '' } }),
    ],
  );

  const deepLinks = hasUrl
    ? (def.deepLinks ?? []).map((link) =>
        h(
          'a',
          {
            class: `btn btn-sm ${link.className ?? 'btn-ghost'}`,
            attrs: { href: link.href, 'data-deeplink': def.id },
          },
          [link.label],
        ),
      )
    : [];

  const qrButton = h(
    'button',
    {
      class: 'btn btn-sm btn-ghost qr-toggle',
      attrs: {
        type: 'button',
        'data-qr-toggle': def.id,
        'aria-expanded': 'false',
        'aria-controls': qrPanelId,
        disabled: !hasUrl,
      },
    },
    [icon('qr'), h('span', { attrs: { 'data-qr-label': '' }, text: 'عرض رمز QR' })],
  );

  const children = [
    h('div', { class: 'feed-head' }, [
      h('span', { class: 'feed-icon' }, [icon(def.iconName)]),
      h('h3', { text: def.title }),
    ]),
    h('div', { class: 'feed-tags' }, [
      ...(def.badges ?? []).map((badge) =>
        h('span', { class: `badge ${badge.className ?? 'badge-soft'}`, text: badge.text }),
      ),
      h('span', { class: 'feed-format', text: def.formatFile }),
    ]),
    h('p', { class: 'feed-desc', text: def.description }),
    h('div', { class: 'url-field' }, [
      h('code', {
        text: hasUrl ? def.url : 'الرابط غير متاح حاليًا',
        attrs: { dir: 'ltr', id: codeId, title: hasUrl ? def.url : 'الرابط غير متاح' },
      }),
      copyButton,
    ]),
    h('div', { class: 'feed-actions' }, [...deepLinks, qrButton]),
  ];

  if (hintId && (def.deepLinks ?? []).length > 0) {
    children.push(
      h('p', {
        class: 'deeplink-hint',
        attrs: { id: hintId, role: 'status', hidden: true },
        text: def.hintText ?? '',
      }),
    );
  }

  children.push(h('div', { class: 'qr-panel', attrs: { id: qrPanelId, hidden: true } }));
  children.push(
    h('p', { class: 'feed-note' }, [icon('info'), h('span', { text: def.note })]),
  );

  return h('article', { class: 'feed-card', dataset: { feed: def.id } }, children);
}

/* ------------------------------------------------------------------ */
/* محتوى نافذة التفاصيل                                                */
/* ------------------------------------------------------------------ */

function fact(label, value, { wide = false, ltr = false } = {}) {
  return h('div', { class: wide ? 'fact fact-wide' : 'fact' }, [
    h('span', { class: 'fact-label', text: label }),
    h('span', { class: ltr ? 'fact-value ltr' : 'fact-value', text: value }),
  ]);
}

function copyChip(label, value, ariaLabel) {
  return h(
    'button',
    {
      class: 'btn btn-sm btn-ghost copy-chip',
      attrs: { type: 'button', 'data-copy': value, 'aria-label': ariaLabel },
    },
    [icon('copy'), h('span', { attrs: { 'data-copy-label': '' }, text: label })],
  );
}

function buildVersionItem(version, index) {
  const isLatest = index === 0;
  const summary = h('summary', {}, [
    h('span', { class: 'version-tag', text: `v${version.version}` }),
    version.buildVersion && version.buildVersion !== version.version
      ? h('span', { class: 'version-build', text: `بناء ${version.buildVersion}` })
      : null,
    isLatest ? h('span', { class: 'version-latest', text: 'الأحدث' }) : null,
    h('span', { class: 'version-meta' }, [
      h('span', { text: formatArabicDate(version.date) }),
      h('span', { text: formatBytes(version.size) }),
    ]),
    icon('chevron-down', 'version-chevron'),
  ]);

  const hashNode = version.sha256
    ? h('span', { class: 'version-hash', text: `SHA-256: ${version.sha256}` })
    : h('span', { class: 'version-no-hash', text: 'لا تتوفر بصمة SHA-256 معلنة لهذا الإصدار.' });

  const body = h('div', { class: 'version-body' }, [
    h('p', { text: version.changelogAr }),
    h('div', { class: 'version-footer' }, [
      copyChip(
        'نسخ رابط التنزيل',
        version.downloadURL,
        `نسخ رابط تنزيل الإصدار ${version.version} من التطبيق`,
      ),
      hashNode,
    ]),
    h('span', {
      class: 'version-url',
      text: version.downloadURL,
      attrs: { title: version.downloadURL },
    }),
  ]);

  return h('details', { class: 'version-item', attrs: { open: isLatest } }, [summary, body]);
}

/**
 * يبني محتوى نافذة التفاصيل كاملًا (رأس + محتوى) لعرضه داخل #dialog-body.
 */
export function buildDialogContent(app, meta = {}) {
  const fragment = document.createDocumentFragment();
  const versions = Array.isArray(app.versions) ? app.versions : [];
  const badges = [categoryBadge(app)];
  if (app.featured) badges.push(h('span', { class: 'badge badge-featured', text: 'مميز' }));
  if (app.isSample) badges.push(h('span', { class: 'badge badge-soft', text: 'إدخال تجريبي' }));

  const hero = h('div', { class: 'detail-hero', dataset: { category: app.category } }, [
    h('div', { class: 'detail-top' }, [
      appIcon(toWebAsset(app.iconPath), {
        className: 'detail-icon',
        width: 92,
        height: 92,
        loading: 'eager',
      }),
      h('div', { class: 'detail-title' }, [
        h('div', { class: 'badge-row' }, badges),
        h('h2', { attrs: { id: 'dialog-title' } }, [
          app.name,
          app.nameEn ? h('span', { class: 'latin-name', text: app.nameEn }) : null,
        ]),
        h('p', { class: 'detail-dev', text: `المطوّر: ${app.developerName}` }),
      ]),
    ]),
    h('p', { class: 'detail-subtitle', text: app.subtitle }),
    createTagRow(app.tags, { max: 10 }),
  ]);
  fragment.append(hero);

  const target = meta.targetDevice
    ? `الجهاز المستهدف في هذا الكتالوج: ${meta.targetDevice.model} · iOS ${meta.targetDevice.ios}. `
    : '';

  const content = h('div', { class: 'detail-content' }, [
    h('div', { class: 'detail-actions' }, [
      copyChip(
        'نسخ معرّف الحزمة',
        app.bundleIdentifier,
        `نسخ معرّف الحزمة ${app.bundleIdentifier}`,
      ),
      copyChip(
        'نسخ رابط التنزيل',
        app.downloadURL,
        `نسخ رابط تنزيل أحدث إصدار من ${app.name}`,
      ),
    ]),

    h('div', { class: 'detail-facts' }, [
      fact('أحدث إصدار', `v${app.version}`),
      fact('تاريخ التحديث', formatArabicDate(app.versionDate)),
      fact('الحجم', formatBytes(app.size)),
      fact('التوافق مع iOS', compatibilityText(app)),
      fact('معرّف الحزمة (Bundle ID)', app.bundleIdentifier, { wide: true, ltr: true }),
      fact('المصدر', app.source?.name ?? app.source?.id ?? 'غير محدد', { wide: true }),
    ]),

    h('section', { class: 'detail-section', attrs: { 'aria-label': 'عن التطبيق' } }, [
      h('h3', {}, [icon('book'), 'عن التطبيق']),
      h('p', { text: app.localizedDescription }),
    ]),

    h('div', { class: 'signing-callout' }, [
      icon('shield'),
      h('div', {}, [
        h('h3', { text: 'ملاحظات التوقيع والتوافق' }),
        h('p', { text: app.signingNotesAr }),
        target && meta.certificateNoticeAr
          ? h('span', { class: 'small-note', text: `${target}${meta.certificateNoticeAr}` })
          : null,
      ]),
    ]),

    app.isSample
      ? h('div', { class: 'sample-callout' }, [
          icon('info'),
          h('div', {}, [
            h('strong', { text: 'إدخال تجريبي: ' }),
            'هذا التطبيق واسمه ومطوّره وهميون لأغراض العرض، ورابط التنزيل يشير إلى نطاق محجوز (example.invalid) ولا يوجد ملف IPA حقيقي. استبدله بمصدر مصرّح به.',
          ]),
        ])
      : null,

    h('section', { class: 'detail-section', attrs: { 'aria-label': 'سجل الإصدارات' } }, [
      h('div', { class: 'versions-head' }, [
        h('h3', {}, [icon('clock'), 'سجل الإصدارات']),
        h('span', {
          class: 'versions-count',
          text: arabicCount(versions.length, {
            one: 'إصدار واحد',
            two: 'إصداران',
            few: '{n} إصدارات',
            many: '{n} إصدارًا',
          }),
        }),
      ]),
      h(
        'div',
        { class: 'versions-list' },
        versions.map((version, index) => buildVersionItem(version, index)),
      ),
    ]),
  ]);

  fragment.append(content);
  return fragment;
}
