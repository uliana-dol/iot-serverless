import { nextValue } from './generator.js';
import { postJson } from './http.js';

export function buildMessage(sensor, value, measuredAt = new Date()) {
  return {
    sensor_id: sensor.id,
    sensor_type: sensor.type,
    value: Number(value.toFixed(2)),
    unit: sensor.unit,
    location: { lat: sensor.lat, lon: sensor.lon },
    measured_at: measuredAt.toISOString(),
  };
}

export function startSensor(sensor, cfg, stats, log = console) {
  const url = `${cfg.apiBaseUrl}/ingest`;
  let value = sensor.base;
  let inflight = 0;

  const timer = setInterval(() => {
    const reading = nextValue(value, sensor, cfg.anomalyRate);
    value = reading.next;

    if (inflight >= cfg.maxInflight) {
      stats.skipped++;
      return;
    }

    const msg = buildMessage(sensor, reading.reported);
    inflight++;
    stats.inflight++;

    postJson(url, msg, {
      apiKey: cfg.apiKey,
      timeoutMs: cfg.requestTimeoutMs,
      retries: cfg.retries,
      onRetry: () => stats.retried++,
    })
      .then(({ status, body }) => {
        stats.record(status, sensor.id);
        if (status !== 202 && stats.byStatus[String(status)] <= 3) {
          log.warn(`[${sensor.id}] HTTP ${status}: ${JSON.stringify(body)}`);
        }
      })
      .finally(() => {
        inflight--;
        stats.inflight--;
      });
  }, sensor.interval_ms);

  return () => clearInterval(timer);
}
