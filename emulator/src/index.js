import { loadConfig, ConfigError } from './config.js';
import { createStats } from './stats.js';
import { startSensor } from './sensor.js';
import { startCamera } from './camera.js';

let cfg;
try {
  cfg = loadConfig();
} catch (err) {
  console.error(err instanceof ConfigError ? err.message : err);
  process.exit(1);
}

const stats = createStats();
const ts = () => new Date().toISOString();
const log = {
  log: (...a) => console.log(ts(), ...a),
  warn: (...a) => console.warn(ts(), ...a),
};

log.log(`[start] ${cfg.apiBaseUrl}  тривалість=${cfg.durationSec}s  аномалії=${cfg.anomalyRate}`);
for (const s of cfg.sensors) {
  const period = s.type === 'camera' ? `${s.interval_sec} с` : `${s.interval_ms} мс`;
  log.log(`[sensor] ${s.id.padEnd(14)} ${s.type.padEnd(12)} кожні ${period}`);
}

const stoppers = cfg.sensors.map(s =>
  s.type === 'camera' ? startCamera(s, cfg, stats, log) : startSensor(s, cfg, stats, log),
);

const statsTimer = setInterval(() => log.log(stats.line()), cfg.statsIntervalSec * 1000);
const durationTimer = setTimeout(() => shutdown('duration'), cfg.durationSec * 1000);

let stopping = false;
async function shutdown(reason) {
  if (stopping) return;
  stopping = true;
  stoppers.forEach(stop => stop());
  clearInterval(statsTimer);
  clearTimeout(durationTimer);

  const deadline = Date.now() + 5000;
  while (stats.inflight > 0 && Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 100));
  }
  log.log(stats.line());
  log.log(`[summary] reason=${reason} ${JSON.stringify(stats.summary())}`);
  process.exit(stats.sent > 0 ? 0 : 2);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
