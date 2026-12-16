import { createHash, timingSafeEqual } from 'node:crypto';

export const MAX_BODY_BYTES = 16 * 1024;

export function json(statusCode, body, headers = {}) {
  return {
    statusCode,
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  };
}

const sha256 = s => createHash('sha256').update(String(s)).digest();


export function hasValidApiKey(event, expected = process.env.API_KEY) {
  const provided = event?.headers?.['x-api-key'];
  if (!expected || typeof provided !== 'string' || provided.length === 0) return false;
  return timingSafeEqual(sha256(provided), sha256(expected));
}

export function unauthorized() {
  return json(401, { error: 'invalid_api_key', message: 'Missing or invalid x-api-key header' });
}

/** @returns {{ ok: true, raw: string, data: any } | { ok: false, response: object }} */
export function parseJsonBody(event) {
  let raw = event?.body ?? '';
  if (event?.isBase64Encoded) raw = Buffer.from(raw, 'base64').toString('utf8');
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) {
    return { ok: false, response: json(413, { error: 'payload_too_large', max_bytes: MAX_BODY_BYTES }) };
  }
  try {
    return { ok: true, raw, data: JSON.parse(raw) };
  } catch {
    return { ok: false, response: json(400, { error: 'invalid_json', message: 'Body must be valid JSON' }) };
  }
}
