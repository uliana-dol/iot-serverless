import { PoisonMessageError } from '../../shared/errors.js';

export const SPIKE_PERCENT = 15;

const round = (x, d = 4) => Math.round(x * 10 ** d) / 10 ** d;

export function processHumidity(m, previous) {
  if (m.value < 0 || m.value > 100) {
    throw new PoisonMessageError(`humidity ${m.value}% is outside 0..100`);
  }

  const fraction = m.value / 100;
  const delta = previous?.value_si != null ? round((fraction - previous.value_si) * 100, 2) : null;

  const anomalyReason = delta !== null && Math.abs(delta) > SPIKE_PERCENT ? 'spike' : null;
  const category = m.value < 30 ? 'dry' : m.value <= 60 ? 'comfortable' : 'humid';

  return {
    value_si: round(fraction),
    unit_si: 'ratio',
    delta,
    status: anomalyReason ? 'anomaly' : 'ok',
    anomaly_reason: anomalyReason,
    category,
  };
}
