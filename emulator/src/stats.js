export function createStats() {
  const startedAt = Date.now();
  let lastSent = 0;
  let lastTick = startedAt;

  const stats = {
    sent: 0,
    errors: 0,
    retried: 0,
    skipped: 0,
    inflight: 0,
    camera: { uploaded: 0, failed: 0, bytes: 0 },
    byStatus: {},
    bySensor: {},

    record(status, sensorId) {
      const key = String(status);
      this.byStatus[key] = (this.byStatus[key] ?? 0) + 1;
      const perSensor = (this.bySensor[sensorId] ??= { sent: 0, errors: 0 });
      if (typeof status === 'number' && status >= 200 && status < 300) {
        this.sent++;
        perSensor.sent++;
      } else {
        this.errors++;
        perSensor.errors++;
      }
    },

    line() {
      const now = Date.now();
      const rate = (this.sent - lastSent) / ((now - lastTick) / 1000 || 1);
      lastSent = this.sent;
      lastTick = now;
      const cam = this.camera.uploaded || this.camera.failed
        ? ` camera=${this.camera.uploaded}/${this.camera.failed}`
        : '';
      return `[stats] sent=${this.sent} errors=${this.errors} retried=${this.retried} ` +
             `skipped=${this.skipped} inflight=${this.inflight} rate=${rate.toFixed(1)}/s${cam} ` +
             `status=${JSON.stringify(this.byStatus)}`;
    },

    summary() {
      const elapsedSec = (Date.now() - startedAt) / 1000;
      return {
        elapsed_sec: Number(elapsedSec.toFixed(1)),
        sent: this.sent,
        errors: this.errors,
        retried: this.retried,
        skipped: this.skipped,
        avg_rate_per_sec: Number((this.sent / (elapsedSec || 1)).toFixed(1)),
        by_status: this.byStatus,
        by_sensor: this.bySensor,
        camera: this.camera,
      };
    },
  };
  return stats;
}
