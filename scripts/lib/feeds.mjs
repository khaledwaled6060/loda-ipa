import {
  CATEGORY_LABELS_AR,
  FORMATS,
  altstoreSchema,
  featherEsignSchema,
  formatSchemaIssues,
  masterSchema,
} from './schemas.mjs';

/**
 * Validates and normalises a public base URL. HTTPS is mandatory because
 * AltStore/SideStore require secure source and asset URLs.
 */
export function normalizeBaseUrl(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error('العنوان الأساسي مفقود. مرّر --base-url أو اضبط LODA_BASE_URL أو حدّث meta.baseUrl.');
  }
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error(`العنوان الأساسي «${value}» ليس رابطًا صالحًا.`);
  }
  if (url.protocol !== 'https:') {
    throw new Error('العنوان الأساسي يجب أن يبدأ بـ https:// لأن أدوات التثبيت الجانبي تتطلب روابط آمنة.');
  }
  if (url.username || url.password) {
    throw new Error('العنوان الأساسي يجب ألا يحتوي على اسم مستخدم أو كلمة مرور.');
  }
  if (url.search || url.hash) {
    throw new Error('العنوان الأساسي يجب ألا يحتوي على معاملات استعلام أو جزء مرساة.');
  }
  url.pathname = url.pathname.replace(/\/+$/, '');
  return url.toString().replace(/\/+$/, '');
}

export function resolveBaseUrl(master, { baseUrl, env = process.env } = {}) {
  return normalizeBaseUrl(baseUrl || env.LODA_BASE_URL || master.meta.baseUrl);
}

export function joinBase(baseUrl, relativePath) {
  const base = normalizeBaseUrl(baseUrl);
  const relative = String(relativePath ?? '').replace(/^\/+/, '');
  if (!relative) return `${base}/`;
  return `${base}/${relative}`;
}

function assertSchema(schema, data, labelAr) {
  const result = schema.safeParse(data);
  if (!result.success) {
    const details = formatSchemaIssues(result.error).map((line) => `  - ${line}`).join('\n');
    throw new Error(`${labelAr} لم يجتز التحقق:\n${details}`);
  }
  return result.data;
}

export function buildAltstore(master, baseUrl) {
  const { meta, apps } = master;
  return {
    name: meta.name,
    subtitle: meta.subtitle,
    description: meta.description,
    identifier: meta.identifier,
    sourceURL: joinBase(baseUrl, FORMATS.altstore.file),
    website: joinBase(baseUrl, meta.websitePath),
    iconURL: joinBase(baseUrl, meta.iconPath),
    headerURL: joinBase(baseUrl, meta.headerPath),
    tintColor: meta.tintColor,
    nsfw: meta.nsfw,
    featuredApps: [...meta.featuredBundleIDs],
    apps: apps.map((app) => {
      const altstoreApp = {
        name: app.name,
        bundleIdentifier: app.bundleIdentifier,
        developerName: app.developerName,
        subtitle: app.subtitle,
        localizedDescription: app.localizedDescription,
        iconURL: joinBase(baseUrl, app.iconPath),
        tintColor: app.tintColor,
        category: app.category,
        version: app.version,
        versionDate: app.versionDate,
        downloadURL: app.downloadURL,
        size: app.size,
      };
      if (app.sha256 !== null) altstoreApp.sha256 = app.sha256;
      altstoreApp.versions = app.versions.map((version) => {
        const item = {
          version: version.version,
          buildVersion: version.buildVersion,
          date: version.date,
          localizedDescription: version.changelogAr,
          downloadURL: version.downloadURL,
          size: version.size,
        };
        if (version.minOSVersion !== null) item.minOSVersion = version.minOSVersion;
        if (version.maxOSVersion !== null) item.maxOSVersion = version.maxOSVersion;
        if (version.sha256 !== null) item.sha256 = version.sha256;
        return item;
      });
      altstoreApp.appPermissions = { entitlements: [], privacy: {} };
      return altstoreApp;
    }),
    news: [],
  };
}

export function buildFeatherEsign(master, baseUrl) {
  const { meta, apps } = master;
  return {
    format: 'loda-feather-esign',
    formatVersion: '1.0.0',
    repoName: meta.name,
    repoIdentifier: meta.identifier,
    updatedAt: meta.updatedAt,
    sourceURL: joinBase(baseUrl, FORMATS.featherEsign.file),
    website: joinBase(baseUrl, meta.websitePath),
    iconURL: joinBase(baseUrl, meta.iconPath),
    apps: apps.map((app) => ({
      name: app.name,
      bundleID: app.bundleIdentifier,
      version: app.version,
      category: app.category,
      categoryAr: CATEGORY_LABELS_AR[app.category],
      sizeBytes: app.size,
      sha256: app.sha256,
      downloadURL: app.downloadURL,
      iconURL: joinBase(baseUrl, app.iconPath),
      changelogAr: app.changelogAr,
      signingNotesAr: app.signingNotesAr,
    })),
  };
}

/**
 * Builds every feed from the canonical master catalog and validates all of them
 * against their strict schemas before anything is written to disk.
 */
export function buildAllFeeds(masterInput, { baseUrl, env = process.env } = {}) {
  const master = assertSchema(masterSchema, masterInput, 'الكتالوج الرئيسي (loda-master.json)');
  const effectiveBase = resolveBaseUrl(master, { baseUrl, env });
  const altstore = assertSchema(
    altstoreSchema,
    buildAltstore(master, effectiveBase),
    'مغذّى AltStore/SideStore',
  );
  const featherEsign = assertSchema(
    featherEsignSchema,
    buildFeatherEsign(master, effectiveBase),
    'مغذّى Feather/ESign',
  );
  return { master, altstore, featherEsign, baseUrl: effectiveBase };
}
