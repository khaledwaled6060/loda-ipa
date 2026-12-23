import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function resolveFromRoot(...parts) {
  return path.resolve(ROOT, ...parts);
}

/**
 * Converts filesystem and JSON.parse failures into clear Arabic messages.
 */
export async function readJsonFile(filePath, { label = filePath, baseDir = ROOT } = {}) {
  const absolute = path.isAbsolute(filePath) ? filePath : path.resolve(baseDir, filePath);
  let raw;
  try {
    raw = await readFile(absolute, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      throw new Error(`تعذّر العثور على الملف «${label}». تأكد من أن المسار صحيح.`);
    }
    if (error && (error.code === 'EACCES' || error.code === 'EPERM')) {
      throw new Error(`ليست لديك صلاحية قراءة الملف «${label}».`);
    }
    throw new Error(`تعذّر قراءة الملف «${label}»: ${error?.message ?? 'خطأ غير معروف'}`);
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`الملف «${label}» ليس JSON صالحًا: ${error?.message ?? 'خطأ في الصياغة'}`);
  }
}

export async function writeJsonFile(filePath, value, { baseDir = ROOT } = {}) {
  const absolute = path.isAbsolute(filePath) ? filePath : path.resolve(baseDir, filePath);
  await mkdir(path.dirname(absolute), { recursive: true });
  const text = `${JSON.stringify(value, null, 2)}\n`;
  await writeFile(absolute, text, 'utf8');
  return absolute;
}

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
