import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, ConfigError } from '../src/config.js';
import { nextValue } from '../src/generator.js';
import { buildMessage } from '../src/sensor.js';
import { syntheticFrame } from '../src/png.js';

const sensors = () => [
  { id: 't1', type: 'temperature', unit: 'C', interval_ms: 50, lat: 49.8, lon: 24, base: 21, noise: 0.3, min: -40, max: 85 },
  { id: 'h1', type: 'humidity', unit: '%', interval_ms: 70, lat: 49.8, lon: 24, base: 55, noise: 1, min: 0, max: 100 },
  { id: 'l1', type: 'light', unit: 'lux', interval_ms: 100, lat: 49.8, lon: 24, base: 400, noise: 25, min: 0, max: 100000 },
  { id: 'c1', type: 'camera', unit: 'B', interval_sec: 15, lat: 49.8, lon: 24 },
];
const env = (extra = {}) => ({ API_BASE_URL: 'http://localhost:8080/', API_KEY: 'k', ...extra });

test('коректна конфігурація завантажується, слеш у кінці адреси прибирається', () => {
  const cfg = loadConfig(env(), sensors());
  assert.equal(cfg.apiBaseUrl, 'http://localhost:8080');
  assert.equal(cfg.sensors.length, 4);
});

test('інтервал менше 20 мс відхиляється', () => {
  assert.throws(() => loadConfig(env({ INTERVAL_TEMPERATURE_MS: '10' }), sensors()), ConfigError);
});

test('інтервал більше 100 мс відхиляється', () => {
  const s = sensors();
  s[2].interval_ms = 150;
  assert.throws(() => loadConfig(env(), s), /interval_ms=150/);
});

test('без API_KEY емулятор не стартує', () => {
  assert.throws(() => loadConfig({ API_BASE_URL: 'http://x' }, sensors()), /API_KEY/);
});

test('період камери поза 10..30 с відхиляється, а CAMERA_ENABLED=false її вимикає', () => {
  assert.throws(() => loadConfig(env({ CAMERA_INTERVAL_SEC: '5' }), sensors()), /interval_sec=5/);
  const cfg = loadConfig(env({ CAMERA_ENABLED: 'false', CAMERA_INTERVAL_SEC: '5' }), sensors());
  assert.equal(cfg.sensors.some(s => s.type === 'camera'), false);
});

test('генератор тримає значення в межах [min, max]', () => {
  const s = sensors()[1];
  let v = s.base;
  for (let i = 0; i < 10_000; i++) {
    const r = nextValue(v, s, 0.05);
    v = r.next;
    assert.ok(r.reported >= s.min && r.reported <= s.max);
  }
});

test('повідомлення має всі обов\'язкові поля і час у UTC', () => {
  const msg = buildMessage(sensors()[0], 21.456, new Date('2026-12-16T10:00:00.123Z'));
  assert.deepEqual(msg, {
    sensor_id: 't1', sensor_type: 'temperature', value: 21.46, unit: 'C',
    location: { lat: 49.8, lon: 24 }, measured_at: '2026-12-16T10:00:00.123Z',
  });
});

test('синтетичний кадр — валідний PNG розміром до 1 МБ', () => {
  const png = syntheticFrame(0);
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.ok(png.length > 10_000 && png.length <= 1024 * 1024);
});
