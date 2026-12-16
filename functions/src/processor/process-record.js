import { validateMeasurement } from '../shared/validation.js';
import { PoisonMessageError } from '../shared/errors.js';
import { PROCESSORS } from './processors/index.js';

/**
 * @param {{ messageId: string, body: string, attributes?: object }} record
 * @param {{
 *   db: { getPrevious(sensorId, measuredAt): Promise<{value_si:number}|null>, insert(row): Promise<{inserted:boolean}> },
 *   raw?: { put(item): Promise<{inserted:boolean}> },
 *   objects?: { head(key): Promise<{size:number, contentType:string}|null> },
 * }} deps
 */
export async function processRecord(record, deps) {
  let m;
  try {
    m = JSON.parse(record.body);
  } catch {
    throw new PoisonMessageError('message body is not valid JSON');
  }
  const errors = validateMeasurement(m, { checkFuture: false });
  if (errors.length) throw new PoisonMessageError(`invalid message: ${errors.join('; ')}`);

  const measuredAt = new Date(m.measured_at);
  const measuredAtIso = measuredAt.toISOString();

  let rawInserted = null;
  if (deps.raw) {
    const res = await deps.raw.put({
      sensor_id: m.sensor_id,
      measured_at: measuredAtIso,
      sensor_type: m.sensor_type,
      value: m.value,
      unit: m.unit,
      location: { lat: m.location.lat, lon: m.location.lon },
      ...(m.object_key ? { object_key: m.object_key } : {}),
      message_id: record.messageId,
      raw_body: record.body,
    });
    rawInserted = res.inserted;
  }

  const process = PROCESSORS[m.sensor_type];
  const objectInfo = m.sensor_type === 'camera' ? await deps.objects.head(m.object_key) : undefined;
  const previous = m.sensor_type === 'camera' ? null : await deps.db.getPrevious(m.sensor_id, measuredAt);
  const result = process(m, previous, objectInfo);

  const { inserted } = await deps.db.insert({
    sensor_id: m.sensor_id,
    sensor_type: m.sensor_type,
    value: m.value,
    unit: m.unit,
    ...result,
    object_key: m.object_key ?? null,
    lat: m.location.lat,
    lon: m.location.lon,
    measured_at: measuredAt,
    message_id: record.messageId,
  });

  return {
    sensor_id: m.sensor_id,
    sensor_type: m.sensor_type,
    measured_at: measuredAtIso,
    inserted,
    raw_inserted: rawInserted,
    status: result.status,
    anomaly_reason: result.anomaly_reason,
    value: m.value,
    delta: result.delta,
  };
}
