#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import { validateFeeds } from './lib/validate.mjs';

const HELP = `الاستخدام: node scripts/validate-feeds.mjs [خيارات]

يتحقق من catalog/loda-master.json و catalog/loda-altstore.json
و catalog/loda-feather-esign.json دون اتصال بالشبكة افتراضيًا.

الخيارات:
  --base-url <url>   العنوان الأساسي المتوقع في المغذيات (أو LODA_BASE_URL)
  --online           فحص إمكانية الوصول إلى الروابط غير التجريبية (HEAD ثم Range)
  --verify-sha256    تنزيل الملفات التي تملك بصمة SHA-256 والتحقق منها
  -h, --help         عرض هذه المساعدة
`;

export function parseValidateArgs(argv) {
  const options = { baseUrl: undefined, online: false, verifySha256: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '-h' || arg === '--help') options.help = true;
    else if (arg === '--online') options.online = true;
    else if (arg === '--verify-sha256') options.verifySha256 = true;
    else if (arg === '--base-url') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) {
        throw new Error('الخيار --base-url يحتاج إلى عنوان HTTPS بعده.');
      }
      options.baseUrl = value;
      index += 1;
    } else if (arg.startsWith('--base-url=')) {
      options.baseUrl = arg.slice('--base-url='.length);
    } else {
      throw new Error(`خيار غير معروف: ${arg}`);
    }
  }
  return options;
}

export function renderReport(report) {
  const lines = [];
  for (const check of report.checks) {
    lines.push(`${check.ok ? '✓' : '✖'} ${check.labelAr} — ${check.details}`);
  }
  if (report.errors.length > 0) {
    lines.push('', `الأخطاء (${report.errors.length}):`);
    for (const error of report.errors) {
      const location = [error.file, error.field].filter(Boolean).join(' ← ');
      lines.push(`  ✖ ${location ? `[${location}] ` : ''}${error.message}`);
    }
  }
  if (report.warnings.length > 0) {
    lines.push('', `تنبيهات (${report.warnings.length}):`);
    for (const warning of report.warnings) lines.push(`  • ${warning}`);
  }
  lines.push('');
  if (report.ok) {
    lines.push(
      `✓ نجح التحقق: ${report.stats.apps} تطبيقات، ${report.stats.versions} إصدارًا، ${report.stats.urls} رابط HTTPS فريد، ${report.stats.checksums} بصمة SHA-256.`,
    );
  } else {
    lines.push(`✖ فشل التحقق: ${report.errors.length} خطأ. أصلح المشكلات أعلاه ثم أعد تشغيل الأمر.`);
  }
  return `${lines.join('\n')}\n`;
}

async function main() {
  let options;
  try {
    options = parseValidateArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`✖ ${error.message}`);
    process.exitCode = 1;
    return;
  }
  if (options.help) {
    console.log(HELP);
    return;
  }
  const report = await validateFeeds({
    baseUrl: options.baseUrl,
    online: options.online,
    verifySha256: options.verifySha256,
    logger: (line) => console.log(line),
  });
  const output = renderReport(report);
  await new Promise((resolve) => process.stdout.write(output, resolve));
  // إنهاء صريح حتى لا تؤخر اتصالات keep-alive الخاملة من فحوص الروابط خروج الأمر.
  process.exit(report.ok ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
