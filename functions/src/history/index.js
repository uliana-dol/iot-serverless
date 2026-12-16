import { getPool } from '../shared/db.js';
import { createRawStore } from '../shared/raw-store.js';
import { presignRead, READ_URL_TTL_SEC } from '../shared/objects.js';
import { json, hasValidApiKey, unauthorized } from '../shared/http.js';
import { parseHistoryParams } from '../shared/history-params.js';
import { log } from '../shared/log.js';

const pool = getPool();
const rawStore = process.env.RAW_TABLE ? createRawStore(process.env.RAW_TABLE) : null;

async function fromRds({ sensorId, from, to, limit }) {
  const [rows] = await pool.query(
    `SELECT sensor_id, sensor_type, value, unit, value_si, unit_si, delta, status, anomaly_reason,
            category, object_key, lat, lon, measured_at, processed_at
       FROM measurements
      WHERE sensor_id = ? AND measured_at BETWEEN ? AND ?
      ORDER BY measured_at DESC
      LIMIT ?`,
    [sensorId, from, to, limit],
  );
  return rows.map(r => ({
    sensor_id: r.sensor_id,
    sensor_type: r.sensor_type,
    value: r.value,
    unit: r.unit,
    value_si: r.value_si,
    unit_si: r.unit_si,
    delta: r.delta,
    status: r.status,
    anomaly_reason: r.anomaly_reason,
    category: r.category,
    location: { lat: r.lat, lon: r.lon },
    measured_at: r.measured_at.toISOString(),
    processed_at: r.processed_at.toISOString(),
    ...(r.object_key ? { object_key: r.object_key } : {}),
  }));
}

async function fromDynamo(params) {
  const items = await rawStore.history(params);
  return items.map(i => ({
    sensor_id: i.sensor_id,
    sensor_type: i.sensor_type,
    value: i.value,
    unit: i.unit,
    location: i.location,
    measured_at: i.measured_at,
    ingested_at: i.ingested_at,
    ...(i.object_key ? { object_key: i.object_key } : {}),
  }));
}

export const handler = async (event) => {
  if (!hasValidApiKey(event)) return unauthorized();

  const parsed = parseHistoryParams(event.pathParameters, event.queryStringParameters);
  if (!parsed.ok) return json(400, { error: 'invalid_parameters', details: parsed.errors });
  const p = parsed.params;

  if (p.source === 'dynamodb' && !rawStore) {
    return json(400, { error: 'invalid_parameters', details: ['source=dynamodb is not configured'] });
  }

  try {
    const started = Date.now();
    const items = p.source === 'dynamodb' ? await fromDynamo(p) : await fromRds(p);

    for (const item of items) {
      if (item.object_key) {
        item.image_url = await presignRead({ bucket: process.env.IMAGES_BUCKET, key: item.object_key });
        item.image_url_expires_in = READ_URL_TTL_SEC;
      }
    }

    log('info', 'history_served', { sensor_id: p.sensorId, source: p.source, count: items.length, duration_ms: Date.now() - started });
    return json(200, items, { 'x-data-source': p.source, 'x-result-count': String(items.length) });
  } catch (err) {
    log('error', 'history_failed', { sensor_id: p.sensorId, source: p.source, error: err.message });
    return json(500, { error: 'internal_error' });
  }
};
