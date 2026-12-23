#!/usr/bin/env node
/**
 * خادم معاينة محلي لمتجر لودا — مبني على وحدات Node.js القياسية فقط.
 *
 * - يخدم مجلدَي /web/ و/catalog/ فقط (لا يمكن الوصول إلى scripts أو adapters أو .git).
 * - يحمي من اجتياز المسارات (path traversal) ومن ترميز غير صالح.
 * - يرسل ترويسات أمان صارمة تشمل Content-Security-Policy على كل الاستجابات.
 * - يحوّل / و /web إلى /web/ ليعمل المتجر مباشرة من الجذر.
 *
 * الاستخدام:
 *   npm run serve            # http://127.0.0.1:4173/web/
 *   PORT=8080 npm run serve  # منفذ مخصص
 *   HOST=0.0.0.0 npm run serve
 */
import http from 'node:http';
import path from 'node:path';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const DEFAULT_PORT = 4173;
const DEFAULT_HOST = '127.0.0.1';

/** المجلدات المسموح بخدمتها فقط. أي مسار آخر يُرفض حتى لو وُجد على القرص. */
const PUBLIC_PREFIXES = ['/web/', '/catalog/'];
const INDEX_FILES = new Set(['/web/']);

export const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

export const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

function securityHeaders(contentType) {
  return {
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Content-Security-Policy': CSP,
    'Cache-Control': 'no-cache',
  };
}

function sendText(req, res, status, message, extraHeaders = {}) {
  const body = Buffer.from(`${message}\n`, 'utf8');
  res.writeHead(status, {
    ...securityHeaders('text/plain; charset=utf-8'),
    'Content-Length': String(body.length),
    ...extraHeaders,
  });
  if (req.method === 'HEAD') res.end();
  else res.end(body);
}

function redirect(req, res, status, location) {
  res.writeHead(status, {
    ...securityHeaders('text/plain; charset=utf-8'),
    Location: location,
    'Content-Length': '0',
  });
  res.end();
}

/**
 * يحوّل مسار الطلب إلى مسار نسبي آمن داخل المجلدات العامة، أو يعيد سبب الرفض.
 * @returns {{ ok: true, decoded: string, relative: string } | { ok: false, status: number, message: string }}
 */
export function resolveRequestPath(rawPathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    return { ok: false, status: 400, message: 'طلب غير صالح: تعذّر فك ترميز المسار.' };
  }
  if (decoded.includes('\0')) {
    return { ok: false, status: 400, message: 'طلب غير صالح: يحتوي المسار على محرف غير مسموح.' };
  }
  // نطبّع الشرطات المائلة المتكررة ونحوّل الشرطة العكسية إلى شرطة عادية قبل الفحص.
  const normalized = decoded.replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  if (!normalized.startsWith('/')) {
    return { ok: false, status: 400, message: 'طلب غير صالح: يجب أن يبدأ المسار بشرطة مائلة.' };
  }
  const segments = normalized.split('/').filter(Boolean);
  if (segments.some((segment) => segment === '..' || segment === '.')) {
    return { ok: false, status: 403, message: 'غير مسموح: محاولة الوصول إلى مسار خارج المجلدات العامة.' };
  }
  const endsWithSlash = normalized.endsWith('/');
  const withSlash = `/${segments.join('/')}${segments.length ? '/' : ''}`.replace(/\/{2,}/g, '/');

  if (!PUBLIC_PREFIXES.some((prefix) => withSlash.startsWith(prefix))) {
    return { ok: false, status: 403, message: 'غير مسموح: هذا الخادم يخدم مجلدَي /web/ و/catalog/ فقط.' };
  }
  if (!segments.length || segments[0] === 'catalog') {
    const relative = segments.join('/');
    return { ok: true, decoded: normalized, relative: relative || '.', endsWithSlash };
  }
  const relative = segments.join('/');
  return { ok: true, decoded: normalized, relative, endsWithSlash };
}

function safeJoin(root, relative) {
  const absolute = path.resolve(root, relative);
  const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;
  if (absolute !== root && !absolute.startsWith(rootWithSep)) return null;
  return absolute;
}

async function statOrNull(filePath) {
  try {
    return await stat(filePath);
  } catch {
    return null;
  }
}

export function createStaticServer({ root = ROOT, logger = () => {} } = {}) {
  const absoluteRoot = path.resolve(root);

  return http.createServer(async (req, res) => {
    const method = req.method ?? 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      sendText(req, res, 405, 'الطريقة غير مدعومة؛ استخدم GET أو HEAD فقط.', { Allow: 'GET, HEAD' });
      return;
    }

    let rawPathname;
    try {
      rawPathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      sendText(req, res, 400, 'طلب غير صالح: تعذّر قراءة العنوان.');
      return;
    }

    // اختصارات الجذر والمفضلة
    if (rawPathname === '/' || rawPathname === '') {
      redirect(req, res, 302, '/web/');
      return;
    }
    if (rawPathname === '/web') {
      redirect(req, res, 302, '/web/');
      return;
    }
    if (rawPathname === '/favicon.ico') {
      redirect(req, res, 302, '/catalog/assets/loda-icon.png');
      return;
    }

    const resolved = resolveRequestPath(rawPathname);
    if (!resolved.ok) {
      logger(`✖ ${resolved.status} ${rawPathname}`);
      sendText(req, res, resolved.status, resolved.message);
      return;
    }

    // نمنع أيضًا أي مسار لا ينتمي حرفيًا إلى المجلدين المسموحين بعد التطبيع.
    const firstSegment = resolved.relative.split('/')[0];
    if (firstSegment !== 'web' && firstSegment !== 'catalog') {
      sendText(req, res, 403, 'غير مسموح: هذا الخادم يخدم مجلدَي /web/ و/catalog/ فقط.');
      return;
    }

    let filePath = safeJoin(absoluteRoot, resolved.relative);
    if (!filePath) {
      sendText(req, res, 403, 'غير مسموح: المسار المطلوب خارج نطاق الخادم.');
      return;
    }

    let info = await statOrNull(filePath);
    if (info?.isDirectory()) {
      if (!resolved.endsWithSlash) {
        redirect(req, res, 301, `${resolved.decoded}/`);
        return;
      }
      if (!INDEX_FILES.has(`/${resolved.relative}/`)) {
        sendText(req, res, 403, 'غير مسموح: لا تتوفر قائمة ملفات لهذا المجلد.');
        return;
      }
      filePath = path.join(filePath, 'index.html');
      info = await statOrNull(filePath);
    }

    if (!info || !info.isFile()) {
      logger(`✖ 404 ${rawPathname}`);
      sendText(req, res, 404, 'الملف المطلوب غير موجود.');
      return;
    }

    const contentType = MIME_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
    res.writeHead(200, {
      ...securityHeaders(contentType),
      'Content-Length': String(info.size),
    });
    logger(`✓ 200 ${method} ${rawPathname}`);

    if (method === 'HEAD') {
      res.end();
      return;
    }

    const stream = createReadStream(filePath);
    stream.on('error', () => {
      if (!res.headersSent) sendText(req, res, 500, 'تعذّر قراءة الملف المطلوب.');
      else res.destroy();
    });
    stream.pipe(res);
  });
}

export function parsePort(value) {
  if (value === undefined || value === null || value === '') return DEFAULT_PORT;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`قيمة المنفذ PORT غير صالحة: ${value}. استخدم رقمًا بين 1 و65535.`);
  }
  return port;
}

async function main() {
  let port;
  try {
    port = parsePort(process.env.PORT);
  } catch (error) {
    console.error(`✖ ${error.message}`);
    process.exitCode = 1;
    return;
  }
  const host = process.env.HOST?.trim() || DEFAULT_HOST;
  const server = createStaticServer({ logger: (line) => console.log(line) });

  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.error(
        `✖ المنفذ ${port} مستخدم بالفعل. أوقف العملية الأخرى أو شغّل الخادم بمنفذ آخر: PORT=${port + 1} npm run serve`,
      );
    } else if (error.code === 'EACCES') {
      console.error(`✖ لا تملك صلاحية لفتح المنفذ ${port}. جرّب منفذًا أعلى من 1024.`);
    } else {
      console.error(`✖ تعذّر تشغيل الخادم المحلي: ${error.message}`);
    }
    process.exitCode = 1;
  });

  server.listen(port, host, () => {
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : port;
    console.log('متجر لودا — خادم المعاينة المحلي');
    console.log(`  العنوان:      http://${host}:${actualPort}/web/`);
    console.log(`  الكتالوج:     http://${host}:${actualPort}/catalog/loda-master.json`);
    console.log('  ملاحظة:      هذه معاينة محلية على HTTP؛ انشر المشروع على HTTPS قبل استخدام الروابط على iPhone.');
    console.log('  للإيقاف:     Ctrl+C');
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
