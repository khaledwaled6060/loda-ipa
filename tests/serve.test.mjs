import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createStaticServer, CSP, resolveRequestPath, parsePort } from '../scripts/serve.mjs';

async function withServer(run) {
  const server = createStaticServer({ logger: () => {} });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    await run({ base: `http://127.0.0.1:${port}`, port });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function request(port, rawPath, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: '127.0.0.1', port, path: rawPath, method, headers },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const buffer = Buffer.concat(chunks);
          resolve({
            status: res.statusCode,
            headers: res.headers,
            buffer,
            text: buffer.toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

test('resolveRequestPath يسمح بـ /web/ و/catalog/ فقط', () => {
  assert.equal(resolveRequestPath('/web/').ok, true);
  assert.equal(resolveRequestPath('/web/js/app.js').relative, 'web/js/app.js');
  assert.equal(resolveRequestPath('/catalog/loda-master.json').relative, 'catalog/loda-master.json');

  for (const path of ['/', '/scripts/serve.mjs', '/package.json', '/adapters/index.mjs', '/.git/config', '/tests/serve.test.mjs']) {
    const result = resolveRequestPath(path);
    assert.equal(result.ok, false, `المسار يجب أن يُرفض: ${path}`);
    assert.equal(result.status, 403, `رمز الرفض للمسار ${path}`);
  }

  assert.equal(resolveRequestPath('/web/../package.json').status, 403);
  assert.equal(resolveRequestPath('/web/%2e%2e/package.json').status, 403);
  assert.equal(resolveRequestPath('/web/assets/..%2f..%2fpackage.json').status, 403);
  assert.equal(resolveRequestPath('/web/\\..\\package.json').status, 403);
  assert.equal(resolveRequestPath('/web/%E0%A4%A').status, 400);
  assert.equal(resolveRequestPath('/web/%00').status, 400);
});

test('الجذر و/web يعيدان التوجيه إلى /web/ والمفضلة إلى الأيقونة', async () => {
  await withServer(async ({ port }) => {
    const root = await request(port, '/');
    assert.equal(root.status, 302);
    assert.equal(root.headers.location, '/web/');

    const noSlash = await request(port, '/web');
    assert.equal(noSlash.status, 302);
    assert.equal(noSlash.headers.location, '/web/');

    const favicon = await request(port, '/favicon.ico');
    assert.equal(favicon.status, 302);
    assert.equal(favicon.headers.location, '/catalog/assets/loda-icon.png');

    const page = await request(port, '/web/');
    assert.equal(page.status, 200);
    assert.match(page.text, /<html lang="ar" dir="rtl"/);
    assert.match(page.text, /Loda \| متجر لودا/);
    assert.equal(page.headers['content-security-policy'], CSP);
  });
});

test('الصفحة والأصول والكتالوج تُخدم بالأنواع والترويسات الصحيحة', async () => {
  await withServer(async ({ port }) => {
    const html = await request(port, '/web/');
    assert.equal(html.status, 200);
    assert.match(html.headers['content-type'], /text\/html; charset=utf-8/);
    assert.equal(html.headers['x-content-type-options'], 'nosniff');
    assert.equal(html.headers['x-frame-options'], 'DENY');
    assert.equal(html.headers['content-security-policy'], CSP);
    assert.equal(html.headers['referrer-policy'], 'strict-origin-when-cross-origin');
    assert.match(html.text, /js\/app\.js/);
    assert.match(html.text, /assets\/css\/base\.css/);

    const css = await request(port, '/web/assets/css/base.css');
    assert.equal(css.status, 200);
    assert.match(css.headers['content-type'], /text\/css/);

    const module = await request(port, '/web/js/app.js');
    assert.equal(module.status, 200);
    assert.match(module.headers['content-type'], /text\/javascript/);
    assert.equal(module.headers['content-security-policy'], CSP);
    assert.match(module.text, /fetch\(/);

    const vendor = await request(port, '/web/vendor/qrcode-generator.mjs');
    assert.equal(vendor.status, 200);
    assert.match(vendor.headers['content-type'], /text\/javascript/);

    const master = await request(port, '/catalog/loda-master.json');
    assert.equal(master.status, 200);
    assert.match(master.headers['content-type'], /application\/json; charset=utf-8/);
    const parsed = JSON.parse(master.text);
    assert.equal(parsed.schemaVersion, '1.0.0');
    assert.equal(parsed.apps.length, 8);

    const schema = await request(port, '/catalog/schema.zod.json');
    assert.equal(schema.status, 200);
    assert.equal(JSON.parse(schema.text).$schema, 'https://json-schema.org/draft/2020-12/schema');

    const icon = await request(port, '/catalog/assets/icons/miraqab.png');
    assert.equal(icon.status, 200);
    assert.equal(icon.headers['content-type'], 'image/png');
    assert.ok(icon.buffer.length > 1000);

    const font = await request(port, '/web/assets/fonts/cairo-arabic.woff2');
    assert.equal(font.status, 200);
    assert.equal(font.headers['content-type'], 'font/woff2');
    assert.ok(font.buffer.length > 1000);

    const head = await request(port, '/catalog/loda-master.json', { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.ok(Number(head.headers['content-length']) > 1000);
    assert.equal(head.buffer.length, 0);
  });
});

test('المسارات غير المسموحة والمفقودة والأساليب غير المدعومة تُرفض برسائل عربية', async () => {
  await withServer(async ({ port }) => {
    const script = await request(port, '/scripts/serve.mjs');
    assert.equal(script.status, 403);
    assert.match(script.headers['content-type'], /text\/plain; charset=utf-8/);
    assert.match(script.text, /\/web\/ و\/catalog\//);

    assert.equal((await request(port, '/package.json')).status, 403);
    assert.equal((await request(port, '/adapters/sources.config.json')).status, 403);
    assert.equal((await request(port, '/.git/config')).status, 403);
    assert.equal((await request(port, '/catalog/')).status, 403);
    assert.equal((await request(port, '/web/assets/')).status, 403);

    const encodedTraversal = await request(port, '/web/..%2fpackage.json');
    assert.equal(encodedTraversal.status, 403);

    const backslashTraversal = await request(port, '/web/..\\package.json');
    assert.equal(backslashTraversal.status, 403);

    const malformed = await request(port, '/web/%E0%A4%A');
    assert.equal(malformed.status, 400);
    assert.match(malformed.text, /غير صالح/);

    const missing = await request(port, '/web/js/missing.js');
    assert.equal(missing.status, 404);
    assert.match(missing.text, /غير موجود/);

    const post = await request(port, '/web/', { method: 'POST' });
    assert.equal(post.status, 405);
    assert.equal(post.headers.allow, 'GET, HEAD');
    assert.match(post.text, /غير مدعومة/);

    const noSlashDir = await request(port, '/web/assets');
    assert.equal(noSlashDir.status, 301);
    assert.equal(noSlashDir.headers.location, '/web/assets/');

    const catalogDir = await request(port, '/catalog');
    assert.equal(catalogDir.status, 301);
    assert.equal(catalogDir.headers.location, '/catalog/');
  });
});

test('parsePort يقبل الأرقام الصالحة فقط', () => {
  assert.equal(parsePort(undefined), 4173);
  assert.equal(parsePort('8080'), 8080);
  assert.equal(parsePort('0'), 0);
  assert.throws(() => parsePort('abc'), /غير صالحة/);
  assert.throws(() => parsePort('70000'), /غير صالحة/);
  assert.throws(() => parsePort('-1'), /غير صالحة/);
});
