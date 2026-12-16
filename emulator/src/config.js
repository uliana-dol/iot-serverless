import { readFileSync } from 'node:fs';

export const SCALAR_TYPES = ['temperature', 'humidity', 'light'];
export const INTERVAL_MS = { min: 20, max: 100 };
export const CAMERA_INTERVAL_SEC = { min: 10, max: 30 };

export class ConfigError extends Error {
  constructor(errors) {
    super(`Помилки конфігурації:\n  - ${errors.join('\n  - ')}`);
    this.errors = errors;
  }
}

export function readSensorsFile(path) {
  const url = path ? path : new URL('../sensors.json', import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8'));
}

function num(env, name, fallback) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  return Number(raw);
}

function bool(env, name, fallback) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).toLowerCase());
}

export function loadConfig(env = process.env, sensorsFromFile = readSensorsFile(env.SENSORS_FILE)) {
  const errors = [];

  const apiBaseUrl = (env.API_BASE_URL ?? '').replace(/\/+$/, '');
  const apiKey = env.API_KEY ?? '';
  if (!apiBaseUrl) errors.push('API_BASE_URL не задано');
  else {
    try { new URL(apiBaseUrl); } catch { errors.push(`API_BASE_URL не є коректною адресою: ${apiBaseUrl}`); }
  }
  if (!apiKey) errors.push('API_KEY не задано');

  const durationSec = num(env, 'RUN_DURATION_SEC', 600);
  if (!Number.isInteger(durationSec) || durationSec < 1 || durationSec > 3600) {
    errors.push('RUN_DURATION_SEC має бути цілим числом 1..3600');
  }

  const anomalyRate = num(env, 'ANOMALY_RATE', 0.01);
  if (!(anomalyRate >= 0 && anomalyRate <= 1)) errors.push('ANOMALY_RATE має бути в межах 0..1');

  const requestTimeoutMs = num(env, 'REQUEST_TIMEOUT_MS', 5000);
  const maxInflight = num(env, 'MAX_INFLIGHT', 20);
  const retries = num(env, 'RETRIES', 1);
  const statsIntervalSec = num(env, 'STATS_INTERVAL_SEC', 5);
  if (!(requestTimeoutMs > 0)) errors.push('REQUEST_TIMEOUT_MS має бути > 0');
  if (!(Number.isInteger(maxInflight) && maxInflight > 0)) errors.push('MAX_INFLIGHT має бути цілим > 0');
  if (!(Number.isInteger(retries) && retries >= 0 && retries <= 3)) errors.push('RETRIES має бути 0..3');
  if (!(statsIntervalSec > 0)) errors.push('STATS_INTERVAL_SEC має бути > 0');

  const cameraEnabled = bool(env, 'CAMERA_ENABLED', true);

  if (!Array.isArray(sensorsFromFile) || sensorsFromFile.length === 0) {
    errors.push('sensors.json має містити непорожній масив датчиків');
  }

  const sensors = [];
  const seenIds = new Set();
  for (const s of sensorsFromFile ?? []) {
    const sensor = { ...s };
    if (!sensor.id || seenIds.has(sensor.id)) {
      errors.push(`датчик без id або з повторним id: ${JSON.stringify(sensor.id)}`);
      continue;
    }
    seenIds.add(sensor.id);

    if (sensor.type === 'camera') {
      if (!cameraEnabled) continue;
      sensor.interval_sec = num(env, 'CAMERA_INTERVAL_SEC', sensor.interval_sec);
      if (!Number.isInteger(sensor.interval_sec) ||
          sensor.interval_sec < CAMERA_INTERVAL_SEC.min || sensor.interval_sec > CAMERA_INTERVAL_SEC.max) {
        errors.push(`${sensor.id}: interval_sec=${sensor.interval_sec}, дозволено ${CAMERA_INTERVAL_SEC.min}..${CAMERA_INTERVAL_SEC.max} с`);
      }
    } else if (SCALAR_TYPES.includes(sensor.type)) {
      const override = `INTERVAL_${sensor.type.toUpperCase()}_MS`;
      sensor.interval_ms = num(env, override, sensor.interval_ms);
      if (!Number.isInteger(sensor.interval_ms) ||
          sensor.interval_ms < INTERVAL_MS.min || sensor.interval_ms > INTERVAL_MS.max) {
        errors.push(`${sensor.id}: interval_ms=${sensor.interval_ms}, дозволено ${INTERVAL_MS.min}..${INTERVAL_MS.max} мс`);
      }
      for (const field of ['base', 'noise', 'min', 'max']) {
        if (!Number.isFinite(sensor[field])) errors.push(`${sensor.id}: поле ${field} має бути числом`);
      }
    } else {
      errors.push(`${sensor.id}: невідомий тип датчика "${sensor.type}"`);
      continue;
    }

    if (!(sensor.lat >= -90 && sensor.lat <= 90) || !(sensor.lon >= -180 && sensor.lon <= 180)) {
      errors.push(`${sensor.id}: некоректні координати`);
    }
    if (!sensor.unit) errors.push(`${sensor.id}: не задано unit`);
    sensors.push(sensor);
  }

  const scalarTypes = new Set(sensors.filter(s => s.type !== 'camera').map(s => s.type));
  if (scalarTypes.size < 3) errors.push('потрібні щонайменше три датчики різного типу');

  if (errors.length) throw new ConfigError(errors);

  return {
    apiBaseUrl, apiKey, durationSec, anomalyRate,
    requestTimeoutMs, maxInflight, retries, statsIntervalSec,
    cameraEnabled, sensors,
  };
}
