/**
 * Error type used by source adapters so aggregation can present Arabic,
 * actionable messages without leaking stack traces or tokens.
 */
export class SourceError extends Error {
  constructor(message, { status, cause, code } = {}) {
    super(message);
    this.name = 'SourceError';
    if (status !== undefined) this.status = status;
    if (cause !== undefined) this.cause = cause;
    if (code !== undefined) this.code = code;
  }
}

function describeNetworkError(error) {
  if (error?.name === 'AbortError' || error?.name === 'TimeoutError') return 'انتهت مهلة الاتصال';
  const code = error?.cause?.code || error?.code;
  const map = {
    ENOTFOUND: 'تعذّر العثور على الخادم (DNS)',
    ECONNREFUSED: 'رفض الخادم الاتصال',
    ECONNRESET: 'أُعيد ضبط الاتصال',
    ETIMEDOUT: 'انتهت مهلة الاتصال',
    CERT_HAS_EXPIRED: 'شهادة TLS للخادم منتهية الصلاحية',
    DEPTH_ZERO_SELF_SIGNED_CERT: 'شهادة TLS للخادم غير موثوقة',
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'تعذّر التحقق من شهادة TLS للخادم',
  };
  return map[code] ?? error?.message ?? 'خطأ شبكة غير معروف';
}

/**
 * Fetches JSON with a timeout and turns every failure mode into a clear
 * SourceError. Offline environments, rate limits and bad JSON are handled
 * explicitly instead of crashing the whole aggregation run.
 */
export async function fetchJson(
  url,
  {
    fetchImpl = globalThis.fetch,
    headers = {},
    timeoutMs = 20000,
    label = 'المصدر',
    method = 'GET',
  } = {},
) {
  if (typeof fetchImpl !== 'function') {
    throw new SourceError(`تعذّر جلب ${label}: بيئة التشغيل الحالية لا توفر fetch. استخدم Node.js 20 أو أحدث.`);
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new SourceError(`عنوان ${label} غير صالح: ${url}`);
  }
  if (parsed.protocol !== 'https:') {
    throw new SourceError(`عنوان ${label} يجب أن يستخدم HTTPS: ${url}`);
  }

  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      const error = new Error('انتهت مهلة الاتصال');
      error.name = 'TimeoutError';
      reject(error);
    }, timeoutMs);
  });
  let response;
  try {
    response = await Promise.race([
      fetchImpl(parsed.toString(), {
        method,
        headers: {
          accept: 'application/json',
          connection: 'close',
          'user-agent': 'LodaCatalogBuilder/1.0 (+https://github.com/)',
          ...headers,
        },
        redirect: 'follow',
        signal: controller.signal,
      }),
      timeout,
    ]);
  } catch (error) {
    throw new SourceError(
      `تعذّر الاتصال بـ${label} (${describeNetworkError(error)}). تحقّق من اتصالك بالإنترنت أو أعد المحاولة لاحقًا.`,
      { cause: error, code: error?.cause?.code || error?.code },
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    let bodyHint = '';
    try {
      const text = (await response.text()).slice(0, 300);
      if (text) bodyHint = ` — ${text.replace(/\s+/g, ' ')}`;
    } catch {
      /* body is optional */
    }
    const remaining = response.headers.get('x-ratelimit-remaining');
    const reset = response.headers.get('x-ratelimit-reset');
    let message = `فشل جلب ${label}: الخادم أعاد HTTP ${response.status}.${bodyHint}`;
    if ((response.status === 403 || response.status === 429) && remaining === '0') {
      const when = reset ? new Date(Number(reset) * 1000).toISOString() : 'وقت لاحق';
      message = `تم بلوغ حد طلبات الخادم لـ${label} (HTTP ${response.status}). أعد المحاولة بعد ${when} أو استخدم رمز وصول مناسبًا.${bodyHint}`;
    } else if (response.status === 404) {
      message = `لم يعثر ${label} على المورد المطلوب (HTTP 404). تحقّق من العنوان.${bodyHint}`;
    } else if (response.status === 401) {
      message = `رفض ${label} بيانات الاعتماد (HTTP 401). تحقّق من رمز الوصول إن وُجد.${bodyHint}`;
    } else if (response.status === 429) {
      message = `الخادم يطلب التمهّل (HTTP 429) من ${label}. أعد المحاولة لاحقًا.${bodyHint}`;
    } else if (response.status >= 500) {
      message = `الخادم الخاص بـ${label} يواجه عطلًا مؤقتًا (HTTP ${response.status}). أعد المحاولة لاحقًا.${bodyHint}`;
    }
    throw new SourceError(message, { status: response.status });
  }

  try {
    return await response.json();
  } catch (error) {
    throw new SourceError(
      `أعاد ${label} استجابة ليست JSON صالحًا. تحقّق من أن الرابط يشير إلى ملف مغذّى وليس صفحة ويب.`,
      { cause: error },
    );
  }
}
