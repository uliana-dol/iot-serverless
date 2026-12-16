const RETRYABLE = new Set([429, 500, 502, 503, 504]);

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Надсилає JSON. Повторює запит при мережевій помилці або 429/5xx.
 * Повторюється те саме тіло (той самий measured_at), тож дубль у черзі можливий,
 * і саме тому обробник має бути ідемпотентним.
 * @returns {Promise<{status: number|'network', body: any, attempts: number}>}
 */
export async function postJson(url, payload, { apiKey, timeoutMs, retries, onRetry }) {
  const body = JSON.stringify(payload);
  let attempt = 0;
  while (true) {
    attempt++;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': apiKey },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await res.text();
      if (RETRYABLE.has(res.status) && attempt <= retries) {
        onRetry?.();
        await sleep(100 * attempt);
        continue;
      }
      let parsed = null;
      try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
      return { status: res.status, body: parsed, attempts: attempt };
    } catch (err) {
      if (attempt <= retries) {
        onRetry?.();
        await sleep(100 * attempt);
        continue;
      }
      return { status: 'network', body: err.name === 'TimeoutError' ? 'timeout' : err.message, attempts: attempt };
    }
  }
}
