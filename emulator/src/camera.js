import { postJson } from './http.js';
import { syntheticFrame } from './png.js';
import { buildMessage } from './sensor.js';

const CONTENT_TYPE = 'image/png';

export async function captureAndSend(sensor, cfg, stats, log = console) {
  const measuredAt = new Date();
  const image = syntheticFrame(measuredAt.getTime());

  const presign = await postJson(`${cfg.apiBaseUrl}/camera/upload-url`, {
    sensor_id: sensor.id,
    content_type: CONTENT_TYPE,
    size_bytes: image.length,
  }, { apiKey: cfg.apiKey, timeoutMs: cfg.requestTimeoutMs, retries: cfg.retries });

  if (presign.status !== 200) {
    stats.camera.failed++;
    log.warn(`[${sensor.id}] upload-url HTTP ${presign.status}: ${JSON.stringify(presign.body)}`);
    return;
  }
  const { upload_url: uploadUrl, object_key: objectKey } = presign.body;

  try {
    const put = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'content-type': CONTENT_TYPE },
      body: image,
      signal: AbortSignal.timeout(cfg.requestTimeoutMs * 3),
    });
    await put.text();
    if (!put.ok) {
      stats.camera.failed++;
      log.warn(`[${sensor.id}] PUT до сховища: HTTP ${put.status}`);
      return;
    }
  } catch (err) {
    stats.camera.failed++;
    log.warn(`[${sensor.id}] PUT до сховища: ${err.message}`);
    return;
  }

  const msg = { ...buildMessage(sensor, image.length, measuredAt), object_key: objectKey };
  const res = await postJson(`${cfg.apiBaseUrl}/ingest`, msg, {
    apiKey: cfg.apiKey, timeoutMs: cfg.requestTimeoutMs, retries: cfg.retries,
    onRetry: () => stats.retried++,
  });
  stats.record(res.status, sensor.id);
  if (res.status === 202) {
    stats.camera.uploaded++;
    stats.camera.bytes += image.length;
    log.log(`[${sensor.id}] знімок ${image.length} Б -> ${objectKey}`);
  } else {
    stats.camera.failed++;
    log.warn(`[${sensor.id}] ingest HTTP ${res.status}: ${JSON.stringify(res.body)}`);
  }
}

export function startCamera(sensor, cfg, stats, log = console) {
  let busy = false;
  const tick = async () => {
    if (busy) { stats.skipped++; return; }
    busy = true;
    stats.inflight++;
    try {
      await captureAndSend(sensor, cfg, stats, log);
    } catch (err) {
      stats.camera.failed++;
      log.warn(`[${sensor.id}] ${err.message}`);
    } finally {
      busy = false;
      stats.inflight--;
    }
  };
  const first = setTimeout(tick, 2000);
  const timer = setInterval(tick, sensor.interval_sec * 1000);
  return () => { clearTimeout(first); clearInterval(timer); };
}
