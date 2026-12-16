// Реалізації залежностей processRecord у пам'яті: замість RDS, DynamoDB і S3.
// Використовуються локальним приймачем і тестами.

export function createMemoryDb() {
  const rows = new Map(); // ключ `${sensor_id}|${measured_at}` — імітація UNIQUE KEY
  return {
    rows,
    async getPrevious(sensorId, measuredAt) {
      let best = null;
      for (const r of rows.values()) {
        if (r.sensor_id === sensorId && r.measured_at < measuredAt &&
            (!best || r.measured_at > best.measured_at)) best = r;
      }
      return best ? { value_si: best.value_si } : null;
    },
    async insert(row) {
      const key = `${row.sensor_id}|${row.measured_at.toISOString()}`;
      if (rows.has(key)) return { inserted: false };
      rows.set(key, { ...row, processed_at: new Date() });
      return { inserted: true };
    },
    history({ sensorId, from, to, limit }) {
      return [...rows.values()]
        .filter(r => r.sensor_id === sensorId && r.measured_at >= from && r.measured_at <= to)
        .sort((a, b) => b.measured_at - a.measured_at)
        .slice(0, limit);
    },
  };
}

export function createMemoryRaw() {
  const items = new Map();
  return {
    items,
    async put(item) {
      const key = `${item.sensor_id}|${item.measured_at}`;
      if (items.has(key)) return { inserted: false };
      items.set(key, item);
      return { inserted: true };
    },
  };
}

export function createMemoryObjects() {
  const objects = new Map();
  return {
    objects,
    async head(key) { return objects.get(key) ?? null; },
  };
}
