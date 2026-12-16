import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { validateMeasurement } from '../src/shared/validation.js';
import { hasValidApiKey, parseJsonBody, MAX_BODY_BYTES } from '../src/shared/http.js';
import { parseHistoryParams } from '../src/shared/history-params.js';
import { processRecord } from '../src/processor/process-record.js';
import { buildObjectKey } from '../src/upload-url/key.js';
import { createMemoryDb, createMemoryRaw, createMemoryObjects } from './memory-store.js';

const PORT = Number(process.env.PORT ?? 8080);
const API_KEY = process.env.API_KEY ?? 'dev-key';
const MAX_UPLOAD = 1024 * 1024;

const db = createMemoryDb();
const raw = createMemoryRaw();
const objects = createMemoryObjects();
const counters = { accepted: 0, rejected: 0, unauthorized: 0, processed: 0, duplicates: 0, anomalies: 0, failed: 0 };

function reply(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function enqueue(messageId, body) {
  setImmediate(async () => {
    try {
      const r = await processRecord({ messageId, body }, { db, raw, objects });
      counters.processed++;
      if (!r.inserted) counters.duplicates++;
      if (r.status === 'anomaly') {
        counters.anomalies++;
        console.log(`[processor] ANOMALY ${r.sensor_id} value=${r.value} delta=${r.delta} reason=${r.anomaly_reason}`);
      }
    } catch (err) {
      counters.failed++;
      console.log(`[processor] FAILED ${messageId}: ${err.message} (у хмарі — повтор, потім DLQ)`);
    }
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const event = { headers: { 'x-api-key': req.headers['x-api-key'] } };

  if (req.method === 'PUT' && url.pathname.startsWith('/_upload/')) {
    const key = decodeURIComponent(url.pathname.slice('/_upload/'.length));
    const body = await readBody(req, MAX_UPLOAD);
    if (!body) return reply(res, 413, { error: 'too_large' });
    objects.objects.set(key, { size: body.length, contentType: req.headers['content-type'] ?? '' });
    res.writeHead(200).end();
    return;
  }

  if (!hasValidApiKey(event, API_KEY)) {
    counters.unauthorized++;
    return reply(res, 401, { error: 'invalid_api_key' });
  }

  if (req.method === 'POST' && url.pathname === '/ingest') {
    const buf = await readBody(req, MAX_BODY_BYTES);
    if (!buf) return reply(res, 413, { error: 'payload_too_large', max_bytes: MAX_BODY_BYTES });
    const parsed = parseJsonBody({ body: buf.toString('utf8') });
    if (!parsed.ok) { counters.rejected++; return reply(res, parsed.response.statusCode, JSON.parse(parsed.response.body)); }
    const errors = validateMeasurement(parsed.data);
    if (errors.length) { counters.rejected++; return reply(res, 400, { error: 'validation_failed', details: errors }); }
    counters.accepted++;
    const messageId = randomUUID();
    reply(res, 202, { message_id: messageId, status: 'queued' });
    enqueue(messageId, parsed.raw);
    return;
  }

  if (req.method === 'POST' && url.pathname === '/camera/upload-url') {
    const buf = await readBody(req, MAX_BODY_BYTES);
    const parsed = buf && parseJsonBody({ body: buf.toString('utf8') });
    if (!parsed?.ok) return reply(res, 400, { error: 'invalid_json' });
    const { sensor_id: sensorId, content_type: contentType = 'image/png' } = parsed.data;
    const objectKey = buildObjectKey(sensorId, contentType);
    return reply(res, 200, {
      upload_url: `http://${req.headers.host}/_upload/${encodeURIComponent(objectKey)}`,
      object_key: objectKey, method: 'PUT', expires_in: 300, max_bytes: MAX_UPLOAD,
    });
  }

  const m = url.pathname.match(/^\/sensors\/([^/]+)\/history$/);
  if (req.method === 'GET' && m) {
    const parsed = parseHistoryParams({ sensor_id: decodeURIComponent(m[1]) }, Object.fromEntries(url.searchParams));
    if (!parsed.ok) return reply(res, 400, { error: 'invalid_parameters', details: parsed.errors });
    const items = db.history(parsed.params).map(r => ({
      sensor_id: r.sensor_id, sensor_type: r.sensor_type, value: r.value, unit: r.unit,
      value_si: r.value_si, unit_si: r.unit_si, delta: r.delta, status: r.status,
      anomaly_reason: r.anomaly_reason, category: r.category,
      location: { lat: r.lat, lon: r.lon }, measured_at: r.measured_at.toISOString(),
      ...(r.object_key ? { object_key: r.object_key, image_url: `http://${req.headers.host}/_upload/${encodeURIComponent(r.object_key)}` } : {}),
    }));
    return reply(res, 200, items);
  }

  reply(res, 404, { error: 'not_found' });
});

server.listen(PORT, () => {
  console.log(`[local] приймач: http://localhost:${PORT}/ingest   ключ: ${API_KEY}`);
});
setInterval(() => console.log(`[local] ${JSON.stringify(counters)} rows=${db.rows.size}`), 5000).unref();
