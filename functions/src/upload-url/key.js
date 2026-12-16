import { randomUUID } from 'node:crypto';

export const EXTENSIONS = { 'image/png': 'png', 'image/jpeg': 'jpg' };

export function buildObjectKey(sensorId, contentType, now = new Date()) {
  const iso = now.toISOString();
  const [y, m, d] = iso.slice(0, 10).split('-');
  const stamp = iso.replace(/[-:.]/g, '');
  const ext = EXTENSIONS[contentType] ?? 'bin';
  return `camera/${sensorId}/${y}/${m}/${d}/${stamp}-${randomUUID().slice(0, 8)}.${ext}`;
}
