#!/usr/bin/env node
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, readJsonFile, writeJsonFile } from './lib/io.mjs';
import { FORMATS } from './lib/schemas.mjs';
import { buildAllFeeds } from './lib/feeds.mjs';

const HELP = `الاستخدام: node scripts/build-feeds.mjs [--base-url <https://example.com>]

يبني catalog/loda-altstore.json و catalog/loda-feather-esign.json من
catalog/loda-master.json بعد التحقق الصارم من الجميع.

الخيارات:
  --base-url <url>   تجاوز meta.baseUrl (أو استخدم المتغير LODA_BASE_URL)
  -h, --help         عرض هذه المساعدة
`;

export function parseBuildArgs(argv) {
  const options = { baseUrl: undefined, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '-h' || arg === '--help') {
      options.help = true;
    } else if (arg === '--base-url') {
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

export async function runBuild({ root = ROOT, baseUrl, env = process.env } = {}) {
  const master = await readJsonFile(path.join(root, FORMATS.master.file), {
    label: FORMATS.master.file,
  });
  const built = buildAllFeeds(master, { baseUrl, env });

  const altstorePath = await writeJsonFile(path.join(root, FORMATS.altstore.file), built.altstore);
  const featherPath = await writeJsonFile(
    path.join(root, FORMATS.featherEsign.file),
    built.featherEsign,
  );

  return {
    ...built,
    files: { altstorePath, featherPath },
  };
}

async function main() {
  let options;
  try {
    options = parseBuildArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`✖ ${error.message}`);
    process.exitCode = 1;
    return;
  }
  if (options.help) {
    console.log(HELP);
    return;
  }

  try {
    const result = await runBuild({ baseUrl: options.baseUrl });
    console.log('✓ تم توليد المغذيات والتحقق منها بنجاح');
    console.log(`  الأساس: ${result.baseUrl}`);
    console.log(`  AltStore/SideStore: ${result.altstore.sourceURL}  (${result.altstore.apps.length} تطبيقات)`);
    console.log(
      `  Feather/ESign:      ${result.featherEsign.sourceURL}  (${result.featherEsign.apps.length} تطبيقات)`,
    );
    console.log(`  الملفات: ${path.relative(ROOT, result.files.altstorePath)}، ${path.relative(ROOT, result.files.featherPath)}`);
  } catch (error) {
    console.error(`✖ فشل توليد المغذيات:\n${error.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
