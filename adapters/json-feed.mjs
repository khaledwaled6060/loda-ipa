import { fetchJson, SourceError } from './lib/http.mjs';
import { normalizeFeed } from './lib/normalize.mjs';

export const type = 'json-feed';
export const descriptionAr = 'جلب مغذّى JSON عبر HTTPS وتوحيده تلقائيًا (AltStore أو Master أو Feather/ESign).';

const ALLOWED_FORMATS = new Set(['auto', 'master', 'altstore', 'feather-esign', 'feather']);

function cleanHeaders(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const headers = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && /^[A-Za-z0-9-]+$/.test(key)) headers[key] = value;
  }
  return headers;
}

/**
 * Fetches a remote JSON feed. Network/auth/rate-limit/JSON errors surface as
 * Arabic SourceError messages; entry-level issues become warnings.
 */
export async function load(source, context) {
  if (typeof source.url !== 'string' || source.url.trim() === '') {
    throw new SourceError('مصدر json-feed يحتاج الحقل url إلى عنوان HTTPS للمغذّى.');
  }
  const format = source.format ?? 'auto';
  if (!ALLOWED_FORMATS.has(format)) {
    throw new SourceError(
      `صيغة json-feed «${format}» غير مدعومة. استخدم: auto أو master أو altstore أو feather-esign.`,
    );
  }
  const data = await fetchJson(source.url, {
    fetchImpl: context.fetchImpl,
    headers: cleanHeaders(source.headers),
    timeoutMs: source.timeoutMs ?? 20000,
    label: `المصدر «${source.name}»`,
  });
  const normalized = await normalizeFeed(data, context, { format });
  return {
    apps: normalized.apps,
    warnings: normalized.warnings,
    detectedFormat: normalized.format,
  };
}
