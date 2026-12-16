import { test } from 'node:test';
import assert from 'node:assert/strict';
import { processRecord } from '../src/processor/process-record.js';
import { processTemperature, toCelsius } from '../src/processor/processors/temperature.js';
import { processHumidity } from '../src/processor/processors/humidity.js';
import { processLight, classifyLux } from '../src/processor/processors/light.js';
import { processCamera } from '../src/processor/processors/camera.js';
import { PoisonMessageError, TransientError } from '../src/shared/errors.js';
import { createMemoryDb, createMemoryRaw, createMemoryObjects } from '../local/memory-store.js';

const msg = (over = {}) => ({
  sensor_id: 'temp-1', sensor_type: 'temperature', value: 21, unit: 'C',
  location: { lat: 49.84, lon: 24.03 }, measured_at: '2026-12-16T10:00:00.000Z', ...over,
});
const record = (m, id = 'msg-1') => ({ messageId: id, body: JSON.stringify(m), attributes: { ApproximateReceiveCount: '1' } });
const deps = () => ({ db: createMemoryDb(), raw: createMemoryRaw(), objects: createMemoryObjects() });


test('температура: перерахунок одиниць C/F/K', () => {
  assert.equal(toCelsius(212, 'F'), 100);
  assert.equal(toCelsius(273.15, 'K'), 0);
  assert.equal(processTemperature(msg(), null).value_si, 294.15);
  assert.equal(processTemperature(msg({ value: 69.8, unit: 'F' }), null).value_si, 294.15);
});

test('температура: стрибок більше 5 °C від попереднього -> аномалія', () => {
  const r = processTemperature(msg({ value: 30 }), { value_si: 294.15 });
  assert.equal(r.delta, 9);
  assert.equal(r.status, 'anomaly');
  assert.equal(r.anomaly_reason, 'spike');
});

test('температура: поза робочим діапазоном -> аномалія; нижче абсолютного нуля -> poison', () => {
  assert.equal(processTemperature(msg({ value: 100 }), null).anomaly_reason, 'out_of_range');
  assert.throws(() => processTemperature(msg({ value: -300 }), null), PoisonMessageError);
});

test('вологість: частка, рівень комфорту, стрибок, неможливе значення', () => {
  const r = processHumidity(msg({ sensor_type: 'humidity', value: 75, unit: '%' }), { value_si: 0.5 });
  assert.equal(r.value_si, 0.75);
  assert.equal(r.category, 'humid');
  assert.equal(r.delta, 25);
  assert.equal(r.anomaly_reason, 'spike');
  assert.throws(() => processHumidity(msg({ value: 120 }), null), PoisonMessageError);
});

test('освітленість: класифікація і відносний стрибок', () => {
  assert.equal(classifyLux(5), 'dark');
  assert.equal(classifyLux(500), 'indoor');
  assert.equal(processLight(msg({ value: 2000 }), { value_si: 400 }).anomaly_reason, 'spike');
  assert.equal(processLight(msg({ value: 450 }), { value_si: 400 }).status, 'ok');
  assert.equal(processLight(msg({ value: 4 }), { value_si: 1 }).status, 'ok');
});

test('камера: немає об\'єкта -> TransientError, завеликий -> аномалія', () => {
  const cam = msg({ sensor_type: 'camera', value: 1000, unit: 'B', object_key: 'camera/temp-1/a.png' });
  assert.throws(() => processCamera(cam, null, null), TransientError);
  assert.equal(processCamera(cam, null, { size: 2_000_000, contentType: 'image/png' }).anomaly_reason, 'image_too_large');
  assert.equal(processCamera(cam, null, { size: 1000, contentType: 'image/png' }).status, 'ok');
});


test('ІДЕМПОТЕНТНІСТЬ: повторна доставка того самого повідомлення не створює дубля', async () => {
  const d = deps();
  const first = await processRecord(record(msg(), 'msg-1'), d);
  const again = await processRecord(record(msg(), 'msg-1'), d);
  const resent = await processRecord(record(msg(), 'msg-2'), d);
  assert.equal(first.inserted, true);
  assert.equal(again.inserted, false);
  assert.equal(resent.inserted, false);
  assert.equal(d.db.rows.size, 1);
  assert.equal(d.raw.items.size, 1);
});

test('delta рахується від попереднього за часом вимірювання', async () => {
  const d = deps();
  await processRecord(record(msg({ value: 20, measured_at: '2026-12-16T10:00:00.000Z' }), 'a'), d);
  const r = await processRecord(record(msg({ value: 21.5, measured_at: '2026-12-16T10:00:00.050Z' }), 'b'), d);
  assert.equal(r.delta, 1.5);
});

test('час нормалізується: 10:00:00Z і 10:00:00.000Z — те саме вимірювання', async () => {
  const d = deps();
  await processRecord(record(msg({ measured_at: '2026-12-16T10:00:00Z' }), 'a'), d);
  const r = await processRecord(record(msg({ measured_at: '2026-12-16T10:00:00.000Z' }), 'b'), d);
  assert.equal(r.inserted, false);
});

test('зіпсоване тіло -> PoisonMessageError', async () => {
  await assert.rejects(processRecord({ messageId: 'x', body: 'not json' }, deps()), PoisonMessageError);
  await assert.rejects(processRecord(record({ ...msg(), sensor_type: 'pressure' }), deps()), PoisonMessageError);
});

test('камера: повідомлення обробляється лише коли файл є в сховищі', async () => {
  const d = deps();
  const cam = msg({ sensor_id: 'cam-1', sensor_type: 'camera', value: 1234, unit: 'B', object_key: 'camera/cam-1/x.png' });
  await assert.rejects(processRecord(record(cam), d), TransientError);
  d.objects.objects.set('camera/cam-1/x.png', { size: 1234, contentType: 'image/png' });
  const r = await processRecord(record(cam), d);
  assert.equal(r.inserted, true);
  assert.equal(r.status, 'ok');
});
