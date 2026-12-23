import path from 'node:path';
import { readJsonFile } from '../scripts/lib/io.mjs';
import { SourceError } from './lib/http.mjs';
import { normalizeFeed } from './lib/normalize.mjs';

export const type = 'local-manifest';
export const descriptionAr = 'استيراد ملف JSON محلي بصيغة رئيسية أو AltStore أو Feather/ESign.';

const ALLOWED_FORMATS = new Set(['auto', 'master', 'altstore', 'feather-esign', 'feather']);

/**
 * Local manifests are read-only imports. Relative paths are resolved from the
 * project root, never from user input in the browser.
 */
export async function load(source, context) {
  if (typeof source.path !== 'string' || source.path.trim() === '') {
    throw new SourceError('مصدر local-manifest يحتاج الحقل path إلى ملف JSON محلي.');
  }
  const format = source.format ?? 'auto';
  if (!ALLOWED_FORMATS.has(format)) {
    throw new SourceError(
      `صيغة local-manifest «${format}» غير مدعومة. استخدم: auto أو master أو altstore أو feather-esign.`,
    );
  }
  const filePath = path.isAbsolute(source.path) ? source.path : path.resolve(context.root, source.path);
  let data;
  try {
    data = await readJsonFile(filePath, { label: source.path });
  } catch (error) {
    throw new SourceError(error.message, { cause: error });
  }
  const normalized = await normalizeFeed(data, context, { format });
  return {
    apps: normalized.apps,
    warnings: normalized.warnings,
    detectedFormat: normalized.format,
  };
}
