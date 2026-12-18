const RETRYABLE = new Set([429, 500, 502, 503, 504]);

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const backoff = attempt => 250 * 2 ** (attempt - 1);

/**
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
        await sleep(backoff(attempt));
        continue;
      }
      let parsed = null;
      try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
      return { status: res.status, body: parsed, attempts: attempt };
    } catch (err) {
      if (attempt <= retries) {
        onRetry?.();
        await sleep(backoff(attempt));
        continue;
      }
      return { status: 'network', body: err.name === 'TimeoutError' ? 'timeout' : err.message, attempts: attempt };
    }
  }
}
