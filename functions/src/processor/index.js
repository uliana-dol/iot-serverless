import { getPool } from '../shared/db.js';
import { createRawStore } from '../shared/raw-store.js';
import { headObject } from '../shared/objects.js';
import { log } from '../shared/log.js';
import { createRepository } from './repository.js';
import { processRecord } from './process-record.js';

const LOG_EACH = process.env.LOG_EACH_MESSAGE === 'true';

const deps = {
  db: createRepository(getPool()),
  raw: process.env.RAW_TABLE ? createRawStore(process.env.RAW_TABLE) : undefined,
  objects: { head: key => headObject({ bucket: process.env.IMAGES_BUCKET, key }) },
};

export const handler = async (event) => {
  const started = Date.now();
  const batchItemFailures = [];
  const summary = { received: event.Records.length, inserted: 0, duplicates: 0, anomalies: 0, failed: 0, by_type: {} };

  for (const record of event.Records) {
    const receiveCount = Number(record.attributes?.ApproximateReceiveCount ?? 1);
    try {
      const r = await processRecord(record, deps);
      summary.by_type[r.sensor_type] = (summary.by_type[r.sensor_type] ?? 0) + 1;
      if (r.inserted) summary.inserted++;
      else {
        summary.duplicates++;
        log('info', 'duplicate_skipped', { message_id: record.messageId, sensor_id: r.sensor_id, measured_at: r.measured_at, receive_count: receiveCount });
      }
      if (r.status === 'anomaly') {
        summary.anomalies++;
        log('warn', 'anomaly', { sensor_id: r.sensor_id, sensor_type: r.sensor_type, value: r.value, delta: r.delta, reason: r.anomaly_reason, measured_at: r.measured_at });
      } else if (LOG_EACH) {
        log('info', 'processed', r);
      }
    } catch (err) {
      summary.failed++;
      batchItemFailures.push({ itemIdentifier: record.messageId });
      log('error', 'record_failed', {
        message_id: record.messageId,
        receive_count: receiveCount,
        permanent: Boolean(err.permanent),
        error: err.message,
        body: record.body.slice(0, 500),
      });
    }
  }

  log('info', 'batch_processed', { ...summary, duration_ms: Date.now() - started });
  return { batchItemFailures };
};
