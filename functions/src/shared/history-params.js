import { SENSOR_ID_RE, isIsoUtc, MAX_FUTURE_SKEW_MS } from './validation.js';

export const DEFAULT_LIMIT = 100;
export const MAX_LIMIT = 1000;
export const DEFAULT_WINDOW_MS = 24 * 60 * 60 * 1000;
export const SOURCES = ['rds', 'dynamodb'];

/** @returns {{ ok: true, params: object } | { ok: false, errors: string[] }} */
export function parseHistoryParams(pathParameters = {}, query = {}, now = new Date()) {
  const errors = [];
  const sensorId = pathParameters?.sensor_id;
  if (typeof sensorId !== 'string' || !SENSOR_ID_RE.test(sensorId)) {
    errors.push('sensor_id must be 1-64 chars [A-Za-z0-9_-]');
  }

  const q = query ?? {};
  let to = new Date(now.getTime() + MAX_FUTURE_SKEW_MS);
  let windowEnd = now;
  if (q.to !== undefined) {
    if (isIsoUtc(q.to)) to = windowEnd = new Date(q.to);
    else errors.push('to must be ISO 8601 UTC, e.g. 2026-12-16T10:00:00Z');
  }
  let from = new Date(windowEnd.getTime() - DEFAULT_WINDOW_MS);
  if (q.from !== undefined) {
    if (isIsoUtc(q.from)) from = new Date(q.from);
    else errors.push('from must be ISO 8601 UTC, e.g. 2026-12-16T09:00:00Z');
  }
  if (from > to) errors.push('from must not be later than to');

  let limit = DEFAULT_LIMIT;
  if (q.limit !== undefined) {
    limit = Number(q.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
      errors.push(`limit must be an integer 1..${MAX_LIMIT}`);
    }
  }

  const source = q.source ?? 'rds';
  if (!SOURCES.includes(source)) errors.push(`source must be one of: ${SOURCES.join(', ')}`);

  if (errors.length) return { ok: false, errors };
  return { ok: true, params: { sensorId, from, to, limit, source } };
}
