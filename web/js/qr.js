import qrcode from '../vendor/qrcode-generator.mjs';

const QUIET_ZONE = 4;

/**
 * يبني نموذج مصفوفة QR خالصًا (بلا DOM) باستخدام مكتبة qrcode-generator
 * المرخّصة MIT. يُستخدم في الاختبارات وفي الرسم.
 */
export function buildQrModel(text, errorCorrection = 'M') {
  const value = String(text ?? '');
  if (!value) throw new Error('لا يمكن توليد رمز QR لنص فارغ.');
  if (!/^[MLQH]$/.test(errorCorrection)) throw new Error('مستوى تصحيح الخطأ غير صالح.');
  const qr = qrcode(0, errorCorrection);
  qr.addData(value);
  qr.make();
  const count = qr.getModuleCount();
  const rows = [];
  for (let row = 0; row < count; row += 1) {
    let bits = '';
    for (let col = 0; col < count; col += 1) bits += qr.isDark(row, col) ? '1' : '0';
    rows.push(bits);
  }
  return { count, rows, text: value, quietZone: QUIET_ZONE };
}

/**
 * يرسم الرمز كـ SVG أصلي عبر DOM (بلا innerHTML وبلا أنماط سطرية)، بخلفية
 * بيضاء عالية التباين ليبقى قابلًا للمسح في الوضعين الداكن والفاتح.
 */
export function renderQrSvg(text, { label = 'رمز QR', documentRef = document } = {}) {
  const { count, rows } = buildQrModel(text);
  const total = count + QUIET_ZONE * 2;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = documentRef.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${total} ${total}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  svg.setAttribute('class', 'qr-svg');
  svg.setAttribute('shape-rendering', 'crispEdges');

  const title = documentRef.createElementNS(ns, 'title');
  title.textContent = label;
  svg.append(title);

  const background = documentRef.createElementNS(ns, 'rect');
  background.setAttribute('width', String(total));
  background.setAttribute('height', String(total));
  background.setAttribute('fill', '#FFFFFF');
  svg.append(background);

  // نجمع الوحدات المتجاورة أفقيًا في مسار واحد لتقليل عدد العقد.
  let pathData = '';
  for (let row = 0; row < count; row += 1) {
    const bits = rows[row];
    let col = 0;
    while (col < count) {
      if (bits[col] !== '1') {
        col += 1;
        continue;
      }
      let run = 1;
      while (col + run < count && bits[col + run] === '1') run += 1;
      pathData += `M${col + QUIET_ZONE} ${row + QUIET_ZONE}h${run}v1h-${run}z`;
      col += run;
    }
  }
  const modules = documentRef.createElementNS(ns, 'path');
  modules.setAttribute('d', pathData);
  modules.setAttribute('fill', '#0B1220');
  svg.append(modules);

  return svg;
}
