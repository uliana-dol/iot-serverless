export function createRepository(pool) {
  return {
    async getPrevious(sensorId, measuredAt) {
      const [rows] = await pool.query(
        `SELECT value_si FROM measurements
          WHERE sensor_id = ? AND measured_at < ?
          ORDER BY measured_at DESC
          LIMIT 1`,
        [sensorId, measuredAt],
      );
      return rows[0] ?? null;
    },

    async insert(r) {
      const [res] = await pool.query(
        `INSERT INTO measurements
           (sensor_id, sensor_type, value, unit, value_si, unit_si, delta, status, anomaly_reason,
            category, object_key, lat, lon, measured_at, message_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE id = id`,
        [r.sensor_id, r.sensor_type, r.value, r.unit, r.value_si, r.unit_si, r.delta, r.status,
          r.anomaly_reason, r.category, r.object_key, r.lat, r.lon, r.measured_at, r.message_id],
      );
      return { inserted: res.affectedRows === 1 };
    },
  };
}
