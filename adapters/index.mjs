import * as githubReleases from './github-releases.mjs';
import * as jsonFeed from './json-feed.mjs';
import * as localManifest from './local-manifest.mjs';
import { SourceError } from './lib/http.mjs';

export const ADAPTERS = {
  'github-releases': githubReleases,
  'json-feed': jsonFeed,
  'local-manifest': localManifest,
};

export const ADAPTER_TYPES = Object.keys(ADAPTERS);

/**
 * Runs one source adapter. Unknown types fail with a clear Arabic message;
 * adapter-specific failures are always SourceError instances.
 */
export async function runAdapter(source, context) {
  if (!source || typeof source !== 'object') {
    throw new SourceError('إعداد المصدر غير صالح.');
  }
  const adapter = ADAPTERS[source.type];
  if (!adapter) {
    throw new SourceError(
      `نوع المصدر «${source.type ?? 'غير محدد'}» غير مدعوم. الأنواع المتاحة: ${ADAPTER_TYPES.join('، ')}.`,
    );
  }
  const result = await adapter.load(source, context);
  return {
    apps: Array.isArray(result?.apps) ? result.apps : [],
    warnings: Array.isArray(result?.warnings) ? result.warnings : [],
    detectedFormat: result?.detectedFormat ?? source.type,
  };
}
