import { createHash } from 'node:crypto';
import { access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_ICON_PATH } from './normalize.mjs';

const SAFE_RELATIVE_PATH_RE = /^(?![A-Za-z][A-Za-z0-9+.-]*:)(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._/-]+$/;
const MAX_ICON_BYTES = 5 * 1024 * 1024;

function detectImage(buffer) {
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  if (
    buffer.length >= 6 &&
    buffer.subarray(0, 4).toString('ascii') === 'GIF8'
  ) {
    return 'gif';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

async function fileExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves every app icon to a local, self-hosted file. Canonical manifests
 * keep their existing paths; remote sources download PNG/JPEG/GIF/WebP icons
 * into catalog/assets/icons/imported. If anything fails, the Loda default icon
 * is used and a clear Arabic warning is recorded so aggregation can continue.
 */
export function createIconResolver({
  root,
  fetchImpl = globalThis.fetch,
  timeoutMs = 15000,
  warn = () => {},
} = {}) {
  if (!root) throw new Error('createIconResolver يحتاج إلى root.');
  const memo = new Map();

  return async function resolveIcon({ slug, iconPath, iconURL }) {
    if (typeof iconPath === 'string' && SAFE_RELATIVE_PATH_RE.test(iconPath)) {
      const absolute = path.resolve(root, iconPath);
      const insideRoot = absolute === root || absolute.startsWith(`${root}${path.sep}`);
      if (insideRoot && (await fileExists(absolute))) return iconPath.replaceAll(path.sep, '/');
      warn(`الأيقونة المحلية «${iconPath}» غير موجودة؛ ستُجرَّب الأيقونة البديلة ثم الافتراضية.`);
    }

    if (typeof iconURL !== 'string' || !iconURL.trim()) {
      warn(`لا توجد أيقونة للتطبيق «${slug ?? 'بدون اسم'}»؛ استُخدمت أيقونة لودا الافتراضية.`);
      return DEFAULT_ICON_PATH;
    }

    let parsed;
    try {
      parsed = new URL(iconURL.trim());
      if (parsed.protocol !== 'https:') throw new Error('non-https');
    } catch {
      warn(
        `أيقونة التطبيق «${slug ?? 'بدون اسم'}» ليست رابط HTTPS صالحًا؛ استُخدمت أيقونة لودا الافتراضية.`,
      );
      return DEFAULT_ICON_PATH;
    }

    const safeSlug = String(slug || 'app').toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 48) || 'app';
    const memoKey = `${parsed.toString()}::${safeSlug}`;
    if (memo.has(memoKey)) return memo.get(memoKey);

    if (typeof fetchImpl !== 'function') {
      warn(`تعذّر تنزيل أيقونة «${safeSlug}» لعدم توفر fetch؛ استُخدمت الأيقونة الافتراضية.`);
      return DEFAULT_ICON_PATH;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(parsed.toString(), {
        headers: {
          accept: 'image/png,image/jpeg,image/webp,image/gif;q=0.9,*/*;q=0.1',
          connection: 'close',
          'user-agent': 'LodaCatalogBuilder/1.0',
        },
        redirect: 'follow',
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const declaredLength = Number(response.headers.get('content-length') || 0);
      if (declaredLength > MAX_ICON_BYTES) throw new Error('حجم الأيقونة يتجاوز 5 ميغابايت');
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length === 0) throw new Error('ملف الأيقونة فارغ');
      if (buffer.length > MAX_ICON_BYTES) throw new Error('حجم الأيقونة يتجاوز 5 ميغابايت');
      const extension = detectImage(buffer);
      if (!extension) throw new Error('نوع الصورة غير مدعوم (المسموح: PNG أو JPEG أو GIF أو WebP)');
      const hash = createHash('sha1').update(parsed.toString()).digest('hex').slice(0, 8);
      const relativePath = `catalog/assets/icons/imported/${safeSlug}-${hash}.${extension}`;
      const absolute = path.resolve(root, relativePath);
      await mkdir(path.dirname(absolute), { recursive: true });
      await writeFile(absolute, buffer);
      memo.set(memoKey, relativePath);
      return relativePath;
    } catch (error) {
      const reason =
        error?.name === 'AbortError'
          ? 'انتهت مهلة التنزيل'
          : error?.cause?.code || error?.message || 'خطأ غير معروف';
      warn(
        `تعذّر تنزيل أيقونة «${safeSlug}» (${reason})؛ استُخدمت أيقونة لودا الافتراضية.`,
      );
      return DEFAULT_ICON_PATH;
    } finally {
      clearTimeout(timer);
    }
  };
}
