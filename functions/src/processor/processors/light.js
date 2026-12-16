import { PoisonMessageError } from '../../shared/errors.js';

export const MAX_LUX = 120_000;
export const SPIKE_RATIO = 3;
export const SPIKE_MIN_ABS = 300;

const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

export function classifyLux(lux) {
  if (lux < 10) return 'dark';
  if (lux < 200) return 'dim';
  if (lux < 1000) return 'indoor';
  if (lux < 10_000) return 'bright';
  return 'daylight';
}

export function processLight(m, previous) {
  if (m.value < 0) throw new PoisonMessageError(`illuminance ${m.value} lux is negative`);

  const prev = previous?.value_si;
  const delta = prev != null ? round(m.value - prev) : null;

  let anomalyReason = null;
  if (m.value > MAX_LUX) anomalyReason = 'out_of_range';
  else if (prev != null && Math.abs(delta) > SPIKE_MIN_ABS) {
    const ratio = Math.max(m.value, 1) / Math.max(prev, 1);
    if (ratio > SPIKE_RATIO || ratio < 1 / SPIKE_RATIO) anomalyReason = 'spike';
  }

  return {
    value_si: round(m.value),
    unit_si: 'lx',
    delta,
    status: anomalyReason ? 'anomaly' : 'ok',
    anomaly_reason: anomalyReason,
    category: classifyLux(m.value),
  };
}
