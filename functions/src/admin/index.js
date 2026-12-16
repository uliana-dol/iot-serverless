import { getPool } from '../shared/db.js';
import { SCHEMA_STATEMENTS, SCHEMA_VERSION } from '../shared/schema.js';
import { log } from '../shared/log.js';

const pool = getPool();

async function migrate() {
  for (const sql of SCHEMA_STATEMENTS) await pool.query(sql);
  const [tables] = await pool.query('SHOW TABLES');
  log('info', 'migrated', { version: SCHEMA_VERSION, tables: tables.map(t => Object.values(t)[0]) });
  return { ok: true, schema_version: SCHEMA_VERSION, tables: tables.map(t => Object.values(t)[0]) };
}

async function stats() {
  const [byType] = await pool.query(
    `SELECT sensor_type, COUNT(*) AS total, SUM(status = 'anomaly') AS anomalies,
            MIN(measured_at) AS first_at, MAX(measured_at) AS last_at
       FROM measurements GROUP BY sensor_type ORDER BY sensor_type`,
  );
  const [bySensor] = await pool.query(
    `SELECT sensor_id, sensor_type, COUNT(*) AS total, MAX(measured_at) AS last_at
       FROM measurements GROUP BY sensor_id, sensor_type ORDER BY sensor_id`,
  );
  const [recentAnomalies] = await pool.query(
    `SELECT sensor_id, value, unit, delta, anomaly_reason, measured_at
       FROM measurements WHERE status = 'anomaly' ORDER BY measured_at DESC LIMIT 5`,
  );
  const [[{ connections }]] = await pool.query(
    'SELECT COUNT(*) AS connections FROM information_schema.PROCESSLIST WHERE USER = ?',
    [process.env.DB_USER],
  );
  return {
    by_type: byType.map(r => ({ ...r, anomalies: Number(r.anomalies) })),
    by_sensor: bySensor,
    recent_anomalies: recentAnomalies,
    open_db_connections_for_app_user: connections,
  };
}

export const handler = async (event = {}) => {
  const action = event.action ?? 'stats';
  if (action === 'migrate') return migrate();
  if (action === 'stats') return stats();
  throw new Error(`unknown action: ${action}`);
};
