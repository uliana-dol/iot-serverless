import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateMeasurement } from '../src/shared/validation.js';
import { hasValidApiKey, parseJsonBody } from '../src/shared/http.js';
import { parseHistoryParams } from '../src/shared/history-params.js';

const NOW = Date.parse('2026-12-16T10:00:00Z');
const valid = () => ({
  sensor_id: 'temp-lviv-01', sensor_type: 'temperature', value: 21.4, unit: 'C',
  location: { lat: 49.84, lon: 24.03 }, measured_at: '2026-12-16T09:59:59.123Z',
});
const check = m => validateMeasurement(m, { now: NOW });

test('валідне повідомлення проходить', () => {
  assert.deepEqual(check(valid()), []);
});

test('невідомий sensor_type відхиляється', () => {
  assert.match(check({ ...valid(), sensor_type: 'pressure' }).join(), /sensor_type/);
});

test('value рядком відхиляється', () => {
  assert.match(check({ ...valid(), value: '21.4' }).join(), /value/);
});

test('широта поза межами відхиляється', () => {
  assert.match(check({ ...valid(), location: { lat: 200, lon: 24 } }).join(), /location.lat/);
});

test('відсутній location відхиляється', () => {
  const m = valid();
  delete m.location;
  assert.match(check(m).join(), /location/);
});

test('час без Z і неіснуюча дата відхиляються', () => {
  assert.match(check({ ...valid(), measured_at: '2026-12-16T10:00:00' }).join(), /measured_at/);
  assert.match(check({ ...valid(), measured_at: '2026-13-45T10:00:00Z' }).join(), /measured_at/);
});

test('час далеко в майбутньому відхиляється', () => {
  assert.match(check({ ...valid(), measured_at: '2026-12-16T11:00:00Z' }).join(), /future/);
});

test('одиниця, що не відповідає типу, відхиляється', () => {
  assert.match(check({ ...valid(), unit: 'lux' }).join(), /unit/);
});

test('повертаються ВСІ помилки, а не лише перша', () => {
  assert.equal(check({ ...valid(), sensor_type: 'x', value: null, measured_at: 'вчора' }).length, 3);
});

test('камера вимагає object_key з префіксом camera/<sensor_id>/', () => {
  const cam = { ...valid(), sensor_id: 'cam1', sensor_type: 'camera', unit: 'B', value: 1000 };
  assert.match(check(cam).join(), /object_key/);
  assert.deepEqual(check({ ...cam, object_key: 'camera/cam1/2026/12/16/a.png' }), []);
  assert.match(check({ ...cam, object_key: 'camera/other/a.png' }).join(), /object_key/);
});

test('тіло не-об\'єкт відхиляється', () => {
  assert.deepEqual(check([1, 2]), ['body must be a JSON object']);
  assert.deepEqual(check(null), ['body must be a JSON object']);
});

test('перевірка ключа API', () => {
  assert.equal(hasValidApiKey({ headers: { 'x-api-key': 'secret' } }, 'secret'), true);
  assert.equal(hasValidApiKey({ headers: { 'x-api-key': 'wrong' } }, 'secret'), false);
  assert.equal(hasValidApiKey({ headers: {} }, 'secret'), false);
  assert.equal(hasValidApiKey({ headers: { 'x-api-key': '' } }, ''), false);
});

test('розбір тіла: невалідний JSON -> 400, завелике -> 413, base64 декодується', () => {
  assert.equal(parseJsonBody({ body: '{oops' }).response.statusCode, 400);
  assert.equal(parseJsonBody({ body: 'x'.repeat(20_000) }).response.statusCode, 413);
  const b64 = Buffer.from('{"a":1}').toString('base64');
  assert.deepEqual(parseJsonBody({ body: b64, isBase64Encoded: true }).data, { a: 1 });
});

test('параметри історії: значення за замовчуванням', () => {
  const now = new Date('2026-12-16T10:00:00Z');
  const r = parseHistoryParams({ sensor_id: 't1' }, null, now);
  assert.equal(r.ok, true);
  assert.equal(r.params.limit, 100);
  assert.equal(r.params.source, 'rds');
  assert.equal(r.params.to.toISOString(), '2026-12-16T10:00:00.000Z');
  assert.equal(r.params.from.toISOString(), '2026-12-15T10:00:00.000Z');
});

test('параметри історії: помилки збираються разом', () => {
  const r = parseHistoryParams({ sensor_id: 't1' }, { from: '2026-12-16T10:00:00Z', to: '2026-12-16T09:00:00Z', limit: '5000', source: 'redis' });
  assert.equal(r.ok, false);
  assert.equal(r.errors.length, 3);
});
